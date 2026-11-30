'use client';

import Link from 'next/link';
import { ToolIcon } from './ToolIcon';
import { useSyncExternalStore } from 'react';
import { compareLimit, compareMin, comparisonHref } from '@/lib/atlas/selection';
import { slug } from '@/lib/atlas/schema';

type Selection = [slug: string, name: string, provider?: string][];
const storageKey = 'atlas-compare-selection';
let fallback = '[]';

function snapshot() {
  try { return sessionStorage.getItem(storageKey) ?? fallback; } catch { return fallback; }
}

function subscribe(listener: () => void) {
  window.addEventListener(storageKey, listener);
  window.addEventListener('storage', listener);
  return () => {
    window.removeEventListener(storageKey, listener);
    window.removeEventListener('storage', listener);
  };
}

function parseSelection(raw: string): Selection {
  try {
    const entries: unknown = JSON.parse(raw);
    if (!Array.isArray(entries)) return [];
    const selection = new Map<string, Selection[number]>();
    for (const entry of entries) {
      if (Array.isArray(entry) && slug.safeParse(entry[0]).success &&
          typeof entry[1] === 'string' && entry[1].length > 0 && entry[1].length <= 180) {
        selection.set(entry[0], [entry[0], entry[1], typeof entry[2] === 'string' ? entry[2].slice(0, 180) : undefined]);
        if (selection.size === compareLimit) break;
      }
    }
    return [...selection.values()];
  } catch { return []; }
}

function updateSelection(update: (previous: Selection) => Selection) {
  fallback = JSON.stringify(update(parseSelection(snapshot())));
  try { sessionStorage.setItem(storageKey, fallback); } catch { /* Use the in-memory selection. */ }
  window.dispatchEvent(new Event(storageKey));
}

export function useCompareSelection() {
  const selection = parseSelection(useSyncExternalStore(subscribe, snapshot, () => '[]'));
  const toggle = (id: string, name: string, checked: boolean, provider?: string) => updateSelection(previous =>
    checked && previous.length < compareLimit && !previous.some(([key]) => key === id)
      ? [...previous, [id, name, provider]]
      : checked ? previous : previous.filter(([key]) => key !== id));
  return { selection, toggle, clear: () => updateSelection(() => []) };
}

export function CompareTray({ category }: { category?: string }) {
  const { selection, toggle, clear } = useCompareSelection();
  const count = selection.length;
  return <div className={`atlas-compare-bar${count ? ' is-active' : ''}`}>
    <p aria-live="polite">{count ? `${count} of ${compareLimit} selected` : `Select ${compareMin} to ${compareLimit} tools to compare`}</p>
    {count >= compareMin && <Link className="atlas-button" href={comparisonHref(selection.map(([key]) => key), category)}>Compare ({count})</Link>}
    {count > 0 && <button className="atlas-button secondary" type="button" onClick={clear}>Clear comparison</button>}
    {count > 0 && <ul className="atlas-chips" aria-label="Selected tools">{selection.map(([key, name, provider]) =>
      <li key={key}><button type="button" aria-label={`Remove ${name}`} onClick={() => toggle(key, name, false)}><ToolIcon slug={key} name={name} provider={provider} size={32} /> {name} <span aria-hidden="true">×</span></button></li>
    )}</ul>}
  </div>;
}

export function RemoveComparedTool({ id, name, remaining, category }: {
  id: string; name: string; remaining: string[]; category?: string;
}) {
  return <Link className="atlas-remove-compared" aria-label={`Remove ${name}`}
    onClick={() => updateSelection(previous => previous.filter(([key]) => key !== id))}
    href={comparisonHref(remaining, category)}>Remove</Link>;
}
