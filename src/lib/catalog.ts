import { z } from 'zod';
import rawCatalog from '@/data/catalog.json';
import { normalizeTokens } from './search';

export { normalizeTokens, searchTasks, type TaskMatch } from './search';

const ID_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const DECIMAL_PATTERN = /^\d+(?:\.\d+)?$/;

const id = z.string().regex(ID_PATTERN, 'IDs must be lowercase kebab-case');
const text = z.string().trim().min(1);

/** Absolute HTTPS URL. Anything else (http:, javascript:, relative) is rejected. */
export const httpsUrl = z.string().refine((value) => {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.hostname.length > 0 && !url.username && !url.password;
  } catch {
    return false;
  }
}, 'Source links must be absolute https:// URLs');

const isoDate = z
  .string()
  .regex(DATE_PATTERN, 'Dates must be YYYY-MM-DD')
  .refine((value) => {
    const date = new Date(`${value}T00:00:00Z`);
    return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
  }, 'Not a real calendar date');

/**
 * documentation      – rates read from the vendor's published pages
 * live-workflow-test – the workflow was run against the vendor and billing observed
 * illustrative       – placeholder values; never counted as reviewed coverage
 */
export const REVIEW_TYPES = ['documentation', 'live-workflow-test', 'illustrative'] as const;

const sourceSchema = z.strictObject({
  id,
  title: text,
  url: httpsUrl,
  publisher: text,
  review: z.strictObject({
    type: z.enum(REVIEW_TYPES),
    reviewedOn: isoDate.nullable(),
  }),
});

const billingNoteSchema = z.strictObject({ topic: text, text, sourceId: id });

const toolSchema = z.strictObject({
  id,
  name: text,
  vendor: text,
  homepageUrl: httpsUrl,
  pricingSourceId: id,
  status: z.enum(['reviewed', 'illustrative']),
  summary: text,
  creditUnit: text,
  billingNotes: z.array(billingNoteSchema),
});

const usd = z.number().finite().nonnegative();
const positiveInt = z.number().int().positive();

const planSchema = z.strictObject({
  id,
  toolId: id,
  name: text,
  monthlyPriceUsd: usd.nullable(),
  annualPriceUsdPerYear: usd.nullable(),
  creditsPerMonth: z.number().int().nonnegative().nullable(),
  creditReset: z.enum(['monthly']),
  rollover: text,
  payAsYouGo: z.strictObject({ credits: positiveInt, priceUsd: usd }).nullable(),
  concurrentBrowsers: positiveInt.nullable(),
  scrapeRequestsPerMinute: positiveInt.nullable(),
  availableOperationIds: z.array(id).min(1),
  sourceIds: z.array(id).min(1),
  evidence: text,
});

const rateComponentSchema = z.strictObject({
  label: text,
  /** Credits per unit. `null` means the vendor publishes no usable rate. */
  credits: z.number().int().nonnegative().nullable(),
  sourceId: id,
  evidence: text,
});

const limitSchema = z.strictObject({
  kind: z.enum(['maxChecksPerDay', 'maxPagesPerUnit']),
  value: positiveInt,
  text,
  sourceId: id,
});

const operationSchema = z.strictObject({
  id,
  toolId: id,
  name: text,
  unit: z.enum(['page check']),
  rateComponents: z.array(rateComponentSchema).min(1),
  limits: z.array(limitSchema),
  inputs: z.array(text).min(1),
  outputs: z.array(text).min(1),
  vendorResponsibilities: z.array(text).min(1),
  setupUrl: httpsUrl,
});

const approachSchema = z.strictObject({
  id,
  operationId: id,
  label: text,
  defaultSelected: z.boolean(),
  effort: z.enum(['low', 'medium', 'high']),
  userSteps: z.array(text).min(1),
});

const exampleSchema = z.strictObject({
  provenance: text,
  row: z.strictObject({
    url: httpsUrl,
    priorPrice: z.string().regex(DECIMAL_PATTERN),
    currentPrice: z.string().regex(DECIMAL_PATTERN),
    currency: z.string().regex(/^[A-Z]{3}$/, 'Use an ISO 4217 currency code'),
    observedAt: z.iso.datetime(),
  }),
});

const taskSchema = z.strictObject({
  id,
  title: text,
  summary: text,
  synonyms: z.array(text).min(1),
  approaches: z.array(approachSchema).min(1),
  example: exampleSchema.nullable(),
});

const catalogShape = z.strictObject({
  schemaVersion: z.literal(1),
  sources: z.array(sourceSchema).min(1),
  tools: z.array(toolSchema).min(1),
  plans: z.array(planSchema),
  operations: z.array(operationSchema).min(1),
  tasks: z.array(taskSchema).min(1),
});

export type Catalog = z.infer<typeof catalogShape>;
export type Source = Catalog['sources'][number];
export type Tool = Catalog['tools'][number];
export type Plan = Catalog['plans'][number];
export type Operation = Catalog['operations'][number];
export type RateComponent = Operation['rateComponents'][number];
export type OperationLimit = Operation['limits'][number];
export type Task = Catalog['tasks'][number];
export type Approach = Task['approaches'][number];

/** Cross-record checks that a per-field schema cannot express. */
function checkIntegrity(catalog: Catalog, ctx: z.RefinementCtx): void {
  const issue = (path: (string | number)[], message: string) =>
    ctx.addIssue({ code: 'custom', path, message });

  const seen = new Map<string, string>();
  const claim = (recordId: string, path: (string | number)[]) => {
    const prior = seen.get(recordId);
    if (prior) issue(path, `Duplicate ID "${recordId}" (also used at ${prior})`);
    else seen.set(recordId, path.join('.'));
  };

  catalog.sources.forEach((s, i) => claim(s.id, ['sources', i, 'id']));
  catalog.tools.forEach((t, i) => claim(t.id, ['tools', i, 'id']));
  catalog.plans.forEach((p, i) => claim(p.id, ['plans', i, 'id']));
  catalog.operations.forEach((o, i) => claim(o.id, ['operations', i, 'id']));
  catalog.tasks.forEach((t, i) => {
    claim(t.id, ['tasks', i, 'id']);
    t.approaches.forEach((a, j) => claim(a.id, ['tasks', i, 'approaches', j, 'id']));
  });

  const sources = new Map(catalog.sources.map((s) => [s.id, s]));
  const tools = new Set(catalog.tools.map((t) => t.id));
  const operations = new Map(catalog.operations.map((o) => [o.id, o]));

  const needSource = (sourceId: string, path: (string | number)[]) => {
    if (!sources.has(sourceId)) issue(path, `Unknown source "${sourceId}"`);
  };

  catalog.sources.forEach((s, i) => {
    if (s.review.type !== 'illustrative' && !s.review.reviewedOn) {
      issue(['sources', i, 'review', 'reviewedOn'], 'Reviewed sources need a review date');
    }
  });

  catalog.tools.forEach((t, i) => {
    needSource(t.pricingSourceId, ['tools', i, 'pricingSourceId']);
    t.billingNotes.forEach((n, j) => needSource(n.sourceId, ['tools', i, 'billingNotes', j, 'sourceId']));
  });

  catalog.plans.forEach((p, i) => {
    if (!tools.has(p.toolId)) issue(['plans', i, 'toolId'], `Unknown tool "${p.toolId}"`);
    p.sourceIds.forEach((sid, j) => needSource(sid, ['plans', i, 'sourceIds', j]));
    p.availableOperationIds.forEach((oid, j) => {
      const op = operations.get(oid);
      if (!op) issue(['plans', i, 'availableOperationIds', j], `Unknown operation "${oid}"`);
      else if (op.toolId !== p.toolId) {
        issue(['plans', i, 'availableOperationIds', j], `Operation "${oid}" belongs to another tool`);
      }
    });
  });

  catalog.operations.forEach((o, i) => {
    if (!tools.has(o.toolId)) issue(['operations', i, 'toolId'], `Unknown tool "${o.toolId}"`);
    o.rateComponents.forEach((c, j) => needSource(c.sourceId, ['operations', i, 'rateComponents', j, 'sourceId']));
    o.limits.forEach((l, j) => needSource(l.sourceId, ['operations', i, 'limits', j, 'sourceId']));
  });

  catalog.tasks.forEach((t, i) => {
    const normalized = new Set<string>();
    t.synonyms.forEach((syn, j) => {
      const key = normalizeTokens(syn).join(' ');
      if (!key) issue(['tasks', i, 'synonyms', j], 'Synonym has no searchable words');
      else if (normalized.has(key)) issue(['tasks', i, 'synonyms', j], `Duplicate synonym "${syn}"`);
      normalized.add(key);
    });
    t.approaches.forEach((a, j) => {
      if (!operations.has(a.operationId)) {
        issue(['tasks', i, 'approaches', j, 'operationId'], `Unknown operation "${a.operationId}"`);
      }
    });
    if (!t.approaches.some((a) => a.defaultSelected)) {
      issue(['tasks', i, 'approaches'], 'At least one approach must be selected by default');
    }
  });
}

export const catalogSchema = catalogShape.superRefine(checkIntegrity);

export class CatalogValidationError extends Error {
  constructor(public readonly issues: string[]) {
    super(`Invalid catalog:\n${issues.map((m) => `  - ${m}`).join('\n')}`);
    this.name = 'CatalogValidationError';
  }
}

/** Validate untrusted catalog data, throwing a readable error listing every problem. */
export function validateCatalog(input: unknown): Catalog {
  const result = catalogSchema.safeParse(input);
  if (!result.success) {
    throw new CatalogValidationError(
      result.error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`),
    );
  }
  return result.data;
}

// ---------------------------------------------------------------------------
// Review coverage
// ---------------------------------------------------------------------------

export interface Coverage {
  /** Tools whose every price, plan, and limit is backed by a non-illustrative source. */
  reviewedTools: number;
  totalTools: number;
  /** Tools with at least one live workflow test on record. */
  liveTestedTools: number;
  reviewedTasks: number;
  latestReviewDate: string | null;
}

function sourceIdsForTool(catalog: Catalog, toolId: string): string[] {
  const tool = catalog.tools.find((t) => t.id === toolId);
  const ids = new Set<string>(tool ? [tool.pricingSourceId, ...tool.billingNotes.map((n) => n.sourceId)] : []);
  for (const p of catalog.plans) if (p.toolId === toolId) p.sourceIds.forEach((s) => ids.add(s));
  for (const o of catalog.operations) {
    if (o.toolId !== toolId) continue;
    o.rateComponents.forEach((c) => ids.add(c.sourceId));
    o.limits.forEach((l) => ids.add(l.sourceId));
  }
  return [...ids];
}

export function isToolReviewed(catalog: Catalog, toolId: string): boolean {
  const tool = catalog.tools.find((t) => t.id === toolId);
  if (!tool || tool.status !== 'reviewed') return false;
  const sources = new Map(catalog.sources.map((s) => [s.id, s]));
  const ids = sourceIdsForTool(catalog, toolId);
  return ids.length > 0 && ids.every((sid) => {
    const s = sources.get(sid);
    return !!s && s.review.type !== 'illustrative' && !!s.review.reviewedOn;
  });
}

export function computeCoverage(catalog: Catalog): Coverage {
  const reviewed = new Set(catalog.tools.filter((t) => isToolReviewed(catalog, t.id)).map((t) => t.id));
  const sources = new Map(catalog.sources.map((s) => [s.id, s]));
  const liveTested = catalog.tools.filter(
    (t) =>
      reviewed.has(t.id) &&
      sourceIdsForTool(catalog, t.id).some((sid) => sources.get(sid)?.review.type === 'live-workflow-test'),
  );
  const opTool = new Map(catalog.operations.map((o) => [o.id, o.toolId]));
  const reviewedTasks = catalog.tasks.filter((t) =>
    t.approaches.some((a) => reviewed.has(opTool.get(a.operationId) ?? '')),
  );
  const dates = catalog.sources
    .filter((s) => s.review.type !== 'illustrative' && s.review.reviewedOn)
    .map((s) => s.review.reviewedOn as string)
    .sort();
  return {
    reviewedTools: reviewed.size,
    totalTools: catalog.tools.length,
    liveTestedTools: liveTested.length,
    reviewedTasks: reviewedTasks.length,
    latestReviewDate: dates.at(-1) ?? null,
  };
}

// ---------------------------------------------------------------------------
// Validated catalog singleton and lookups
// ---------------------------------------------------------------------------

/** The one validated catalog. Import fails (and so does the build) if the data is invalid. */
export const catalog: Catalog = validateCatalog(rawCatalog);

export function getTask(c: Catalog, taskId: string): Task | undefined {
  return c.tasks.find((t) => t.id === taskId);
}

export function getOperation(c: Catalog, operationId: string): Operation | undefined {
  return c.operations.find((o) => o.id === operationId);
}

export function getTool(c: Catalog, toolId: string): Tool | undefined {
  return c.tools.find((t) => t.id === toolId);
}

export function getSource(c: Catalog, sourceId: string): Source | undefined {
  return c.sources.find((s) => s.id === sourceId);
}

export function plansForTool(c: Catalog, toolId: string): Plan[] {
  return c.plans.filter((p) => p.toolId === toolId);
}

/** Sources cited by an operation's rates and limits, in first-cited order. */
export function sourcesForOperation(c: Catalog, op: Operation): Source[] {
  const ids = [...new Set([...op.rateComponents.map((r) => r.sourceId), ...op.limits.map((l) => l.sourceId)])];
  return ids.map((sid) => getSource(c, sid)).filter((s): s is Source => !!s);
}

/** Public JSON document: the validated records plus derived coverage. */
export function getPublicCatalog(c: Catalog = catalog) {
  return { ...c, coverage: computeCoverage(c) };
}
