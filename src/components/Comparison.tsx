'use client';

import Link from 'next/link';
import { useSearchParams, type ReadonlyURLSearchParams } from 'next/navigation';
import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { Approach, Catalog, Operation, Plan, Source, Task, Tool } from '@/lib/catalog';
import { buildCompareQuery, parseCompareState, PARAM_NAMES } from '@/lib/compareState';
import {
  estimate,
  formatInt,
  formatUsd,
  parseWorkloadValue,
  qualifyPlans,
  smallestCoveringPlan,
  WORKLOAD_BOUNDS,
  WORKLOAD_FIELDS,
  MAX_DAYS_PER_BILLING_PERIOD,
  type Estimate,
  type PlanFit,
  type Workload,
  type WorkloadField,
} from '@/lib/pricing';

interface Resolved {
  approach: Approach;
  operation: Operation;
  tool: Tool;
  plans: Plan[];
  sources: Source[];
}

const EFFORT_TEXT: Record<Approach['effort'], string> = {
  low: 'Low',
  medium: 'Medium',
  high: 'High',
};

const STATUS_TEXT: Record<PlanFit['status'], string> = {
  covers: 'Covers',
  exceeds: 'Over allowance',
  unknown: 'Unknown',
  unavailable: 'Not offered',
};

const FIELD_HINTS: Record<WorkloadField, string> = {
  pages: 'Public pages to check',
  checksPerDay: 'How often each page is checked',
  days: 'Length of the scenario',
};

function resolveApproach(catalog: Catalog, approach: Approach): Resolved | undefined {
  const operation = catalog.operations.find((o) => o.id === approach.operationId);
  const tool = operation && catalog.tools.find((t) => t.id === operation.toolId);
  if (!operation || !tool) return undefined;
  const sourceIds = [
    ...new Set([...operation.rateComponents.map((c) => c.sourceId), ...operation.limits.map((l) => l.sourceId)]),
  ];
  return {
    approach,
    operation,
    tool,
    plans: catalog.plans.filter((p) => p.toolId === tool.id),
    sources: sourceIds.map((id) => catalog.sources.find((s) => s.id === id)).filter((s): s is Source => !!s),
  };
}

function SourceLink({ source }: { source: Source | undefined }) {
  if (!source) return null;
  return (
    <a href={source.url} target="_blank" rel="noopener noreferrer">
      {source.title}
      <span className="visually-hidden"> (opens in a new tab)</span>
    </a>
  );
}

function reviewText(sources: Source[]): string {
  const docs = sources.filter((s) => s.review.type === 'documentation' && s.review.reviewedOn);
  const live = sources.filter((s) => s.review.type === 'live-workflow-test' && s.review.reviewedOn);
  const dates = (list: Source[]) => [...new Set(list.map((s) => s.review.reviewedOn as string))].sort().join(', ');
  const parts: string[] = [];
  if (docs.length) parts.push(`Documentation reviewed ${dates(docs)}`);
  if (live.length) parts.push(`live workflow tested ${dates(live)}`);
  else parts.push('not live-tested');
  if (sources.some((s) => s.review.type === 'illustrative')) parts.push('includes illustrative figures');
  return parts.join('; ') + '.';
}

const plural = (n: number, one: string, many: string) => `${formatInt(n)} ${n === 1 ? one : many}`;

/** "50 pages × 1 check/day × 30 days" */
function workloadText(w: Workload): string {
  return `${plural(w.pages, 'page', 'pages')} × ${plural(w.checksPerDay, 'check', 'checks')}/day × ${plural(w.days, 'day', 'days')}`;
}

const subscribe = () => () => {};
const getOrigin = () => window.location.origin;
const getPathname = () => window.location.pathname;
const getServerValue = () => '';

/**
 * Reads the link once per task. The view then owns the state and mirrors it
 * into the URL with replaceState, so it only remounts when navigation changes
 * the task itself (for example, from the task chooser).
 */
export default function Comparison({ catalog }: { catalog: Catalog }) {
  const searchParams = useSearchParams();
  return <ComparisonView key={searchParams.get('task') ?? ''} catalog={catalog} searchParams={searchParams} />;
}

function ComparisonView({ catalog, searchParams }: { catalog: Catalog; searchParams: URLSearchParams | ReadonlyURLSearchParams }) {
  const [initial] = useState(() => parseCompareState(searchParams, catalog));
  const task = initial.task;

  const [drafts, setDrafts] = useState<Record<WorkloadField, string>>(() => ({
    pages: String(initial.workload.pages),
    checksPerDay: String(initial.workload.checksPerDay),
    days: String(initial.workload.days),
  }));
  const [workload, setWorkload] = useState<Workload>(initial.workload);
  const [selected, setSelected] = useState<string[]>(initial.selectedApproachIds);
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle');
  const shareInputRef = useRef<HTMLInputElement>(null);

  const origin = useSyncExternalStore(subscribe, getOrigin, getServerValue);
  const pathname = useSyncExternalStore(subscribe, getPathname, getServerValue);

  const errors = useMemo(() => {
    const out: Partial<Record<WorkloadField, string>> = {};
    for (const f of WORKLOAD_FIELDS) {
      const r = parseWorkloadValue(f, drafts[f]);
      if (!r.ok) out[f] = r.error;
    }
    return out;
  }, [drafts]);
  const hasErrors = Object.keys(errors).length > 0;

  // Keep selection order stable (catalog order), whatever order the user clicked in.
  const orderedSelected = useMemo(
    () => (task ? task.approaches.filter((a) => selected.includes(a.id)).map((a) => a.id) : []),
    [task, selected],
  );
  const query = task ? buildCompareQuery(task.id, workload, orderedSelected) : '';
  const shareUrl = origin && task ? `${origin}${pathname}${query}` : '';

  useEffect(() => {
    if (!task) return;
    const next = `${window.location.pathname}${query}`;
    if (`${window.location.pathname}${window.location.search}` !== next) {
      window.history.replaceState(window.history.state, '', next);
    }
  }, [task, query]);

  const fieldIds = {
    pages: useId(),
    checksPerDay: useId(),
    days: useId(),
  } satisfies Record<WorkloadField, string>;

  if (!task) {
    return (
      <>
        {initial.requestedTaskId === null ? (
          <h1>Choose a comparison</h1>
        ) : (
          <>
            <h1>Comparison not found</h1>
            <div className="notice notice-bad" role="alert">
              <p>This link does not point to a task in the directory. It may be mistyped or out of date.</p>
            </div>
          </>
        )}
        <p>Available comparisons:</p>
        <ul>
          {catalog.tasks.map((t) => (
            <li key={t.id}>
              <Link href={`/compare/?task=${encodeURIComponent(t.id)}`}>{t.title}</Link>
            </li>
          ))}
        </ul>
        <p>
          <Link href="/workflows/">Search tasks</Link>
        </p>
      </>
    );
  }

  const onFieldChange = (field: WorkloadField, value: string) => {
    setDrafts((d) => ({ ...d, [field]: value }));
    const parsed = parseWorkloadValue(field, value);
    if (parsed.ok) setWorkload((w) => ({ ...w, [field]: parsed.value }));
    setCopyState('idle');
  };

  const toggle = (id: string, on: boolean) => {
    setSelected((s) => (on ? [...new Set([...s, id])] : s.filter((x) => x !== id)));
    setCopyState('idle');
  };

  const copyLink = async () => {
    try {
      if (!navigator.clipboard?.writeText) throw new Error('Clipboard unavailable');
      await navigator.clipboard.writeText(shareUrl);
      setCopyState('copied');
    } catch {
      setCopyState('failed');
      shareInputRef.current?.focus();
      shareInputRef.current?.select();
    }
  };

  const resolved = task.approaches
    .filter((a) => orderedSelected.includes(a.id))
    .map((a) => resolveApproach(catalog, a))
    .filter((r): r is Resolved => !!r);

  const rows = resolved.map((r) => {
    const est = estimate(r.operation, workload);
    const fits = qualifyPlans(r.plans, est);
    return { ...r, est, fits, best: smallestCoveringPlan(fits) };
  });

  const toolsShown = [...new Map(resolved.map((r) => [r.tool.id, r.tool])).values()];

  return (
    <>
      <p className="small">
        <Link href="/workflows/">← All tasks</Link>
      </p>
      <h1>{task.title}</h1>
      <p className="lede">{task.summary}</p>

      {initial.notices.length > 0 && (
        <div className="notice notice-warn" role="status" data-testid="url-notices">
          <strong>Some link settings were adjusted:</strong>
          <ul>
            {initial.notices.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
        </div>
      )}

      <section aria-labelledby="controls-heading" className="controls">
        <h2 id="controls-heading">Workload</h2>
        <form onSubmit={(e) => e.preventDefault()} noValidate>
          <fieldset className="workload-fields">
            <legend className="visually-hidden">Workload</legend>
            {WORKLOAD_FIELDS.map((field) => {
              const { label, min, max } = WORKLOAD_BOUNDS[field];
              const id = fieldIds[field];
              const error = errors[field];
              return (
                <div className="field" key={field}>
                  <label htmlFor={id}>{label}</label>
                  <input
                    id={id}
                    name={PARAM_NAMES[field]}
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    autoComplete="off"
                    value={drafts[field]}
                    onChange={(e) => onFieldChange(field, e.target.value)}
                    aria-invalid={error ? true : undefined}
                    aria-describedby={`${id}-hint${error ? ` ${id}-error` : ''}`}
                  />
                  <span id={`${id}-hint`} className="field-hint">
                    {FIELD_HINTS[field]}. Whole number, {formatInt(min)} to {formatInt(max)}.
                  </span>
                  <p id={`${id}-error`} className="field-error" role="alert">
                    {error ?? ''}
                  </p>
                </div>
              );
            })}
          </fieldset>
        </form>
        {hasErrors && (
          <p className="notice notice-warn small" data-testid="stale-note">
            Results below still use the last valid workload: {workloadText(workload)}.
          </p>
        )}

        <fieldset className="option-picker">
          <legend>Options to compare</legend>
          {task.approaches.map((a) => {
            const r = resolveApproach(catalog, a);
            return (
              <label key={a.id}>
                <input
                  type="checkbox"
                  name="options"
                  value={a.id}
                  checked={selected.includes(a.id)}
                  onChange={(e) => toggle(a.id, e.target.checked)}
                />
                <span>
                  <strong>{a.label}</strong>
                  <br />
                  <span className="small muted">
                    Vendor: {r?.tool.vendor ?? 'Unknown'} · Operation: {r?.operation.name ?? 'Unknown'}
                  </span>
                </span>
              </label>
            );
          })}
        </fieldset>

        <div className="share">
          <label htmlFor="share-url">Link to this comparison</label>
          <div className="share-row">
            <input
              id="share-url"
              ref={shareInputRef}
              type="url"
              readOnly
              value={shareUrl}
              onFocus={(e) => e.currentTarget.select()}
              aria-describedby="copy-status"
            />
            <button type="button" onClick={copyLink} disabled={!shareUrl}>
              Copy link
            </button>
          </div>
          <p id="copy-status" role="status" aria-live="polite" className="small" data-testid="copy-status">
            {copyState === 'copied' && 'Link copied. It restores this workload and these options.'}
            {copyState === 'failed' &&
              'Could not copy automatically. The link is selected in the box above. Copy it with your device’s copy command.'}
          </p>
        </div>
      </section>

      <section aria-labelledby="results-heading">
        <h2 id="results-heading">Results</h2>
        {rows.length === 0 ? (
          <div className="card empty-state" role="status">
            Select at least one option to compare.
          </div>
        ) : (
          <>
            <div className="table-wrap">
              <table className="stack-table" data-testid="summary-table">
                <caption>
                  {workloadText(workload)}. Credits are usage, not a bill.
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Option</th>
                    <th scope="col">Vendor</th>
                    <th scope="col">Operation</th>
                    <th scope="col" className="num">
                      Credits per check
                    </th>
                    <th scope="col" className="num">
                      Total credits
                    </th>
                    <th scope="col">Smallest plan that covers it</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map(({ approach, tool, operation, est, best }) => (
                    <tr key={approach.id} data-testid={`summary-${approach.id}`}>
                      <th scope="row">{approach.label}</th>
                      <td data-label="Vendor">{tool.vendor}</td>
                      <td data-label="Operation">{operation.name}</td>
                      <td data-label="Credits per check" className="num">
                        {est.creditsPerCheck === null ? 'Unknown' : formatInt(est.creditsPerCheck)}
                      </td>
                      <td data-label="Total credits" className="num" data-testid={`total-${approach.id}`}>
                        {est.blocked ? 'Not runnable' : est.totalCredits === null ? 'Unknown' : formatInt(est.totalCredits)}
                      </td>
                      <td data-label="Smallest plan">
                        {best ? best.planName : est.blocked ? 'See limits' : 'None published'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="options">
              {rows.map((row) => (
                <OptionCard key={row.approach.id} {...row} catalog={catalog} />
              ))}
            </div>
          </>
        )}
      </section>

      {toolsShown.length > 0 && (
        <section aria-labelledby="assumptions-heading">
          <h2 id="assumptions-heading">Assumptions and billing terms</h2>
          {toolsShown.map((tool) => (
            <div key={tool.id} className="card">
              <h3>{tool.vendor}</h3>
              <ul>
                <li>
                  Plan fit uses the most credits that can fall into one monthly billing period: credits per day ×{' '}
                  {MAX_DAYS_PER_BILLING_PERIOD} days, or the full total for shorter scenarios. Usage is assumed to be
                  spread evenly across days.
                </li>
                {tool.billingNotes.map((note) => (
                  <li key={note.topic}>
                    <strong>{note.topic}:</strong> {note.text}{' '}
                    <span className="small">
                      (Source: <SourceLink source={catalog.sources.find((s) => s.id === note.sourceId)} />)
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </section>
      )}

      {task.example && <ExampleRow task={task} />}
    </>
  );
}

function OptionCard({
  approach,
  operation,
  tool,
  sources,
  est,
  fits,
  best,
  catalog,
}: Resolved & { est: Estimate; fits: PlanFit[]; best: PlanFit | undefined; catalog: Catalog }) {
  const headingId = useId();
  const sourceById = (id: string) => catalog.sources.find((s) => s.id === id);
  const planSources = [...new Set(fits.flatMap((f) => catalog.plans.find((p) => p.id === f.planId)?.sourceIds ?? []))];
  const plan = (id: string) => catalog.plans.find((p) => p.id === id);
  const bestPlan = best && plan(best.planId);
  const multi = est.billingPeriodScope === 'spans-multiple-periods';

  return (
    <article className="card option" aria-labelledby={headingId} data-testid={`option-${approach.id}`}>
      <h3 id={headingId}>{approach.label}</h3>
      <dl className="option-meta">
        <dt>Vendor</dt>
        <dd>{tool.vendor}</dd>
        <dt>Operation</dt>
        <dd>{operation.name}</dd>
        <dt>Setup effort</dt>
        <dd>
          {EFFORT_TEXT[approach.effort]} ({approach.userSteps.length} steps you own)
        </dd>
      </dl>

      <h4>Usage</h4>
      <dl className="figures">
        <div className="figure">
          <dt>Billable checks</dt>
          <dd>{formatInt(est.billableChecks)}</dd>
        </div>
        <div className="figure">
          <dt>Credits per check</dt>
          <dd>{est.creditsPerCheck === null ? 'Unknown' : formatInt(est.creditsPerCheck)}</dd>
        </div>
        <div className="figure">
          <dt>Total credits</dt>
          <dd data-testid={`card-total-${approach.id}`}>
            {est.totalCredits === null ? 'Unknown' : formatInt(est.totalCredits)}
          </dd>
        </div>
      </dl>
      <p className="formula" data-testid={`formula-${approach.id}`}>
        {est.formula}
      </p>

      <p className="small">Per-check rate components:</p>
      <ul className="components">
        {est.components.map((c) => (
          <li key={c.label}>
            <strong>{c.label}:</strong> {c.credits === null ? 'no published rate' : plural(c.credits, 'credit', 'credits')}.{' '}
            <span className="small muted">
              {c.evidence} <SourceLink source={sourceById(c.sourceId)} />
            </span>
          </li>
        ))}
      </ul>

      {est.limits.length > 0 && (
        <>
          <h4>Operation limits</h4>
          <ul>
            {est.limits.map((l) => (
              <li key={l.kind} className={l.severity === 'blocked' ? 'field-error' : undefined}>
                {l.message} <span className="small muted">{l.text}</span>{' '}
                <SourceLink source={sourceById(l.sourceId)} />
              </li>
            ))}
          </ul>
        </>
      )}

      <h4>Plan limits</h4>
      {est.blocked ? (
        <p className="notice notice-bad small">This workload exceeds an operation limit, so no plan can run it as entered.</p>
      ) : est.peakCreditsPerBillingPeriod === null ? (
        <p className="notice notice-warn small">
          Credit use is unknown because no rate is published for: {est.unknownComponents.join(', ')}. Plan fit cannot
          be determined.
        </p>
      ) : (
        <p className="small">
          {multi
            ? `This ${formatInt(est.workload.days)}-day scenario spans more than one monthly billing period. The total is usage only. Up to ${formatInt(est.peakCreditsPerBillingPeriod)} credits can fall in a single period.`
            : `Up to ${formatInt(est.peakCreditsPerBillingPeriod)} credits can fall in a single monthly billing period. The scenario may still straddle a renewal date.`}
        </p>
      )}
      <div className="table-wrap">
        <table className="stack-table" data-testid={`plans-${approach.id}`}>
          <thead>
            <tr>
              <th scope="col">Plan</th>
              <th scope="col" className="num">
                Credits / month
              </th>
              <th scope="col">Fit</th>
              <th scope="col">Subscription (USD, excl. tax)</th>
            </tr>
          </thead>
          <tbody>
            {fits.map((f) => {
              const p = plan(f.planId);
              return (
                <tr key={f.planId}>
                  <th scope="row">{f.planName}</th>
                  <td data-label="Credits / month" className="num">
                    {f.creditsPerMonth === null ? 'Custom' : formatInt(f.creditsPerMonth)}
                  </td>
                  <td data-label="Fit">
                    <span className={`badge badge-${f.status}`}>{STATUS_TEXT[f.status]}</span>
                    {f.status === 'covers' && f.marginCredits !== null && (
                      <span className="small muted"> {formatInt(f.marginCredits)} spare</span>
                    )}
                    {f.status === 'exceeds' && f.marginCredits !== null && (
                      <span className="small muted"> short {formatInt(f.marginCredits)}/period</span>
                    )}
                  </td>
                  <td data-label="Subscription">
                    {f.monthlyPriceUsd === null
                      ? 'Custom pricing'
                      : f.monthlyPriceUsd === 0
                        ? 'Free'
                        : `${formatUsd(f.monthlyPriceUsd)}/month${f.annualPriceUsdPerYear !== null ? ` or ${formatUsd(f.annualPriceUsdPerYear)}/year` : ''}`}
                    {p?.payAsYouGo && f.status === 'exceeds' && (
                      <span className="small muted">
                        {' '}
                        · Top-ups: {formatInt(p.payAsYouGo.credits)} credits per {formatUsd(p.payAsYouGo.priceUsd)}
                      </span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {bestPlan && best && (
        <p className="notice notice-ok small" data-testid={`best-plan-${approach.id}`}>
          Smallest plan whose monthly allowance covers this, if the account has no other usage:{' '}
          <strong>{best.planName}</strong>
          {best.monthlyPriceUsd === 0
            ? ' (free).'
            : `, ${formatUsd(best.monthlyPriceUsd as number)} per month${
                best.annualPriceUsdPerYear !== null
                  ? ` billed monthly, or ${formatUsd(best.annualPriceUsdPerYear)} per year billed annually (credits still reset monthly)`
                  : ''
              }. Excludes tax.`}
          {multi && ' This is the subscription price per billing period, not a total for the scenario.'}
        </p>
      )}
      {!best && !est.blocked && est.peakCreditsPerBillingPeriod !== null && (
        <p className="notice notice-warn small">
          No plan with a published price covers this usage. Credit shortfalls are not converted to dollars because the
          pay-as-you-go and overage terms do not fully specify the cost.
        </p>
      )}
      <p className="small muted">
        Plan sources:{' '}
        {planSources.map((id, i) => (
          <span key={id}>
            {i > 0 && ', '}
            <SourceLink source={sourceById(id)} />
          </span>
        ))}
      </p>

      <div className="lists">
        <div>
          <h4>Inputs</h4>
          <ul>
            {operation.inputs.map((x) => (
              <li key={x}>{x}</li>
            ))}
          </ul>
        </div>
        <div>
          <h4>Outputs</h4>
          <ul>
            {operation.outputs.map((x) => (
              <li key={x}>{x}</li>
            ))}
          </ul>
        </div>
        <div>
          <h4>{tool.vendor} handles</h4>
          <ul>
            {operation.vendorResponsibilities.map((x) => (
              <li key={x}>{x}</li>
            ))}
          </ul>
        </div>
        <div>
          <h4>You own</h4>
          <ol>
            {approach.userSteps.map((x) => (
              <li key={x}>{x}</li>
            ))}
          </ol>
        </div>
      </div>

      <h4>Evidence</h4>
      <ul className="small">
        <li>
          Pricing: <SourceLink source={sourceById(tool.pricingSourceId)} />
        </li>
        <li>
          Setup guide:{' '}
          <a href={operation.setupUrl} target="_blank" rel="noopener noreferrer">
            {operation.setupUrl}
            <span className="visually-hidden"> (opens in a new tab)</span>
          </a>
        </li>
        <li>
          Rate sources:{' '}
          {sources.map((s, i) => (
            <span key={s.id}>
              {i > 0 && ', '}
              <SourceLink source={s} />
            </span>
          ))}
        </li>
        <li data-testid={`review-${approach.id}`}>Review: {reviewText([...sources, ...planSources.map(sourceById).filter((s): s is Source => !!s)])}</li>
      </ul>
    </article>
  );
}

function ExampleRow({ task }: { task: Task }) {
  const ex = task.example;
  if (!ex) return null;
  const { row } = ex;
  return (
    <section aria-labelledby="example-heading">
      <h2 id="example-heading">Example tracking spreadsheet row</h2>
      <p className="small muted" data-testid="example-provenance">
        Provenance: {ex.provenance}
      </p>
      <div className="table-wrap">
        <table className="stack-table">
          <thead>
            <tr>
              <th scope="col">URL</th>
              <th scope="col" className="num">
                Prior price
              </th>
              <th scope="col" className="num">
                Current price
              </th>
              <th scope="col">Currency</th>
              <th scope="col">Observed at (UTC)</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td data-label="URL">
                <code>{row.url}</code>
              </td>
              <td data-label="Prior price" className="num">
                {row.priorPrice}
              </td>
              <td data-label="Current price" className="num">
                {row.currentPrice}
              </td>
              <td data-label="Currency">{row.currency}</td>
              <td data-label="Observed at">
                <time dateTime={row.observedAt}>{row.observedAt}</time>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  );
}
