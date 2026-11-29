import { describe, expect, it } from 'vitest';
import rawCatalog from '@/data/catalog.json';
import {
  CatalogValidationError,
  catalog,
  computeCoverage,
  getPublicCatalog,
  normalizeTokens,
  searchTasks,
  validateCatalog,
  type Catalog,
} from '@/lib/catalog';
import { buildCompareQuery, parseCompareState } from '@/lib/compareState';
import { briefReferenceCatalog } from './fixtures/brief-reference-catalog';

const clone = (): Catalog => structuredClone(catalog);

function expectInvalid(mutate: (c: Catalog) => void, message: RegExp) {
  const c = clone();
  mutate(c);
  try {
    validateCatalog(c);
  } catch (error) {
    expect(error).toBeInstanceOf(CatalogValidationError);
    expect((error as CatalogValidationError).issues.join('\n')).toMatch(message);
    return;
  }
  throw new Error('Expected catalog to be rejected');
}

describe('catalog data', () => {
  it('validates the shipped catalog', () => {
    expect(() => validateCatalog(rawCatalog)).not.toThrow();
  });

  it('stores a source URL and review date for every rate and plan', () => {
    const sources = new Map(catalog.sources.map((s) => [s.id, s]));
    for (const o of catalog.operations) {
      for (const c of o.rateComponents) {
        const s = sources.get(c.sourceId)!;
        expect(s.url).toMatch(/^https:\/\//);
        expect(s.review.reviewedOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      }
    }
    for (const p of catalog.plans) {
      for (const sid of p.sourceIds) expect(sources.get(sid)!.review.reviewedOn).toBeTruthy();
    }
  });

  it('distinguishes documentation review from live workflow tests', () => {
    expect(new Set(catalog.sources.map((s) => s.review.type))).toEqual(new Set(['documentation']));
    expect(computeCoverage(catalog).liveTestedTools).toBe(0);
  });

  it('labels the example spreadsheet row with its provenance', () => {
    const example = catalog.tasks[0]!.example!;
    expect(example.provenance).toMatch(/illustrative/i);
    expect(Object.keys(example.row).sort()).toEqual(['currency', 'currentPrice', 'observedAt', 'priorPrice', 'url']);
  });
});

describe('validation rules', () => {
  it('rejects duplicate IDs across record types', () => {
    expectInvalid((c) => { c.plans[1]!.id = c.plans[0]!.id; }, /Duplicate ID "firecrawl-free"/);
    expectInvalid((c) => { c.operations[0]!.id = 'firecrawl'; }, /Duplicate ID "firecrawl"/);
  });

  it('rejects dangling references', () => {
    expectInvalid((c) => { c.operations[0]!.rateComponents[0]!.sourceId = 'nope'; }, /Unknown source "nope"/);
    expectInvalid((c) => { c.tasks[0]!.approaches[0]!.operationId = 'nope'; }, /Unknown operation "nope"/);
    expectInvalid((c) => { c.plans[0]!.toolId = 'nope'; }, /Unknown tool "nope"/);
    expectInvalid((c) => { c.plans[0]!.availableOperationIds.push('missing-op'); }, /Unknown operation "missing-op"/);
  });

  it('rejects non-HTTPS and script source links', () => {
    expectInvalid((c) => { c.sources[0]!.url = 'http://www.firecrawl.dev/pricing'; }, /https/);
    expectInvalid((c) => { c.sources[0]!.url = 'javascript:alert(1)'; }, /https/);
    expectInvalid((c) => { c.operations[0]!.setupUrl = '/docs'; }, /https/);
  });

  it('rejects reviewed sources without a review date and impossible dates', () => {
    expectInvalid((c) => { c.sources[0]!.review.reviewedOn = null; }, /review date/);
    expectInvalid((c) => { c.sources[0]!.review.reviewedOn = '2026-02-30'; }, /calendar date/);
  });

  it('rejects malformed rates and unknown fields', () => {
    expectInvalid((c) => { c.operations[0]!.rateComponents[0]!.credits = -1; }, /operations\.0\.rateComponents\.0\.credits/);
    expectInvalid((c) => { (c.operations[0] as Record<string, unknown>).dollarsPerCredit = 0.01; }, /dollarsPerCredit/);
  });

  it('rejects duplicate task synonyms after normalisation', () => {
    expectInvalid((c) => { c.tasks[0]!.synonyms.push('Monitor  Prices!'); }, /Duplicate synonym/);
  });

  it('accepts an unknown (null) rate', () => {
    const c = clone();
    c.operations[0]!.rateComponents[0]!.credits = null;
    expect(() => validateCatalog(c)).not.toThrow();
  });
});

describe('reviewed coverage', () => {
  it('counts the reviewed tool in the shipped catalog', () => {
    expect(computeCoverage(catalog)).toMatchObject({ reviewedTools: 1, totalTools: 1, reviewedTasks: 1, latestReviewDate: '2026-11-29' });
  });

  it('is zero when rates come only from illustrative fixtures', () => {
    expect(computeCoverage(validateCatalog(briefReferenceCatalog()))).toMatchObject({ reviewedTools: 0, reviewedTasks: 0 });
  });

  it('drops a tool from coverage if any of its sources is illustrative', () => {
    const c = clone();
    c.sources.find((s) => s.id === 'firecrawl-monitoring')!.review = { type: 'illustrative', reviewedOn: null };
    expect(computeCoverage(validateCatalog(c)).reviewedTools).toBe(0);
  });

  it('publishes the same validated records with coverage', () => {
    const pub = getPublicCatalog();
    expect(pub.operations).toEqual(catalog.operations);
    expect(pub.coverage.reviewedTools).toBe(1);
  });
});

describe('task search', () => {
  it.each(['monitor prices', 'track price changes', 'Price tracking', 'watch competitor pricing', 'pri'])(
    'finds the price-tracking task for %j',
    (q) => {
      expect(searchTasks(catalog.tasks, q).map((m) => m.task.id)).toContain('track-public-webpage-prices');
    },
  );

  it('returns no results for unrelated tasks', () => {
    expect(searchTasks(catalog.tasks, 'transcribe podcast audio')).toEqual([]);
  });

  it('returns every task for an empty query', () => {
    expect(searchTasks(catalog.tasks, '  ').length).toBe(catalog.tasks.length);
  });

  it('normalises plurals and -ing forms', () => {
    expect(normalizeTokens('Tracking PRICES on the web!')).toEqual(['track', 'price', 'web']);
  });
});

describe('comparison URL state', () => {
  const params = (q: string) => new URLSearchParams(q);
  const task = 'track-public-webpage-prices';

  it('round-trips workload and selected options', () => {
    const query = buildCompareQuery(task, { pages: 120, checksPerDay: 4, days: 14 }, ['monitor-json-mode', 'scrape-custom-compare']);
    expect(query).toBe(`?task=${task}&pages=120&checks=4&days=14&options=monitor-json-mode,scrape-custom-compare`);
    const state = parseCompareState(params(query), catalog);
    expect(state.workload).toEqual({ pages: 120, checksPerDay: 4, days: 14 });
    expect(state.selectedApproachIds).toEqual(['scrape-custom-compare', 'monitor-json-mode']);
    expect(state.notices).toEqual([]);
  });

  it('uses defaults when parameters are missing', () => {
    const state = parseCompareState(params(`task=${task}`), catalog);
    expect(state.workload).toEqual({ pages: 50, checksPerDay: 1, days: 30 });
    expect(state.selectedApproachIds).toEqual(['scrape-custom-compare', 'json-custom-compare', 'monitor-deterministic']);
  });

  it('falls back with notices on malformed values', () => {
    const state = parseCompareState(params(`task=${task}&pages=-3&checks=1.5&days=%3Cscript%3E`), catalog);
    expect(state.workload).toEqual({ pages: 50, checksPerDay: 1, days: 30 });
    expect(state.notices).toHaveLength(3);
  });

  it('drops unknown option IDs and keeps known ones', () => {
    const state = parseCompareState(params(`task=${task}&options=bogus,json-custom-compare,,bogus`), catalog);
    expect(state.selectedApproachIds).toEqual(['json-custom-compare']);
    expect(state.notices).toEqual(['Ignored an unknown option in the link.']);
  });

  it('restores defaults when every option ID is unknown', () => {
    const state = parseCompareState(params(`task=${task}&options=x,y`), catalog);
    expect(state.selectedApproachIds).toHaveLength(3);
    expect(state.notices).toHaveLength(2);
  });

  it('reports an unknown task without throwing', () => {
    const state = parseCompareState(params('task=does-not-exist&pages=5'), catalog);
    expect(state.task).toBeUndefined();
    expect(state.workload.pages).toBe(5);
  });
});
