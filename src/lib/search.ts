/**
 * Task search with synonym matching. Kept free of the schema library so the
 * browser bundle stays small; catalog.ts re-exports these helpers.
 */
import type { Task } from './catalog';

const STOP_WORDS = new Set([
  'a', 'an', 'and', 'the', 'of', 'on', 'for', 'to', 'in', 'my', 'our', 'with', 'from', 'i', 'want', 'how', 'do',
]);

/** Light stemming so "prices", "pricing" and "price" — or "tracking"/"track" — match. */
function stem(word: string): string {
  if (word.length > 5 && word.endsWith('ing')) return word.slice(0, -3).replace(/(.)\1$/, '$1');
  if (word.length > 4 && word.endsWith('ies')) return `${word.slice(0, -3)}y`;
  if (word.length > 3 && word.endsWith('s') && !word.endsWith('ss')) return word.slice(0, -1);
  return word;
}

/** Lowercase, strip punctuation, drop stop words, stem. */
export function normalizeTokens(input: string): string[] {
  return input
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w && !STOP_WORDS.has(w))
    .map(stem)
    .map((w) => (w === 'pric' ? 'price' : w));
}

/** The task fields search reads. */
export type Searchable = Pick<Task, 'title' | 'summary' | 'synonyms'>;

export interface TaskMatch<T extends Searchable = Task> {
  task: T;
  score: number;
}

/**
 * Every meaningful query word must match a word in the task title, summary, or
 * synonyms (prefix match, so partial typing works). Phrase matches on a synonym
 * rank highest.
 */
export function searchTasks<T extends Searchable>(tasks: readonly T[], query: string): TaskMatch<T>[] {
  const queryTokens = normalizeTokens(query);
  if (queryTokens.length === 0) return tasks.map((task) => ({ task, score: 0 }));
  const phrase = queryTokens.join(' ');

  const matches: TaskMatch<T>[] = [];
  for (const task of tasks) {
    const phrases = [task.title, ...task.synonyms].map((s) => normalizeTokens(s).join(' '));
    const vocabulary = new Set([...phrases.join(' ').split(' '), ...normalizeTokens(task.summary)]);
    const allFound = queryTokens.every((q) => [...vocabulary].some((w) => w.startsWith(q)));
    if (!allFound) continue;
    const score = phrases.some((p) => p === phrase) ? 3 : phrases.some((p) => p.includes(phrase)) ? 2 : 1;
    matches.push({ task, score });
  }
  return matches.sort((a, b) => b.score - a.score || a.task.title.localeCompare(b.task.title));
}
