import { createHash, randomUUID } from 'node:crypto';
import { mkdir, open, readFile, readdir, rename, unlink, writeFile } from 'node:fs/promises';
import { z } from 'zod';
import { catalogSchema, listingSchema, priceSchema, type Listing } from '../src/lib/atlas/schema.ts';
import { applyReviewedQuality } from './catalog-quality-approval.mts';
import { materialDigest } from './catalog-approve.mts';
import { assessCoverage, usefulDescription } from './catalog-agent-coverage.mts';
import { logoKind } from '../src/lib/atlas/logos.ts';
import { writeCatalogBatches } from './catalog-batches.mts';
import type { Proposal } from './catalog-quality.mts';

const catalogPath = 'src/data/atlas.json';
const root = 'out/catalog-agent';
const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const source = z.object({ url: z.url({ protocol: /^https$/ }), checkedOn: z.iso.date() });
const observation = z.object({
  plan: z.string(), type: z.string(), scope: z.enum(['Application', 'API', 'Infrastructure', 'Software', 'Model']),
  currency: z.string().nullable(), amount: z.number().nullable(), billingInterval: z.string().nullable(),
  usageRate: z.number().nullable(), usageUnit: z.string().nullable(), freeTierConditions: z.string().nullable(),
  credits: z.number().nullable(), region: z.string().nullable(), annualCommitment: z.string().nullable(),
  limitations: z.string().nullable(), source: source.shape.url, checkedOn: source.shape.checkedOn,
  evidence: z.object({ excerpt: z.string(), sourceId: z.string() }),
});
const fields = ['summary', 'description', 'best_for', 'docs_url', 'prerequisites', 'restrictions'] as const;
type Field = typeof fields[number];
type Evidence = z.infer<typeof source>;
export type EditorialRate = { source: Evidence; price: Omit<z.infer<typeof priceSchema>, 'verified_at'> & { verified_at: null } };
type Change = { id: string; label: string; before: unknown; after: unknown; evidence: Evidence[]; excerpt?: string;
  field?: Field; rate?: EditorialRate };
type Asset = { kind: string; url: string; sourceId?: string };
type Note = { slug: string; origin: string; reason: string; links?: Evidence[] };
type Entry = { slug: string; name: string; provider: string; fullDigest: string; baseline: string;
  current: { description: string; prices: Listing['prices'] }; changes: Change[]; protected: string[]; unresolved: string[];
  links: Evidence[]; observations: { field: string; text: string }[]; excerpts: { url: string; text: string }[]; assets: (Asset & { source?: string })[] };

const claims = z.object({ text: z.string().max(1600).optional(), evidence: z.array(z.object({ sourceId: z.string(), excerpt: z.string() })) });
const research = z.object({
  entries: z.array(z.object({
    slug: z.string(), fullDigest: z.string(),
    changes: z.record(z.string(), z.unknown()),
    evidenceByField: z.record(z.string(), z.array(source)),
    proposed: z.object({ description: claims.nullable(), summary: claims.nullable().optional(),
      best_for: claims.nullable().optional(), statements: z.array(claims).optional() }),
    observations: z.record(z.string(), z.union([z.array(claims), claims, z.null()])).optional(),
    sources: z.array(z.object({ id: z.string(), url: source.shape.url, retrievedAt: z.iso.datetime() })),
    unresolved: z.array(z.string()), rejected: z.array(z.string()), pricing: z.array(observation),
    assets: z.array(z.object({ kind: z.string(), url: source.shape.url, sourceId: z.string() })),
  })),
  rejected: z.array(z.string()),
});

// These observations were independently source-checked for the packet on 2026-12-01 UTC.
// Eligibility does not attest a human reviewer. Numeric suggestions outside this exact evidence are held.
export function normalizeEditorialRate(slug: string, input: unknown): EditorialRate | undefined {
  const item = observation.parse(input);
  const checkedOn = '2026-12-01';
  if (item.scope !== 'Application') return undefined;
  const aiva = slug === 'aiva' && ['aiva.ai', 'www.aiva.ai'].includes(new URL(item.source).hostname);
  const free = aiva && item.plan === 'Free, Forever' && item.amount === 0 && /non-commercial.*3 downloads per month/i.test(item.evidence.excerpt);
  const annual = aiva && item.currency === 'EUR' && item.billingInterval === 'month' &&
    ((item.plan === 'Standard Annually' && item.amount === 11 && item.evidence.excerpt.includes('€11')) ||
     (item.plan === 'Pro Annually' && item.amount === 33 && item.evidence.excerpt.includes('€33'))) &&
    /billed annually/i.test(item.evidence.excerpt);
  const quote = slug === 'beautiful-ai' && new URL(item.source).hostname === 'www.beautiful.ai' &&
    new URL(item.source).pathname === '/pricing' && item.plan === 'Enterprise' && item.type === 'enterprise quote' &&
    /custom demo & pricing/i.test(item.evidence.excerpt);
  if (!free && !annual && !quote) return undefined;
  const candidate = {
    key: free ? 'free-forever' : annual ? item.plan.toLowerCase().replace(' ', '-') : 'enterprise-quote',
    name: free ? 'Free Forever' : item.plan,
    pricing_type: free ? 'free' : annual ? 'subscription' : 'enterprise quote',
    scope: item.scope, currency: annual ? item.currency : null, amount: annual ? item.amount : null,
    region: item.region, billing_interval: annual ? 'month (billed annually)' : null, usage_rate: null, usage_unit: null,
    free_tier: free, credits: null,
    limits: free ? item.freeTierConditions : quote ? 'Contact sales for a custom quote.' : item.plan === 'Standard Annually'
      ? 'Limited monetization on YouTube, Twitch, TikTok and Instagram. Copyright remains with AIVA. Up to 15 downloads per month, five minutes per track, with MP3 and MIDI export.'
      : 'Full monetization and creator-owned copyright. Up to 300 downloads per month, five minutes 30 seconds per track, with WAV export.',
    notes: annual ? 'Monthly equivalent, plus VAT.' : free ? 'AIVA retains copyright. No monetization.' : null,
    verified_at: checkedOn,
  };
  return { source: { url: item.source, checkedOn }, price: { ...priceSchema.parse(candidate), verified_at: null } };
}

async function optional(file: string) {
  try { return await readFile(file, 'utf8'); }
  catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; return undefined; }
}

export async function editorialSnapshot() {
  const canonical = await readFile(catalogPath, 'utf8');
  const catalog = catalogSchema.parse(JSON.parse(canonical));
  const pending = await optional(root + '/review.json');
  const saved = pending ? research.parse(JSON.parse(pending)) : { entries: [], rejected: [] };
  const previousFiles = await Promise.all(['docs/catalog-quality/proposals.json', 'docs/catalog-quality/coverage.json'].map(optional));
  const legacy = previousFiles.flatMap(file => {
    if (!file) return [];
    const parsed = JSON.parse(file);
    return z.array(z.object({ slug: z.string(), baseDigest: z.string().nullable(),
      changes: z.record(z.string(), z.unknown()).optional(), evidence: z.array(source) }))
      .parse(parsed.proposals ?? parsed.entries ?? []);
  });
  const notes: Note[] = saved.rejected.map(slug => ({ slug, origin: 'Agent', reason: 'Stale research or invalid current baseline' }));
  const bySlug = new Map(catalog.tools.map(tool => [tool.slug, tool]));
  const entries = new Map<string, Entry>();
  const getEntry = (tool: Listing) => {
    const existing = entries.get(tool.slug);
    if (existing) return existing;
    const entry: Entry = { slug: tool.slug, name: tool.name, provider: tool.provider.name, fullDigest: digest(tool), baseline: materialDigest(tool),
      current: { description: tool.description, prices: tool.prices }, changes: [], protected: [], unresolved: [], links: [], observations: [], excerpts: [], assets: [] };
    entries.set(tool.slug, entry);
    return entry;
  };
  for (const row of saved.entries) {
    const tool = bySlug.get(row.slug);
    if (!tool || tool.status !== 'published' || digest(tool) !== row.fullDigest) {
      notes.push({ slug: row.slug, origin: 'Agent', reason: 'Stale or unpublished catalog baseline' });
      continue;
    }
    const entry = getEntry(tool);
    const links = row.sources.map(item => ({ url: item.url, checkedOn: item.retrievedAt.slice(0, 10) }));
    entry.links.push(...links);
    entry.unresolved.push(...row.unresolved);
    entry.protected.push(...row.rejected);
    for (const [field, items] of Object.entries({ summary: row.proposed.summary, best_for: row.proposed.best_for, ...row.observations })) {
      if (Object.hasOwn(row.changes, field)) continue;
      for (const item of Array.isArray(items) ? items : items ? [items] : []) {
        if (item.text) entry.observations.push({ field, text: item.text });
      }
    }
    for (const field of fields) {
      if (entry.changes.some(change => change.id === field)) continue;
      const value = row.changes[field];
      const evidence = row.evidenceByField[field];
      if (value === undefined || !evidence?.length || (field === 'description' && usefulDescription(tool))) continue;
      const parsed = listingSchema.parse({ ...tool, [field]: value });
      entry.changes.push({ id: field, field, label: field, before: tool[field], after: parsed[field], evidence });
    }
    for (const item of row.pricing) {
      const rate = normalizeEditorialRate(row.slug, item);
      if (!rate || entry.changes.some(change => change.id === 'price:' + rate.price.key) || tool.prices.some(price => price.key === rate.price.key || price.name.toLowerCase() === rate.price.name.toLowerCase())) continue;
      entry.changes.push({ id: 'price:' + rate.price.key, label: rate.price.name, before: tool.prices.find(price => price.pricing_type === 'unknown') ?? null, after: rate.price,
        evidence: [rate.source], excerpt: item.evidence.excerpt, rate });
    }
    const citations = row.proposed.statements?.flatMap(claim => claim.evidence) ?? row.proposed.description?.evidence ?? [];
    for (const cite of citations) {
      const url = row.sources.find(record => record.id === cite.sourceId)?.url;
      if (url) entry.excerpts.push({ url, text: cite.excerpt });
    }
    entry.assets.push(...row.assets.map(asset => ({ ...asset, source: row.sources.find(item => item.id === asset.sourceId)?.url })));
  }
  for (const row of legacy) {
    const tool = bySlug.get(row.slug);
    if (!tool || tool.status !== 'published' || !row.baseDigest || row.baseDigest !== materialDigest(tool)) {
      notes.push({ slug: row.slug, origin: 'Historical editorial package',
        links: row.evidence, reason: !tool || tool.status !== 'published' ? 'Unpublished candidate excluded' :
          row.changes && Object.entries(row.changes).every(([field, value]) => digest(tool[field as keyof Listing]) === digest(value))
            ? 'Historical copy already matches the catalog. Original baseline is stale.'
            : 'Stale baseline. Recheck the original evidence before making a new proposal.' });
      continue;
    }
    if (!row.changes || !row.evidence.length) continue;
    const entry = getEntry(tool);
    for (const field of fields) {
      const value = row.changes[field];
      if (value === undefined || entry.changes.some(change => change.field === field) || digest(value) === digest(tool[field])) continue;
      if (tool.verified_at || tool.sources.some(item => item.manually_verified && !item.pricing_key)) {
        entry.protected.push('Historical ' + field + ' overlaps previously reviewed content');
        continue;
      }
      const parsed = listingSchema.safeParse({ ...tool, [field]: value });
      if (parsed.success) entry.changes.push({ id: field, field, label: field, before: tool[field], after: parsed.data[field], evidence: row.evidence });
    }
  }
  const historicFiles = await readdir(root + '/results').catch(error => {
    if (error.code === 'ENOENT') return [];
    throw error;
  });
  for (const file of historicFiles.filter(value => value.endsWith('.json')).sort()) {
    notes.push({ slug: file.slice(0, -5), origin: 'V1 research', reason: 'Historical search URLs lack V2 direct retrieval evidence' });
  }
  const storedReceipts = await readdir(root + '/editorial-receipts').catch(error => {
    if (error.code === 'ENOENT') return [];
    throw error;
  });
  const rejections = new Set<string>();
  for (const file of storedReceipts.filter(file => /^[a-f0-9]{64}\.json$/.test(file))) {
    const raw = await optional(root + '/editorial-receipts/' + file);
    if (!raw) continue;
    const stored = z.object({ rejectedDigests: z.array(z.string()).optional() }).parse(JSON.parse(raw));
    for (const item of stored.rejectedDigests ?? []) rejections.add(item);
  }
  for (const entry of entries.values()) {
    entry.changes = entry.changes.filter(change => {
      if (!rejections.has(digest({ slug: entry.slug, change }))) return true;
      entry.protected.push('Editor rejected ' + change.label);
      return false;
    });
  }
  const list = [...entries.values()];
  return { canonical, catalog, entries: list, notes, packageDigest: digest({ list, notes, canonical: digest(canonical) }) };
}

const decisionsSchema = z.array(z.object({
  slug: listingSchema.shape.slug,
  approve: z.array(z.string().max(100)).max(26),
  reject: z.array(z.string().max(100)).max(26),
})).min(1).max(40);
export type EditorialDecisions = z.infer<typeof decisionsSchema>;

export function previewEditorial(snapshot: Awaited<ReturnType<typeof editorialSnapshot>>, expected: string, input: unknown, day: string) {
  if (snapshot.packageDigest !== expected) throw new Error('Editorial package changed. Refresh and review again.');
  const decisions = decisionsSchema.parse(input);
  if (new Set(decisions.map(item => item.slug)).size !== decisions.length) throw new Error('Duplicate product decision');
  const chosen = decisions.flatMap(decision => {
    const entry = snapshot.entries.find(item => item.slug === decision.slug);
    const fields = [...decision.approve, ...decision.reject];
    if (!entry || !fields.length || new Set(fields).size !== fields.length || fields.some(id => !entry.changes.some(item => item.id === id))) {
      throw new Error('Invalid editorial field selection');
    }
    return decision.approve.length ? [{ entry, changes: entry.changes.filter(item => decision.approve.includes(item.id)) }] : [];
  });
  const proposals = chosen.map(({ entry, changes }) => ({
    slug: entry.slug, baseDigest: entry.baseline,
    changes: Object.fromEntries(changes.flatMap(change => change.field ? [[change.field, change.after]] : [])) as Proposal['changes'],
    evidence: [...new Map(changes.flatMap(change => change.evidence).map(item => [item.url + item.checkedOn, item])).values()],
    rates: changes.flatMap(change => change.rate ? [change.rate] : []),
  }));
  // Run the existing engine in memory. This preview creates no attestation or persisted data.
  const next = proposals.length ? applyReviewedQuality(snapshot.catalog.tools, proposals, expected, {
    humanReview: true, reviewedOn: day, packageDigest: expected,
    listings: proposals.map(item => ({ slug: item.slug, includePricing: item.rates.length > 0 })),
  }) : snapshot.catalog;
  return { decisions, chosen, next };
}

async function atomic(file: string, value: unknown) {
  const temp = file + '.' + randomUUID() + '.tmp';
  try {
    await writeFile(temp, JSON.stringify(value, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
    await rename(temp, file);
  } finally { await unlink(temp).catch(error => { if (error.code !== 'ENOENT') throw error; }); }
}

export async function applyEditorial(expected: string, decisions: EditorialDecisions, day: string) {
  const lockPath = 'src/data/.atlas-approval.lock';
  const lock = await open(lockPath, 'wx', 0o600);
  try {
    await mkdir(root + '/editorial-receipts', { recursive: true, mode: 0o700 });
    const receipt = root + '/editorial-receipts/' + digest({ expected, decisions, day }) + '.json';
    const existing = await optional(receipt);
    if (existing) return { alreadyApplied: true, ...JSON.parse(existing) } as {
      alreadyApplied: boolean; applied: number; rejected: number;
    };
    const snapshot = await editorialSnapshot();
    const preview = previewEditorial(snapshot, expected, decisions, day);
    const slugs = new Set(preview.chosen.map(item => item.entry.slug));
    if (slugs.size) {
      const raw = JSON.parse(snapshot.canonical) as { schemaVersion: number; tools: Listing[] };
      const next = new Map(preview.next.tools.map(tool => [tool.slug, tool]));
      const updated = preview.next.tools.filter(tool => slugs.has(tool.slug));
      await writeCatalogBatches(updated, 'out/atlas-import/targeted');
      if (await readFile(catalogPath, 'utf8') !== snapshot.canonical) {
        throw new Error('Editorial package changed. Refresh and review again.');
      }
      await atomic(catalogPath, { ...raw, tools: raw.tools.map(tool => slugs.has(tool.slug) ? next.get(tool.slug)! : tool) });
    }
    const result = { applied: slugs.size, rejected: decisions.reduce((count, item) => count + item.reject.length, 0) };
    const rejectedDigests = decisions.flatMap(row => snapshot.entries.find(entry => entry.slug === row.slug)!.changes
      .filter(change => row.reject.includes(change.id)).map(change => digest({ slug: row.slug, change })));
    await atomic(receipt, { ...result, rejectedDigests, decisions, reviewedOn: day, packageDigest: expected });
    return { alreadyApplied: false, ...result };
  } finally {
    await lock.close();
    await unlink(lockPath);
  }
}

export async function editorialQueue(snapshot: Awaited<ReturnType<typeof editorialSnapshot>>) {
  const candidates = await Promise.all(snapshot.catalog.tools.filter(tool => tool.status === 'published').map(async tool => {
    const saved = await optional(root + '/preflight/' + tool.slug + '.json');
    const preflight = saved ? z.object({ requested: z.array(z.string()), failures: z.array(z.unknown()) }).passthrough().parse(JSON.parse(saved)) : null;
    const adequate = assessCoverage(tool, []).fields;
    const status = [];
    const entry = snapshot.entries.find(item => item.slug === tool.slug);
    if (entry?.changes.length) status.push('Ready for review');
    if (!entry && !preflight && Object.values(adequate).some(item => item.status !== 'adequate')) status.push('Free retrieval required');
    if (!entry && preflight?.requested.length) status.push('AI extraction required');
    if (preflight && !preflight.requested.length) status.push('Blocked or insufficient evidence');
    if (adequate.pricing.status !== 'adequate') status.push('Pricing research required');
    if (logoKind(tool.slug, tool.provider.name) === 'initials') status.push('Logo permission review required');
    if (!status.length) status.push('Already adequately documented');
    return { slug: tool.slug, name: tool.name, gaps: Object.values(adequate).filter(item => item.status !== 'adequate').length,
      status, requested: preflight?.requested ?? [] };
  }));
  return candidates.sort((a, b) => b.gaps - a.gaps || a.slug.localeCompare(b.slug));
}

if (import.meta.main) {
  const snapshot = await editorialSnapshot();
  await mkdir(root, { recursive: true });
  await atomic(root + '/editorial-v24.json', { entries: snapshot.entries, notes: snapshot.notes, packageDigest: snapshot.packageDigest });
  await atomic(root + '/editorial-v24-queue.json', await editorialQueue(snapshot));
  console.log({ results: snapshot.entries.length, archivedNotes: snapshot.notes.length,
    description: snapshot.entries.flatMap(entry => entry.changes).filter(change => change.field === 'description').length,
    pricing: snapshot.entries.flatMap(entry => entry.changes).filter(change => change.rate).length });
}
