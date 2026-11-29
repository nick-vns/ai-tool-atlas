/**
 * Pure, data-driven usage and plan-qualification logic.
 *
 * Every rate comes from catalog records; nothing here hard-codes a vendor price.
 * Credits and subscription dollars are deliberately kept apart: this module
 * never converts credits into dollars.
 */
import type { Operation, Plan } from './catalog';

export interface Workload {
  pages: number;
  checksPerDay: number;
  days: number;
}

export type WorkloadField = keyof Workload;

export const WORKLOAD_FIELDS: readonly WorkloadField[] = ['pages', 'checksPerDay', 'days'];

export const WORKLOAD_BOUNDS: Record<WorkloadField, { min: number; max: number; label: string; unit: string }> = {
  pages: { min: 1, max: 10_000, label: 'Pages', unit: 'pages' },
  // Once a minute is the most any scheduled approach here could need.
  checksPerDay: { min: 1, max: 1_440, label: 'Checks per day', unit: 'checks per page per day' },
  days: { min: 1, max: 366, label: 'Days', unit: 'days' },
};

export const DEFAULT_WORKLOAD: Workload = { pages: 50, checksPerDay: 1, days: 30 };

/** The longest a monthly billing cycle can be. */
export const MAX_DAYS_PER_BILLING_PERIOD = 31;

const integerFormat = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
export const formatInt = (n: number) => integerFormat.format(n);

export function formatUsd(n: number): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: Number.isInteger(n) ? 0 : 2,
  }).format(n);
}

export type ParseResult = { ok: true; value: number } | { ok: false; error: string };

/** Accept only a bounded positive whole number written as plain digits. */
export function parseWorkloadValue(field: WorkloadField, raw: string | null | undefined): ParseResult {
  const { min, max, label } = WORKLOAD_BOUNDS[field];
  const message = `${label} must be a whole number from ${formatInt(min)} to ${formatInt(max)}.`;
  const trimmed = (raw ?? '').trim().replace(/,/g, '');
  if (!/^\d{1,7}$/.test(trimmed)) return { ok: false, error: message };
  const value = Number(trimmed);
  if (!Number.isSafeInteger(value) || value < min || value > max) return { ok: false, error: message };
  return { ok: true, value };
}

export function isValidWorkload(w: Workload): boolean {
  return WORKLOAD_FIELDS.every((f) => parseWorkloadValue(f, String(w[f])).ok);
}

export interface ComponentLine {
  label: string;
  credits: number | null;
  sourceId: string;
  evidence: string;
}

export interface LimitCheck {
  kind: 'maxChecksPerDay' | 'maxPagesPerUnit';
  text: string;
  sourceId: string;
  /** `blocked`: the workload cannot run as entered. `info`: it runs but with a constraint. */
  severity: 'ok' | 'info' | 'blocked';
  message: string;
}

export type BillingPeriodScope =
  /** The scenario is no longer than one cycle, though it may still straddle a renewal date. */
  | 'fits-in-one-period-length'
  /** The scenario is longer than any single cycle, so it spans at least two. */
  | 'spans-multiple-periods';

export interface Estimate {
  operationId: string;
  workload: Workload;
  billableChecks: number;
  components: ComponentLine[];
  /** Credits per page check, or null when any component's rate is unknown. */
  creditsPerCheck: number | null;
  unknownComponents: string[];
  totalCredits: number | null;
  creditsPerDay: number | null;
  /**
   * Most credits that can fall inside any single monthly billing period,
   * whatever the start date: per-day credits × min(days, 31). Usage is assumed
   * to be spread evenly over the days.
   */
  peakCreditsPerBillingPeriod: number | null;
  billingPeriodScope: BillingPeriodScope;
  formula: string;
  limits: LimitCheck[];
  blocked: boolean;
}

export function billableChecks(w: Workload): number {
  return w.pages * w.checksPerDay * w.days;
}

export function checkLimits(op: Operation, w: Workload): LimitCheck[] {
  return op.limits.map((limit): LimitCheck => {
    const base = { kind: limit.kind, text: limit.text, sourceId: limit.sourceId };
    if (limit.kind === 'maxChecksPerDay') {
      return w.checksPerDay > limit.value
        ? { ...base, severity: 'blocked', message: `${formatInt(w.checksPerDay)} checks per day exceeds the maximum of ${formatInt(limit.value)}.` }
        : { ...base, severity: 'ok', message: `${formatInt(w.checksPerDay)} checks per day is within the maximum of ${formatInt(limit.value)}.` };
    }
    const units = Math.ceil(w.pages / limit.value);
    return units > 1
      ? { ...base, severity: 'info', message: `${formatInt(w.pages)} pages need ${formatInt(units)} monitors of up to ${formatInt(limit.value)} pages each.` }
      : { ...base, severity: 'ok', message: `${formatInt(w.pages)} pages fit in one monitor.` };
  });
}

export function estimate(op: Operation, w: Workload): Estimate {
  if (!isValidWorkload(w)) throw new RangeError('estimate() requires a validated workload');

  const checks = billableChecks(w);
  const components: ComponentLine[] = op.rateComponents.map((c) => ({ ...c }));
  const unknownComponents = components.filter((c) => c.credits === null).map((c) => c.label);
  const creditsPerCheck =
    unknownComponents.length > 0 ? null : components.reduce((sum, c) => sum + (c.credits ?? 0), 0);

  const totalCredits = creditsPerCheck === null ? null : checks * creditsPerCheck;
  const creditsPerDay = creditsPerCheck === null ? null : w.pages * w.checksPerDay * creditsPerCheck;
  const peakCreditsPerBillingPeriod =
    creditsPerDay === null ? null : creditsPerDay * Math.min(w.days, MAX_DAYS_PER_BILLING_PERIOD);

  const checksText =
    `${formatInt(w.pages)} ${w.pages === 1 ? 'page' : 'pages'} × ${formatInt(w.checksPerDay)} ` +
    `${w.checksPerDay === 1 ? 'check' : 'checks'}/day × ${formatInt(w.days)} ${w.days === 1 ? 'day' : 'days'} ` +
    `= ${formatInt(checks)} billable ${checks === 1 ? 'check' : 'checks'}`;
  const formula =
    creditsPerCheck === null
      ? `${checksText}; credits unknown because no rate is published for: ${unknownComponents.join(', ')}`
      : `${checksText} × ${formatInt(creditsPerCheck)} ${creditsPerCheck === 1 ? 'credit' : 'credits'}/check = ${formatInt(totalCredits as number)} ${totalCredits === 1 ? 'credit' : 'credits'}`;

  const limits = checkLimits(op, w);

  return {
    operationId: op.id,
    workload: { ...w },
    billableChecks: checks,
    components,
    creditsPerCheck,
    unknownComponents,
    totalCredits,
    creditsPerDay,
    peakCreditsPerBillingPeriod,
    billingPeriodScope: w.days > MAX_DAYS_PER_BILLING_PERIOD ? 'spans-multiple-periods' : 'fits-in-one-period-length',
    formula,
    limits,
    blocked: limits.some((l) => l.severity === 'blocked'),
  };
}

export type PlanFitStatus =
  /** Monthly allowance covers the peak per-period usage. */
  | 'covers'
  /** Peak per-period usage is over the monthly allowance. */
  | 'exceeds'
  /** Allowance or usage is unpublished/unknown. */
  | 'unknown'
  /** The plan does not offer this operation. */
  | 'unavailable';

export interface PlanFit {
  planId: string;
  planName: string;
  status: PlanFitStatus;
  creditsPerMonth: number | null;
  /** Allowance minus peak usage (covers) or peak usage minus allowance (exceeds). */
  marginCredits: number | null;
  monthlyPriceUsd: number | null;
  annualPriceUsdPerYear: number | null;
}

export function planFit(plan: Plan, operationId: string, peakCredits: number | null): PlanFit {
  const base = {
    planId: plan.id,
    planName: plan.name,
    creditsPerMonth: plan.creditsPerMonth,
    monthlyPriceUsd: plan.monthlyPriceUsd,
    annualPriceUsdPerYear: plan.annualPriceUsdPerYear,
  };
  if (!plan.availableOperationIds.includes(operationId)) return { ...base, status: 'unavailable', marginCredits: null };
  if (plan.creditsPerMonth === null || peakCredits === null) return { ...base, status: 'unknown', marginCredits: null };
  return peakCredits <= plan.creditsPerMonth
    ? { ...base, status: 'covers', marginCredits: plan.creditsPerMonth - peakCredits }
    : { ...base, status: 'exceeds', marginCredits: peakCredits - plan.creditsPerMonth };
}

/** Fits for every plan, ordered by monthly allowance (unknown allowances last). */
export function qualifyPlans(plans: readonly Plan[], est: Estimate): PlanFit[] {
  return plans
    .map((p) => planFit(p, est.operationId, est.blocked ? null : est.peakCreditsPerBillingPeriod))
    .sort((a, b) => (a.creditsPerMonth ?? Infinity) - (b.creditsPerMonth ?? Infinity));
}

/**
 * The plan with the smallest monthly allowance that covers peak usage and has a
 * published monthly price. Returns undefined if no such plan exists.
 */
export function smallestCoveringPlan(fits: readonly PlanFit[]): PlanFit | undefined {
  return fits.find((f) => f.status === 'covers' && f.monthlyPriceUsd !== null);
}
