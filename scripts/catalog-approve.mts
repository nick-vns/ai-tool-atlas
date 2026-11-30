import { createHash, randomUUID } from 'node:crypto';
import { open, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { z } from 'zod';
import { catalogSchema, listingSchema, slug, type Listing } from '../src/lib/atlas/schema.ts';
import { readCatalog } from './catalog-batches.mts';

export const reviewBatchSize = 40;
const catalogFile = new URL('../src/data/atlas.json', import.meta.url);
const reviewFile = new URL('../docs/catalog-publication-review.json', import.meta.url);
const reviewStatus = z.enum(['ready', 'research', 'duplicate', 'discontinued', 'insufficient']);
const digest = z.string().regex(/^[0-9a-f]{64}$/);
export const reviewRegister = z.strictObject({
  sourceCheckDate: z.iso.date(),
  entries: z.array(z.strictObject({
    slug,
    status: reviewStatus,
    digest,
    note: z.string().min(1),
  })).min(1).max(1000),
});
const approval = z.strictObject({
  version: z.literal(1),
  humanReview: z.literal(true),
  reviewedOn: z.iso.date().refine(day => day <= new Date().toISOString().slice(0, 10), 'Review date must not be in the future'),
  listings: z.array(z.strictObject({
    slug,
    digest,
    reviewedSources: z.array(z.url({ protocol: /^https$/ })).min(1).max(30),
  })).min(1).max(reviewBatchSize),
});
type Review = z.infer<typeof reviewRegister>;
type ReviewEntry = Review['entries'][number];
type Catalog = z.infer<typeof catalogSchema>;

export function materialDigest(listing: Listing) {
  const tool = listingSchema.parse(listing);
  const material = {
    ...tool,
    status: undefined,
    verified_at: undefined,
    sources: tool.sources.map(source => ({
      url: source.url, source_type: source.source_type, fields: source.fields, pricing_key: source.pricing_key,
    })),
  };
  return createHash('sha256').update(JSON.stringify(material)).digest('hex');
}

function bySlug<T extends { slug: string }>(records: T[]) {
  const index = new Map(records.map(record => [record.slug, record]));
  if (index.size !== records.length) throw new Error('Duplicate listing slugs');
  return index;
}

function reviewable(tool: Listing, review: ReviewEntry | undefined) {
  if (review?.status !== 'ready') throw new Error(`${tool.slug}: resolve its review disposition first`);
  if (review.digest !== materialDigest(tool)) throw new Error(`${tool.slug}: record changed since the review register was prepared`);
  if (tool.status === 'archived') throw new Error(`${tool.slug}: archived records are outside this workflow`);
  return review.digest;
}

function isListingEvidence(source: Listing['sources'][number]) {
  return source.source_type !== 'pricing' && !source.pricing_key && !!source.checked_at;
}

export function approveListings(catalog: Catalog, review: Review, input: unknown) {
  const manifest = approval.parse(input);
  const indexed = bySlug(manifest.listings);
  const reviewIndex = bySlug(review.entries);
  const tools = bySlug(catalog.tools);
  const changed: string[] = [];
  const unchanged: string[] = [];

  for (const [key, candidate] of indexed) {
    const tool = tools.get(key);
    if (!tool) throw new Error(`${key}: unknown listing`);
    if (reviewable(tool, reviewIndex.get(key)) !== candidate.digest) {
      throw new Error(`${key}: approval does not match the reviewed content`);
    }
    const chosen = new Set(candidate.reviewedSources);
    if (chosen.size !== candidate.reviewedSources.length) throw new Error(`${key}: duplicate reviewed source`);

    const primary = tool.sources.find(isListingEvidence);
    const eligible = tool.sources.filter(source => isListingEvidence(source) && chosen.has(source.url));
    if (!primary || !chosen.has(primary.url) || eligible.length !== chosen.size) {
      throw new Error(`${key}: include the primary checked listing source and exclude price sources`);
    }
    if (eligible.some(source => source.checked_at! > manifest.reviewedOn)) {
      throw new Error(`${key}: human review predates the recorded source check`);
    }
    if (tool.status === 'published') {
      if (tool.verified_at !== manifest.reviewedOn ||
          eligible.some(source => !source.manually_verified || source.verified_at !== manifest.reviewedOn)) {
        throw new Error(`${key}: already published under a different review`);
      }
      unchanged.push(key);
      continue;
    }
    if (eligible.some(source => source.manually_verified && source.verified_at !== manifest.reviewedOn)) {
      throw new Error(`${key}: approval would replace an existing review date`);
    }
    const toVerify = new Set(eligible);
    const updated = listingSchema.parse({
      ...tool,
      status: 'published',
      verified_at: manifest.reviewedOn,
      sources: tool.sources.map(source => toVerify.has(source) ? {
        ...source,
        checked_at: manifest.reviewedOn,
        verified_at: manifest.reviewedOn,
        manually_verified: true,
        verification_status: 'verified',
      } : source),
    });
    tools.set(key, updated);
    changed.push(key);
  }

  return {
    catalog: catalogSchema.parse({ ...catalog, tools: [...tools.values()] }),
    changed,
    unchanged,
  };
}

export function prepareApproval(catalog: Catalog, review: Review, slugs: string[]) {
  if (!slugs.length || slugs.length > reviewBatchSize || new Set(slugs).size !== slugs.length) {
    throw new Error(`Provide 1–${reviewBatchSize} distinct listing slugs`);
  }
  const index = bySlug(catalog.tools);
  const reviewIndex = bySlug(review.entries);
  return {
    version: 1,
    humanReview: false,
    reviewedOn: null,
    listings: slugs.map(key => {
      const tool = index.get(key);
      if (!tool || tool.status !== 'draft') throw new Error(`${key}: expected a draft`);
      const fingerprint = reviewable(tool, reviewIndex.get(key));
      const primary = tool.sources.find(isListingEvidence);
      if (!primary) throw new Error(`${key}: requires a checked listing source`);
      return { slug: key, digest: fingerprint, reviewedSources: [primary.url] };
    }),
  };
}

const headings: Record<ReviewEntry['status'], string> = {
  ready: 'Ready for human approval',
  research: 'Requires additional research',
  duplicate: 'Duplicate',
  discontinued: 'Discontinued or unavailable',
  insufficient: 'Insufficient evidence',
};

function report(catalog: Catalog, review: Review) {
  const tools = bySlug(catalog.tools);
  const chunks = ['# Atlas publication review', '', `Official source pass: ${review.sourceCheckDate} (UTC).`,
    'Human approval required. Confirm the listed claims against the official evidence before signing. Unknown prices and API flags may stay unknown.', ''];
  const ordered = reviewStatus.options.flatMap(status => {
    const matches = review.entries.filter(entry => entry.status === status);
    chunks.push(`- ${headings[status]}: ${matches.length}`);
    return matches;
  });
  chunks.push('');
  for (let i = 0; i < ordered.length; i += reviewBatchSize) {
    chunks.push(`## Batch ${String(i / reviewBatchSize + 1).padStart(2, '0')}`, '');
    for (const entry of ordered.slice(i, i + reviewBatchSize)) {
      const tool = tools.get(entry.slug);
      if (!tool) throw new Error(`${entry.slug}: missing from catalog`);
      const disposition = entry.digest === materialDigest(tool) ? headings[entry.status] : 'Review report is stale';
      chunks.push(
        `### ${tool.name} · \`${tool.slug}\``, '',
        `**Disposition:** ${disposition}. **Catalog status:** ${tool.status}.`, '',
        `**Product:** [Official website](${tool.official_url}) · Provider ${tool.provider.name}`,
        `**Description:** ${tool.description}`,
        `**Fit:** ${tool.best_for ?? 'Unconfirmed'}`,
        `**Classification:** ${tool.categories.join(', ')} · ${tool.capabilities.join(', ')}`,
        `**Access and runtime:** ${tool.access_methods.join(', ') || 'Unconfirmed'} · ${tool.deployment_options.join(', ')} · API ${tool.api_available === null ? 'unconfirmed' : tool.api_available ? 'proposed available' : 'proposed unavailable'}`,
        `**Pricing:** ${tool.prices.map(price => price.pricing_type === 'unknown' ? 'Pricing unconfirmed' :
          [price.name, price.currency, price.amount, price.billing_interval, price.usage_rate, price.usage_unit].filter(value => value !== null).join(' ')).join('; ')}`,
        `**Evidence and pricing references:** ${tool.sources.map(source => `[${source.source_type}](${source.url})`).join(' · ')}`,
        `**Review focus:** ${entry.note}`,
        `**Documentation:** ${tool.docs_url ? `[Official documentation](${tool.docs_url})` : 'Unconfirmed'}`,
        `**Requirements and limits:** ${[...tool.prerequisites, ...tool.restrictions].join(' ')}`, '',
      );
    }
  }
  return chunks.join('\n');
}

async function main(args: string[]) {
  const review = reviewRegister.parse(JSON.parse(await readFile(reviewFile, 'utf8')));
  if (args[0] === 'report' && args.length === 1) {
    process.stdout.write(report(await readCatalog(), review));
    return;
  }
  if (args[0] === 'prepare') {
    console.log(JSON.stringify(prepareApproval(await readCatalog(), review, args.slice(1)), null, 2));
    return;
  }
  if (args[0] !== 'approve' || !args[1] || args.length > 3 || (args.length === 3 && !['--apply', '--dry-run'].includes(args[2]!))) {
    throw new Error('Usage: catalog-approve.mts report | prepare <slugs...> | approve <manifest.json> [--dry-run|--apply]');
  }
  const manifest = JSON.parse(await readFile(args[1], 'utf8'));
  const apply = args[2] === '--apply';
  const lockFile = new URL('.atlas-approval.lock', catalogFile);
  const lock = apply ? await open(lockFile, 'wx') : null;
  try {
    const original = await readFile(catalogFile, 'utf8');
    const raw = JSON.parse(original) as Catalog;
    const result = approveListings(catalogSchema.parse(raw), review, manifest);
    if (apply && result.changed.length) {
      const changed = new Set(result.changed);
      const updated = bySlug(result.catalog.tools);
      const next = { ...raw, tools: raw.tools.map(tool => changed.has(tool.slug) ? updated.get(tool.slug)! : tool) };
      const pending = new URL(`.atlas-approval-${randomUUID()}.tmp`, catalogFile);
      try {
        await writeFile(pending, JSON.stringify(next, null, 2) + '\n', { flag: 'wx' });
        if (await readFile(catalogFile, 'utf8') !== original) throw new Error('Catalog changed during approval. Rerun the dry run.');
        await rename(pending, catalogFile);
      } finally {
        await unlink(pending).catch((error: NodeJS.ErrnoException) => {
          if (error.code !== 'ENOENT') throw error;
        });
      }
    }
    console.log(`${apply ? 'Published' : 'Would publish'} ${result.changed.length}. Already applied: ${result.unchanged.length}.`);
    if (result.changed.length) console.log(result.changed.join(' '));
  } finally {
    if (lock) {
      await lock.close();
      await unlink(lockFile);
    }
  }
}

if (import.meta.main) {
  try {
    await main(process.argv.slice(2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : 'Approval failed');
    process.exitCode = 1;
  }
}
