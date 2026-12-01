import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { describe, expect, test } from 'vitest';
import seed from './fixtures/catalog-quality-baseline.json';
import { catalogSchema, listingSchema } from '../src/lib/atlas/schema.ts';
import { materialDigest } from '../scripts/catalog-approve.mts';
import { normalizeEditorialRate, previewEditorial, type editorialSnapshot } from '../scripts/catalog-editorial.mts';

const checkedOn = '2026-12-01';
const plan = {
  plan: 'Standard Annually', type: 'subscription', scope: 'Application', currency: 'EUR',
  amount: 11, billingInterval: 'month', usageRate: null, usageUnit: null, freeTierConditions: null,
  credits: null, region: null, annualCommitment: 'Billed Annually', limitations: null,
  source: 'https://www.aiva.ai/', checkedOn, evidence: { sourceId: 'fixture', excerpt: 'Standard Annually €11 / month + VAT Billed Annually' },
};
const rate = normalizeEditorialRate('aiva', plan)!;

describe('consolidated editorial review', () => {
  test('normalizes the annual equivalent and zero-cost plan without recording human verification', () => {
    expect(rate.price).toMatchObject({ amount: 11, currency: 'EUR', billing_interval: 'month (billed annually)', verified_at: null });
    expect(rate.price.notes).toMatch(/monthly equivalent, plus VAT/i);
    const free = normalizeEditorialRate('aiva', { ...plan, plan: 'Free, Forever', amount: 0,
      freeTierConditions: 'Non-commercial use only.',
      evidence: { sourceId: 'fixture', excerpt: '€0 Non-commercial use only. 3 downloads per month.' } });
    expect(free?.price).toMatchObject({ pricing_type: 'free', free_tier: true, amount: null, verified_at: null });
    expect(normalizeEditorialRate('aiva', { ...plan, amount: 250 })).toBeUndefined();
    expect(normalizeEditorialRate('aiva', { ...plan, source: 'https://not-aiva.com' })).toBeUndefined();
  });

  test('approves selected description and price fields across products while preserving verified plans and guides', () => {
    const published = catalogSchema.parse(seed).tools.find(tool => tool.status === 'published')!;
    const first = listingSchema.parse({ ...published, slug: 'fixture-first' });
    const second = listingSchema.parse({ ...published, slug: 'fixture-second' });
    const entry = (tool: typeof first) => ({
      slug: tool.slug, name: tool.name, provider: tool.provider.name, fullDigest: 'fixture', baseline: materialDigest(tool),
      current: { description: tool.description, prices: tool.prices }, protected: [], unresolved: [], links: [], observations: [], excerpts: [], assets: [],
      changes: [
        { id: 'description', field: 'description' as const, label: 'Description',
          before: tool.description, after: 'A revised product description added through a reviewed test fixture.', evidence: [rate.source] },
        { id: 'price:' + rate.price.key, label: rate.price.name, before: null, after: rate.price, evidence: [rate.source], rate },
      ],
    });
    const snapshot = {
      canonical: '', catalog: { schemaVersion: 2 as const, tools: [first, second] },
      entries: [entry(first), entry(second)], notes: [], packageDigest: 'a'.repeat(64),
    } satisfies Awaited<ReturnType<typeof editorialSnapshot>>;
    const decisions = [
      { slug: first.slug, approve: ['description'], reject: ['price:' + rate.price.key] },
      { slug: second.slug, approve: ['price:' + rate.price.key], reject: [] },
    ];
    const { next } = previewEditorial(snapshot, snapshot.packageDigest, decisions, checkedOn);
    expect(next.tools.map(tool => [tool.slug, tool.status])).toEqual([[first.slug, 'published'], [second.slug, 'published']]);
    expect(next.tools[0]?.description).toMatch(/^A revised/);
    expect(next.tools[0]?.prices).toEqual(first.prices);
    expect(next.tools[0]?.guides).toEqual(first.guides);
    expect(next.tools[1]?.description).toBe(second.description);
    expect(next.tools[1]?.prices).toEqual([...second.prices, { ...rate.price, verified_at: checkedOn }]);
    expect(next.tools[1]?.guides).toEqual(second.guides);
    expect(() => previewEditorial(snapshot, 'b'.repeat(64), decisions, checkedOn)).toThrow(/changed/);
    expect(() => previewEditorial(snapshot, snapshot.packageDigest, [
      { slug: first.slug, approve: ['description'], reject: ['description'] },
    ], checkedOn)).toThrow(/field selection/);
  });
});


test('applies only approved local fields with a targeted manifest and idempotent receipt', () => {
  const folder = mkdtempSync(join(tmpdir(), 'atlas-editorial-'));
  try {
    mkdirSync(join(folder, 'src/data'), { recursive: true });
    mkdirSync(join(folder, 'out/catalog-agent'), { recursive: true });
    const original = catalogSchema.parse(seed).tools.find(tool => tool.status === 'published')!;
    const tool = listingSchema.parse({ ...original, slug: 'editorial-mock', description: original.summary });
    const source = { url: 'https://example.com/docs', checkedOn };
    const proposal = 'A workflow description independently reviewed in an isolated test catalog.';
    const catalogPath = join(folder, 'src/data/atlas.json');
    writeFileSync(catalogPath, JSON.stringify({ schemaVersion: 2, tools: [tool] }));
    writeFileSync(join(folder, 'out/catalog-agent/review.json'), JSON.stringify({ entries: [{
      slug: tool.slug, fullDigest: createHash('sha256').update(JSON.stringify(tool)).digest('hex'),
      changes: { description: proposal, summary: 'This competing observation was declined.' },
      evidenceByField: { description: [source], summary: [source] }, proposed: { description: null },
      sources: [], unresolved: [], rejected: [], pricing: [], assets: [],
    }], rejected: [] }));
    const script = `
      import { editorialSnapshot, applyEditorial } from ${JSON.stringify(resolve('scripts/catalog-editorial.mts'))};
      const snapshot = await editorialSnapshot();
      const choices = [{slug: 'editorial-mock', approve: ['description'], reject: ['summary']}];
      const first = await applyEditorial(snapshot.packageDigest, choices, '2026-12-01');
      const second = await applyEditorial(snapshot.packageDigest, choices, '2026-12-01');
      console.log(JSON.stringify([first, second]));
    `;
    const output = execFileSync(process.execPath, ['--input-type=module', '-e', script], { cwd: folder, encoding: 'utf8' });
    expect(JSON.parse(output.trim().split('\n').at(-1)!)).toEqual([
      { alreadyApplied: false, applied: 1, rejected: 1 }, expect.objectContaining({ alreadyApplied: true, applied: 1, rejected: 1 }),
    ]);
    const saved = catalogSchema.parse(JSON.parse(readFileSync(catalogPath, 'utf8'))).tools[0]!;
    expect(saved).toMatchObject({ slug: tool.slug, summary: tool.summary, description: proposal, prices: tool.prices, guides: tool.guides });
    expect(readFileSync(join(folder, 'out/atlas-import/targeted/manifest.txt'), 'utf8')).toContain('atlas-001.json');
  } finally { rmSync(folder, { recursive: true, force: true }); }
});
