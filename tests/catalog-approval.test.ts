import { describe, expect, it } from 'vitest';
import seed from '@/data/atlas.json';
import register from '../docs/catalog-publication-review.json';
import { approveListings, materialDigest, prepareApproval, reviewRegister } from '../scripts/catalog-approve.mts';
import { catalogSchema } from '@/lib/atlas/schema';
import { createDraft } from '@/lib/atlas/draft';

const bundled = catalogSchema.parse(seed);
const registerData = reviewRegister.parse(register);
const slug = 'test-approval';
const draft = createDraft('https://example.com/editorial-docs');
draft.slug = slug;
draft.sources[0]!.checked_at = registerData.sourceCheckDate;
draft.sources.push({
  ...draft.sources[0]!, url: 'https://example.com/editorial-pricing', source_type: 'pricing',
});
const catalog = { schemaVersion: 2 as const, tools: [draft, createDraft()] };
const review = {
  sourceCheckDate: registerData.sourceCheckDate,
  entries: [
    { slug, status: 'ready' as const, digest: materialDigest(draft), note: 'Synthetic product' },
    { slug: 'new-tool', status: 'research' as const, digest: materialDigest(catalog.tools[1]!), note: 'Needs evidence' },
  ],
};

describe('batch editorial approval', () => {
  it('tracks every draft and detects changes to reviewed material', () => {
    const entries = new Map(registerData.entries.map(entry => [entry.slug, entry]));
    expect(entries.size).toBe(registerData.entries.length);
    for (const tool of bundled.tools.filter(tool => tool.status === 'draft')) {
      expect(entries.get(tool.slug)?.digest, tool.slug).toBe(materialDigest(tool));
    }
  });

  it('requires an explicit human sign-off and approves only named slugs', () => {
    const pending = prepareApproval(catalog, review, [slug]);
    expect(() => approveListings(catalog, review, pending)).toThrow();
    // The attestation is synthetic and the test works entirely in memory.
    const signed = { ...pending, humanReview: true, reviewedOn: review.sourceCheckDate };
    const result = approveListings(catalog, review, signed);
    expect(result.changed).toEqual([slug]);
    const published = result.catalog.tools.find(tool => tool.slug === slug)!;
    expect(published).toMatchObject({ status: 'published', verified_at: review.sourceCheckDate, prices: draft.prices });
    expect(published.sources[0]).toMatchObject({ manually_verified: true, verification_status: 'verified' });
    expect(published.sources.slice(1)).toEqual(draft.sources.slice(1));
    expect(result.catalog.tools.filter(tool => tool.slug !== slug)).toEqual(catalog.tools.filter(tool => tool.slug !== slug));
    expect(approveListings(result.catalog, review, signed)).toMatchObject({ changed: [], unchanged: [slug] });
  });

  it('rejects unresolved drafts, excessive selections, stale content and pricing attestations', () => {
    expect(() => prepareApproval(catalog, review, ['new-tool'])).toThrow(/disposition/);
    expect(() => prepareApproval(catalog, review, Array.from({ length: 41 }, (_, i) => String(i)))).toThrow(/40/);
    const pending = prepareApproval(catalog, review, [slug]);
    const signed = { ...pending, humanReview: true, reviewedOn: review.sourceCheckDate };
    const changed = {
      ...catalog,
      tools: catalog.tools.map(tool => tool.slug === slug ? { ...tool, summary: 'A changed claim' } : tool),
    };
    expect(() => approveListings(changed, review, signed)).toThrow(/changed since/);
    expect(() => approveListings(catalog, review, {
      ...signed,
      listings: signed.listings.map(tool => ({ ...tool, reviewedSources: ['https://example.com/editorial-pricing'] })),
    })).toThrow(/primary checked listing source/);
  });
});
