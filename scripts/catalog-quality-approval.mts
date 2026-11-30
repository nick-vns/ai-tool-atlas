import { createHash, randomUUID } from 'node:crypto';
import { open, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { z } from 'zod';
import { catalogSchema, listingSchema, priceSchema, slug, type Listing } from '../src/lib/atlas/schema.ts';
import { materialDigest } from './catalog-approve.mts';
import { previewCorrection, type Proposal } from './catalog-quality.mts';

const catalogPath = 'src/data/atlas.json';
const checkedSource = z.object({ url: z.url({ protocol: /^https$/ }), checkedOn: z.iso.date() });
const pendingPrice = priceSchema.shape;
const priceObservation = z.strictObject({
  source: checkedSource,
  price: z.strictObject({ ...pendingPrice, verified_at: z.null() }),
});
const manifestSchema = z.strictObject({
  humanReview: z.literal(true),
  reviewedOn: z.iso.date().refine(day => day <= new Date().toISOString().slice(0, 10)),
  packageDigest: z.string().regex(/^[0-9a-f]{64}$/),
  listings: z.array(z.strictObject({ slug, includePricing: z.boolean() })).min(1).max(40),
});
type Evidence = z.infer<typeof checkedSource>;
type Rate = z.infer<typeof priceObservation>;
type Entry = { evidence: Evidence[]; rates?: Rate[] } &
  (Proposal | { slug: string; baseDigest: string | null; candidate: Listing });

const digest = (contents: string) => createHash('sha256').update(contents).digest('hex');

export function applyReviewedQuality(catalog: Listing[], entries: Entry[], packageDigest: string, input: unknown) {
  const approval = manifestSchema.parse(input);
  if (approval.packageDigest !== packageDigest) throw new Error('The review package has changed.');
  const requested = new Set(approval.listings.map(row => row.slug));
  if (requested.size !== approval.listings.length) throw new Error('Duplicate approval slug.');
  const index = new Map(catalog.map(tool => [tool.slug, tool]));
  const proposals = new Map(entries.map(entry => [entry.slug, entry]));
  if (proposals.size !== entries.length) throw new Error('Duplicate proposal slug.');

  const mark = (evidence: Evidence, pricing_key: string | null): Listing['sources'][number] => {
    const { url, checkedOn } = checkedSource.parse(evidence);
    if (checkedOn > approval.reviewedOn) throw new Error('Human review predates the source check.');
    return { url, source_type: pricing_key ? 'pricing' : 'documentation',
      fields: [pricing_key ? 'Reviewed billing terms' : 'Reviewed listing changes'], pricing_key,
      manually_verified: true, checked_at: approval.reviewedOn, verified_at: approval.reviewedOn,
      verification_status: 'verified' };
  };
  for (const selected of approval.listings) {
    const entry = proposals.get(selected.slug);
    if (!entry?.evidence.length) throw new Error(`Missing evidence for ${selected.slug}`);
    const original = index.get(selected.slug);
    if ((original ? materialDigest(original) : null) !== entry.baseDigest) {
      throw new Error(`Catalog baseline changed for ${selected.slug}. Review again before applying.`);
    }
    const preview = 'candidate' in entry
      ? listingSchema.parse(entry.candidate)
      : original && previewCorrection(original, entry);
    if (!preview || preview.slug !== selected.slug ||
        ('candidate' in entry && (preview.status !== 'draft' || (original && original.status !== 'draft')))) {
      throw new Error(`Invalid listing proposal for ${selected.slug}`);
    }
    const evidence = entry.evidence.map(source => mark(source, null));
    const rates = selected.includePricing ? z.array(priceObservation).min(1).parse(entry.rates ?? []) : [];
    const priceKeys = new Set(rates.map(({ price }) => price.key));
    if (priceKeys.size !== rates.length || preview.prices.some(price => priceKeys.has(price.key))) {
      throw new Error(`Pricing key conflict for ${selected.slug}`);
    }
    const sources = [...preview.sources, ...evidence];
    const prices = [...preview.prices];
    if (rates.length) {
      if (prices.every(price => price.pricing_type === 'unknown') && !sources.some(source => source.pricing_key)) prices.length = 0;
      for (const { source, price } of rates) {
        prices.push({ ...price, verified_at: approval.reviewedOn });
        sources.push(mark(source, price.key));
      }
    }
    index.set(selected.slug, listingSchema.parse({
      ...preview, status: 'published', verified_at: approval.reviewedOn, sources, prices,
    }));
  }
  return catalogSchema.parse({ schemaVersion: 2, tools: [...index.values()] });
}

if (import.meta.main) {
  const [action, ...args] = process.argv.slice(2);
  const [base, coverage, canonical] = await Promise.all([
    readFile('docs/catalog-quality/proposals.json', 'utf8'),
    readFile('docs/catalog-quality/coverage.json', 'utf8'),
    readFile(catalogPath, 'utf8'),
  ]);
  const older = JSON.parse(base).proposals as Entry[];
  const expanded = JSON.parse(coverage) as { entries: Entry[]; rates: Record<string, Rate[]> };
  const entries = [...older, ...expanded.entries].map(entry => ({
    ...entry, rates: expanded.rates[entry.slug],
  }));
  const packageDigest = digest(JSON.stringify({ base, coverage }));
  if (action === 'prepare') {
    const keys = new Set(args);
    if (keys.size !== args.length || keys.size < 1 || keys.size > 40 ||
        args.some(key => !entries.some(entry => entry.slug === key))) throw new Error('Provide 1–40 distinct reviewed proposal slugs.');
    console.log(JSON.stringify({ humanReview: false, reviewedOn: null, packageDigest,
      listings: args.map(key => ({ slug: key, includePricing: false })) }, null, 2));
  } else if (action === 'apply' && args[0] && args.length <= 2 && (!args[1] || args[1] === '--write')) {
    const signed = manifestSchema.parse(JSON.parse(await readFile(args[0], 'utf8')));
    const original = JSON.parse(canonical) as { schemaVersion: 2; tools: Listing[] };
    const next = applyReviewedQuality(catalogSchema.parse(original).tools, entries, packageDigest, signed);
    if (args[1] === '--write') {
      const changed = new Set(signed.listings.map(row => row.slug));
      const originals = new Map(original.tools.map(tool => [tool.slug, tool]));
      const merged = { ...original, tools: next.tools.map(tool => changed.has(tool.slug) ? tool : originals.get(tool.slug)!) };
      const pending = `${catalogPath}.${randomUUID()}.tmp`;
      const lockPath = 'src/data/.atlas-approval.lock';
      const lock = await open(lockPath, 'wx');
      try {
        await writeFile(pending, JSON.stringify(merged, null, 2) + '\n', { flag: 'wx' });
        if (await readFile(catalogPath, 'utf8') !== canonical) throw new Error('Catalog changed concurrently. Try again.');
        await rename(pending, catalogPath);
      } finally {
        await lock.close();
        await unlink(lockPath);
        await unlink(pending).catch((error: NodeJS.ErrnoException) => { if (error.code !== 'ENOENT') throw error; });
      }
    }
    console.log(args[1] ? 'Approved changes applied locally.' : 'Approval passed. Catalog unchanged.');
  } else {
    throw new Error('Use prepare <slug...> or apply <manifest.json> [--write].');
  }
}
