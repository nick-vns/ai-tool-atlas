import { describe, expect, it } from 'vitest';
import { catalog, getOperation, plansForTool, validateCatalog, type Operation, type Plan } from '@/lib/catalog';
import {
  DEFAULT_WORKLOAD,
  MAX_DAYS_PER_BILLING_PERIOD,
  billableChecks,
  estimate,
  parseWorkloadValue,
  planFit,
  qualifyPlans,
  smallestCoveringPlan,
  type Workload,
} from '@/lib/pricing';
import { BRIEF_FIXTURE_RECORDED_ON, BRIEF_REFERENCE_TOTALS, briefReferenceCatalog } from './fixtures/brief-reference-catalog';

const op = (id: string): Operation => {
  const found = getOperation(catalog, id);
  if (!found) throw new Error(`missing operation ${id}`);
  return found;
};
const firecrawlPlans = plansForTool(catalog, 'firecrawl');
const plan = (id: string): Plan => firecrawlPlans.find((p) => p.id === id)!;

describe('brief reference rates (dated fixture)', () => {
  const reference = validateCatalog(briefReferenceCatalog());

  it(`reproduces 1,500 / 7,500 / 10,500 credits for 50 × 1 × 30 (recorded ${BRIEF_FIXTURE_RECORDED_ON})`, () => {
    for (const [operationId, expected] of Object.entries(BRIEF_REFERENCE_TOTALS.credits)) {
      const operation = reference.operations.find((o) => o.id === operationId)!;
      const result = estimate(operation, BRIEF_REFERENCE_TOTALS.workload);
      expect(result.billableChecks).toBe(1_500);
      expect(result.totalCredits).toBe(expected);
    }
  });
});

describe('estimate() with the reviewed catalog', () => {
  it('computes billable checks as pages × checks per day × days', () => {
    expect(billableChecks({ pages: 50, checksPerDay: 1, days: 30 })).toBe(1_500);
    expect(billableChecks({ pages: 7, checksPerDay: 3, days: 11 })).toBe(231);
  });

  it('sums documented rate components per check', () => {
    const w = DEFAULT_WORKLOAD;
    expect(estimate(op('firecrawl-scrape-markdown'), w)).toMatchObject({ creditsPerCheck: 1, totalCredits: 1_500 });
    expect(estimate(op('firecrawl-scrape-json'), w)).toMatchObject({ creditsPerCheck: 5, totalCredits: 7_500 });
    expect(estimate(op('firecrawl-monitor-git-diff'), w)).toMatchObject({ creditsPerCheck: 1, totalCredits: 1_500 });
    expect(estimate(op('firecrawl-monitor-json'), w)).toMatchObject({ creditsPerCheck: 5, totalCredits: 7_500 });
  });

  it('writes out the formula with formatted numbers', () => {
    expect(estimate(op('firecrawl-scrape-json'), { pages: 1_200, checksPerDay: 2, days: 30 }).formula).toBe(
      '1,200 pages × 2 checks/day × 30 days = 72,000 billable checks × 5 credits/check = 360,000 credits',
    );
    expect(estimate(op('firecrawl-scrape-markdown'), { pages: 1, checksPerDay: 1, days: 1 }).formula).toBe(
      '1 page × 1 check/day × 1 day = 1 billable check × 1 credit/check = 1 credit',
    );
  });

  it('refuses unvalidated workloads', () => {
    expect(() => estimate(op('firecrawl-scrape-markdown'), { pages: 0, checksPerDay: 1, days: 1 })).toThrow(RangeError);
    expect(() => estimate(op('firecrawl-scrape-markdown'), { pages: 1.5, checksPerDay: 1, days: 1 })).toThrow(RangeError);
  });
});

describe('multiple operations belonging to one tool', () => {
  it('prices each Firecrawl operation independently against the same plans', () => {
    const ops = catalog.operations.filter((o) => o.toolId === 'firecrawl');
    expect(ops.length).toBeGreaterThanOrEqual(3);
    const w: Workload = { pages: 50, checksPerDay: 1, days: 30 };
    const fits = ops.map((o) => smallestCoveringPlan(qualifyPlans(firecrawlPlans, estimate(o, w)))?.planName);
    expect(Object.fromEntries(ops.map((o, i) => [o.id, fits[i]]))).toEqual({
      'firecrawl-scrape-markdown': 'Hobby',
      'firecrawl-scrape-json': 'Standard',
      'firecrawl-monitor-git-diff': 'Hobby',
      'firecrawl-monitor-json': 'Standard',
    });
  });
});

describe('plan allowance boundaries', () => {
  const scrape = op('firecrawl-scrape-markdown');
  const free = plan('firecrawl-free');

  it('covers usage exactly equal to the monthly allowance', () => {
    const est = estimate(scrape, { pages: 1_000, checksPerDay: 1, days: 1 });
    expect(est.peakCreditsPerBillingPeriod).toBe(1_000);
    expect(planFit(free, scrape.id, est.peakCreditsPerBillingPeriod)).toMatchObject({ status: 'covers', marginCredits: 0 });
  });

  it('flags one credit over the allowance', () => {
    const est = estimate(scrape, { pages: 1_001, checksPerDay: 1, days: 1 });
    expect(planFit(free, scrape.id, est.peakCreditsPerBillingPeriod)).toMatchObject({ status: 'exceeds', marginCredits: 1 });
  });

  it('reports custom-allowance plans as unknown rather than guessing', () => {
    const est = estimate(scrape, DEFAULT_WORKLOAD);
    expect(planFit(plan('firecrawl-enterprise'), scrape.id, est.peakCreditsPerBillingPeriod).status).toBe('unknown');
  });

  it('reports plans that do not offer the operation as unavailable', () => {
    const limited: Plan = { ...free, availableOperationIds: ['firecrawl-scrape-markdown'] };
    expect(planFit(limited, 'firecrawl-scrape-json', 10).status).toBe('unavailable');
  });

  it('never picks a plan without a published price', () => {
    const fits = qualifyPlans([plan('firecrawl-enterprise')], estimate(scrape, DEFAULT_WORKLOAD));
    expect(smallestCoveringPlan(fits)).toBeUndefined();
  });
});

describe('unknown prices', () => {
  const unknownOp: Operation = {
    ...op('firecrawl-monitor-git-diff'),
    id: 'firecrawl-monitor-judged',
    rateComponents: [
      ...op('firecrawl-monitor-git-diff').rateComponents,
      { label: 'AI judging', credits: null, sourceId: 'firecrawl-monitoring', evidence: 'Depends on how many pages change.' },
    ],
  };

  it('returns no credit total and names the unknown component', () => {
    const est = estimate(unknownOp, DEFAULT_WORKLOAD);
    expect(est.billableChecks).toBe(1_500);
    expect(est.creditsPerCheck).toBeNull();
    expect(est.totalCredits).toBeNull();
    expect(est.peakCreditsPerBillingPeriod).toBeNull();
    expect(est.unknownComponents).toEqual(['AI judging']);
    expect(est.formula).toContain('credits unknown');
  });

  it('cannot qualify any plan', () => {
    const fits = qualifyPlans(firecrawlPlans, estimate({ ...unknownOp, id: 'firecrawl-monitor-git-diff' }, DEFAULT_WORKLOAD));
    expect(fits.every((f) => f.status === 'unknown')).toBe(true);
    expect(smallestCoveringPlan(fits)).toBeUndefined();
  });
});

describe('billing-period ambiguity', () => {
  const scrape = op('firecrawl-scrape-markdown');

  it('treats a scenario up to one cycle long as possibly falling in a single period', () => {
    const est = estimate(scrape, { pages: 100, checksPerDay: 1, days: MAX_DAYS_PER_BILLING_PERIOD });
    expect(est.billingPeriodScope).toBe('fits-in-one-period-length');
    expect(est.peakCreditsPerBillingPeriod).toBe(est.totalCredits);
  });

  it('caps per-period usage at 31 days of usage when the scenario spans several periods', () => {
    const est = estimate(scrape, { pages: 100, checksPerDay: 1, days: 90 });
    expect(est.billingPeriodScope).toBe('spans-multiple-periods');
    expect(est.totalCredits).toBe(9_000);
    expect(est.peakCreditsPerBillingPeriod).toBe(3_100);
    // Plan fit uses per-period usage, never the multi-period total.
    const fits = qualifyPlans(firecrawlPlans, est);
    expect(smallestCoveringPlan(fits)?.planName).toBe('Hobby');
  });
});

describe('operation limits', () => {
  const monitor = op('firecrawl-monitor-git-diff');

  it('blocks Monitor schedules above 288 checks per day and stops plan qualification', () => {
    const ok = estimate(monitor, { pages: 1, checksPerDay: 288, days: 1 });
    expect(ok.blocked).toBe(false);
    const tooMany = estimate(monitor, { pages: 1, checksPerDay: 289, days: 1 });
    expect(tooMany.blocked).toBe(true);
    expect(tooMany.limits.find((l) => l.kind === 'maxChecksPerDay')?.severity).toBe('blocked');
    expect(qualifyPlans(firecrawlPlans, tooMany).every((f) => f.status === 'unknown')).toBe(true);
  });

  it('notes how many monitors are needed above 50 pages', () => {
    const est = estimate(monitor, { pages: 120, checksPerDay: 1, days: 1 });
    const unit = est.limits.find((l) => l.kind === 'maxPagesPerUnit')!;
    expect(unit.severity).toBe('info');
    expect(unit.message).toContain('3 monitors');
  });

  it('does not apply Monitor limits to scrape operations', () => {
    expect(estimate(op('firecrawl-scrape-markdown'), { pages: 1, checksPerDay: 1_440, days: 1 }).blocked).toBe(false);
  });
});

describe('parseWorkloadValue()', () => {
  it.each([
    ['pages', '1', 1],
    ['pages', '10000', 10_000],
    ['pages', ' 50 ', 50],
    ['pages', '1,200', 1_200],
    ['checksPerDay', '1440', 1_440],
    ['days', '366', 366],
  ] as const)('accepts %s=%j', (field, raw, value) => {
    expect(parseWorkloadValue(field, raw)).toEqual({ ok: true, value });
  });

  it.each([
    ['pages', '0'],
    ['pages', '-5'],
    ['pages', '1.5'],
    ['pages', '1e3'],
    ['pages', '10001'],
    ['pages', 'abc'],
    ['pages', ''],
    ['pages', null],
    ['pages', '0x10'],
    ['pages', '99999999999999999999'],
    ['checksPerDay', '1441'],
    ['days', '367'],
    ['days', 'Infinity'],
    ['days', 'NaN'],
  ] as const)('rejects %s=%j with a readable message', (field, raw) => {
    const result = parseWorkloadValue(field, raw);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/must be a whole number from 1 to/);
  });
});
