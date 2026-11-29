/**
 * Reference rates supplied with the Milestone 1 brief, recorded 2026-11-29.
 *
 * The brief fixed only the totals for 50 pages × 1 check/day × 30 days:
 * 1,500 / 7,500 / 10,500 credits, implying 1 / 5 / 7 credits per page check.
 * It did not break the Monitor rate into components, so that rate is stored
 * as one opaque component.
 *
 * These are ILLUSTRATIVE fixtures, not vendor-sourced prices. Firecrawl's
 * documentation reviewed on 2026-11-29 lists a git-diff Monitor check at
 * 1 credit (see src/data/catalog.json). That is why the brief's Monitor value
 * lives here and not in the catalog.
 */
import type { Catalog } from '@/lib/catalog';

export const BRIEF_FIXTURE_RECORDED_ON = '2026-11-29';

export const BRIEF_REFERENCE_TOTALS = {
  workload: { pages: 50, checksPerDay: 1, days: 30 },
  credits: {
    'ref-scrape-basic': 1_500,
    'ref-scrape-json': 7_500,
    'ref-monitor-deterministic': 10_500,
  },
} as const;

const SOURCE = 'brief-reference-rates';

const op = (id: string, name: string, components: Catalog['operations'][number]['rateComponents']) => ({
  id,
  toolId: 'ref-firecrawl',
  name,
  unit: 'page check' as const,
  rateComponents: components,
  limits: [],
  inputs: ['Public page URL'],
  outputs: ['Page content'],
  vendorResponsibilities: ['Fetches the page'],
  setupUrl: 'https://docs.firecrawl.dev/',
});

export function briefReferenceCatalog(): Catalog {
  return {
    schemaVersion: 1,
    sources: [
      {
        id: SOURCE,
        title: `Milestone 1 brief reference rates (recorded ${BRIEF_FIXTURE_RECORDED_ON})`,
        url: 'https://www.firecrawl.dev/pricing',
        publisher: 'Project brief (illustrative)',
        review: { type: 'illustrative', reviewedOn: null },
      },
    ],
    tools: [
      {
        id: 'ref-firecrawl',
        name: 'Firecrawl (reference fixture)',
        vendor: 'Firecrawl',
        homepageUrl: 'https://www.firecrawl.dev/',
        pricingSourceId: SOURCE,
        status: 'illustrative',
        summary: 'Illustrative fixture.',
        creditUnit: 'credit',
        billingNotes: [],
      },
    ],
    plans: [],
    operations: [
      op('ref-scrape-basic', 'Scrape', [
        { label: 'Scrape base', credits: 1, sourceId: SOURCE, evidence: 'Brief reference rate.' },
      ]),
      op('ref-scrape-json', 'Scrape with JSON', [
        { label: 'Scrape base', credits: 1, sourceId: SOURCE, evidence: 'Brief reference rate.' },
        { label: 'JSON format add-on', credits: 4, sourceId: SOURCE, evidence: 'Brief reference rate.' },
      ]),
      op('ref-monitor-deterministic', 'Monitor', [
        { label: 'Monitor check (breakdown not supplied)', credits: 7, sourceId: SOURCE, evidence: 'Implied by the brief: 10,500 ÷ 1,500 checks.' },
      ]),
    ],
    tasks: [
      {
        id: 'ref-track-prices',
        title: 'Track prices on public webpages',
        summary: 'Reference fixture task.',
        synonyms: ['monitor prices'],
        approaches: [
          { id: 'ref-a', operationId: 'ref-scrape-basic', label: 'Basic', defaultSelected: true, effort: 'high', userSteps: ['Compare'] },
          { id: 'ref-b', operationId: 'ref-scrape-json', label: 'JSON', defaultSelected: true, effort: 'medium', userSteps: ['Compare'] },
          { id: 'ref-c', operationId: 'ref-monitor-deterministic', label: 'Monitor', defaultSelected: true, effort: 'medium', userSteps: ['Parse'] },
        ],
        example: null,
      },
    ],
  };
}
