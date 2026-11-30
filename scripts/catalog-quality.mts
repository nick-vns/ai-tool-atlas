import { readFileSync } from 'node:fs';
import { z } from 'zod';
import { catalogSchema, listingSchema, atlasSchema, type Listing } from '../src/lib/atlas/schema.ts';
import { materialDigest } from './catalog-approve.mts';

const normalize = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

export function auditCatalog(tools: Listing[]) {
  const published = tools.filter(tool => tool.status === 'published');
  const checks = {
    missingDescription: (t: Listing) => !t.description.trim(),
    repeatsSummary: (t: Listing) => normalize(t.description).startsWith(normalize(t.summary)),
    repeatsBestFor: (t: Listing) => !!t.best_for && normalize(t.best_for) === normalize(t.summary),
    placeholderText: (t: Listing) => /replace with|check account, platform and regional requirements/i.test(
      [t.summary, t.description, ...t.prerequisites].join(' ')),
    missingBestFor: (t: Listing) => !t.best_for,
    unknownPricing: (t: Listing) => t.prices.every(p => p.pricing_type === 'unknown'),
    unknownSubscriptionPricing: (t: Listing) => t.type === 'Application' && t.prices.every(p => p.pricing_type === 'unknown'),
    unknownApiPricing: (t: Listing) => t.type === 'API service' && t.prices.every(p => p.pricing_type === 'unknown'),
    verifiedNumericPricing: (t: Listing) => t.prices.some(p => p.verified_at && (p.amount !== null || p.usage_rate !== null)),
    verifiedFreeAccess: (t: Listing) => t.prices.some(p => p.verified_at && p.free_tier),
    verifiedEnterpriseQuote: (t: Listing) => t.prices.some(p => p.verified_at && p.pricing_type === 'enterprise quote'),
    verifiedLicense: (t: Listing) => t.open_source === true && t.sources.some(s => s.source_type === 'license' && s.manually_verified),
    missingLimitations: (t: Listing) => !t.restrictions.length,
    missingGuide: (t: Listing) => !t.guides.some(g => g.published),
    missingSpecificPrerequisite: (t: Listing) => !t.prerequisites.some(p => !/^check account, platform and regional requirements/i.test(p)),
    missingDocumentation: (t: Listing) => !t.docs_url,
    missingAccess: (t: Listing) => !t.access_methods.length,
    unknownApi: (t: Listing) => t.api_available === null,
    offersApi: (t: Listing) => t.api_available === true,
    unknownOpenSource: (t: Listing) => t.open_source === null,
    missingLicenseEvidence: (t: Listing) => !t.sources.some(s => s.source_type === 'license'),
    inferenceOnly: (t: Listing) => t.capabilities.length === 1 && t.capabilities[0] === 'Inference',
    needsSpecificLimitReview: (t: Listing) => t.restrictions.length > 0 && t.restrictions.every(r => /^(check|confirm|review)|\b(vary|varies|depend|depends|differ)\b/i.test(r)),
  };
  return Object.fromEntries(Object.entries(checks).map(([name, check]) => [name, published.filter(check).map(t => t.slug)]));
}

export type Proposal = {
  slug: string;
  baseDigest: string;
  changes: Partial<Pick<Listing, 'summary' | 'description' | 'best_for' | 'docs_url' | 'prerequisites' | 'restrictions'>>;
};

export function previewCorrection(tool: Listing, proposal: Proposal) {
  if (tool.status !== 'published' || tool.slug !== proposal.slug || materialDigest(tool) !== proposal.baseDigest) {
    throw new Error(`Proposal baseline differs for ${proposal.slug}`);
  }
  const { summary, description, best_for, docs_url, prerequisites, restrictions } = listingSchema.shape;
  const changes = z.strictObject({ summary, description, best_for, docs_url, prerequisites, restrictions })
    .partial().parse(proposal.changes);
  return listingSchema.parse({ ...tool, ...changes });
}

if (import.meta.main) {
  const catalog = catalogSchema.parse(JSON.parse(readFileSync('src/data/atlas.json', 'utf8')));
  const audit = auditCatalog(catalog.tools);
  if (process.argv[2] === 'audit') {
    console.log(JSON.stringify(audit, null, 2));
  } else if (['validate', 'show'].includes(process.argv[2] ?? '')) {
    const { proposals } = JSON.parse(readFileSync('docs/catalog-quality/proposals.json', 'utf8')) as { proposals: Proposal[] };
    const selection = process.argv.slice(3);
    const show = process.argv[2] === 'show';
    const previews = new Map<string, { current: object; proposed: Proposal }>();
    for (const proposal of proposals) {
      if (show && !selection.includes(proposal.slug)) continue;
      const matching = catalog.tools.find(tool => tool.slug === proposal.slug);
      if (!matching || previews.has(proposal.slug)) throw new Error(`Invalid proposal identity: ${proposal.slug}`);
      atlasSchema.parse({ schemaVersion: 2, tools: [previewCorrection(matching, proposal)] });
      const current = Object.fromEntries(Object.keys(proposal.changes).map(key => [key, matching[key as keyof Listing]]));
      previews.set(proposal.slug, { current, proposed: proposal });
    }
    if (process.argv[2] === 'validate') {
      console.log(`Validated ${previews.size} private correction previews. The public catalog was not written.`);
    } else {
      if (!selection.length || selection.some(key => !previews.has(key))) throw new Error('Provide slugs from the proposal register.');
      console.log(JSON.stringify(selection.map(key => previews.get(key)), null, 2));
    }
  } else {
    throw new Error('Use audit, validate or show <slug...>.');
  }
}
