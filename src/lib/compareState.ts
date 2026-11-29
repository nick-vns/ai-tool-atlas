/**
 * Shareable comparison state ⇄ URL query string.
 *
 *   /compare/?task=<taskId>&pages=50&checks=1&days=30&options=a,b,c
 *
 * Parsing never throws: malformed values fall back to defaults and produce a
 * notice that the UI announces.
 */
import type { Catalog, Task } from './catalog';
import { DEFAULT_WORKLOAD, parseWorkloadValue, type Workload, type WorkloadField } from './pricing';

export const PARAM_NAMES: Record<WorkloadField, string> = {
  pages: 'pages',
  checksPerDay: 'checks',
  days: 'days',
};

const MAX_PARAM_LENGTH = 500;

export interface CompareState {
  /** The raw `task` parameter, or null when the link has none. */
  requestedTaskId: string | null;
  task: Task | undefined;
  workload: Workload;
  selectedApproachIds: string[];
  notices: string[];
}

interface ParamReader {
  get(name: string): string | null;
}

export function parseCompareState(params: ParamReader, catalog: Catalog): CompareState {
  const notices: string[] = [];
  const requestedTaskId = params.get('task')?.slice(0, MAX_PARAM_LENGTH) ?? null;
  const task = catalog.tasks.find((t) => t.id === requestedTaskId);

  const workload = { ...DEFAULT_WORKLOAD };
  for (const field of Object.keys(PARAM_NAMES) as WorkloadField[]) {
    const raw = params.get(PARAM_NAMES[field]);
    if (raw === null) continue;
    const parsed = parseWorkloadValue(field, raw.slice(0, MAX_PARAM_LENGTH));
    if (parsed.ok) workload[field] = parsed.value;
    else notices.push(`Ignored the link's "${PARAM_NAMES[field]}" value. ${parsed.error} Using ${workload[field]}.`);
  }

  let selectedApproachIds: string[] = [];
  if (task) {
    const known = new Set(task.approaches.map((a) => a.id));
    const rawOptions = params.get('options');
    if (rawOptions !== null) {
      const requested = [...new Set(rawOptions.slice(0, MAX_PARAM_LENGTH).split(',').map((s) => s.trim()).filter(Boolean))];
      const unknown = requested.filter((r) => !known.has(r));
      selectedApproachIds = task.approaches.filter((a) => requested.includes(a.id)).map((a) => a.id);
      if (unknown.length > 0) {
        notices.push(`Ignored ${unknown.length === 1 ? 'an unknown option' : `${unknown.length} unknown options`} in the link.`);
      }
    }
    if (selectedApproachIds.length === 0) {
      if (rawOptions !== null) notices.push('No valid options were selected, so the default options are shown.');
      selectedApproachIds = task.approaches.filter((a) => a.defaultSelected).map((a) => a.id);
    }
  }

  return { requestedTaskId, task, workload, selectedApproachIds, notices };
}

export function buildCompareQuery(taskId: string, workload: Workload, approachIds: readonly string[]): string {
  const params = new URLSearchParams();
  params.set('task', taskId);
  for (const field of Object.keys(PARAM_NAMES) as WorkloadField[]) {
    params.set(PARAM_NAMES[field], String(workload[field]));
  }
  params.set('options', approachIds.join(','));
  return `?${params.toString().replace(/%2C/g, ',')}`;
}

export function compareHref(taskId: string, workload: Workload = DEFAULT_WORKLOAD, approachIds?: readonly string[]): string {
  const query = approachIds
    ? buildCompareQuery(taskId, workload, approachIds)
    : `?${new URLSearchParams({ task: taskId }).toString()}`;
  return `/compare/${query}`;
}
