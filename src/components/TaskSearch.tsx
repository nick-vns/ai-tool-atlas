'use client';

import Link from 'next/link';
import { useId, useMemo, useState } from 'react';
import { compareHref } from '@/lib/compareState';
import { searchTasks } from '@/lib/search';
import type { Task } from '@/lib/catalog';

export type TaskSummary = Pick<Task, 'id' | 'title' | 'summary' | 'synonyms'> & { approachCount: number };

const SUGGESTIONS = ['monitor prices', 'track price changes'];

export default function TaskSearch({ tasks }: { tasks: TaskSummary[] }) {
  const [query, setQuery] = useState('');
  const inputId = useId();
  const hintId = useId();

  const shown = useMemo(() => searchTasks(tasks, query).map((m) => m.task), [tasks, query]);
  const trimmed = query.trim();

  return (
    <section aria-labelledby="search-heading">
      <h2 id="search-heading">Find a task</h2>
      <form role="search" className="search-form" onSubmit={(e) => e.preventDefault()}>
        <label htmlFor={inputId}>What do you need to do?</label>
        <span id={hintId} className="field-hint">
          For example: monitor prices, track price changes
        </span>
        <div className="search-row">
          <input
            id={inputId}
            type="search"
            name="q"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-describedby={hintId}
            autoComplete="off"
            maxLength={200}
          />
        </div>
      </form>

      <p role="status" aria-live="polite" className="muted small" data-testid="search-status">
        {trimmed
          ? `${shown.length} ${shown.length === 1 ? 'task matches' : 'tasks match'} “${trimmed}”.`
          : `Showing all ${shown.length} ${shown.length === 1 ? 'task' : 'tasks'}.`}
      </p>

      {shown.length > 0 ? (
        <ul className="results" aria-label="Matching tasks">
          {shown.map((task) => (
            <li key={task.id} className="card result-card">
              <h3>{task.title}</h3>
              <p>{task.summary}</p>
              <p className="muted small">{task.approachCount} approaches compared</p>
              <Link href={compareHref(task.id)}>
                Compare approaches<span className="visually-hidden"> for {task.title}</span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <div className="card empty-state" data-testid="empty-state">
          <h3>No reviewed tasks match “{trimmed}”</h3>
          <p>
            The directory covers {tasks.length} {tasks.length === 1 ? 'task' : 'tasks'} so far. Try fewer words, or
            one of these searches:
          </p>
          <ul className="suggestions">
            {SUGGESTIONS.map((s) => (
              <li key={s}>
                <button type="button" className="secondary" onClick={() => setQuery(s)}>
                  {s}
                </button>
              </li>
            ))}
            <li>
              <button type="button" className="link-button" onClick={() => setQuery('')}>
                Show all tasks
              </button>
            </li>
          </ul>
        </div>
      )}
    </section>
  );
}
