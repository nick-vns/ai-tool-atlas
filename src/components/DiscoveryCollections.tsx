'use client';

import Link from 'next/link';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { ToolIcon } from './ToolIcon';
import type { ToolSummary } from '@/lib/atlas/discovery';
import { slug } from '@/lib/atlas/schema';

function localValue(key: string, empty: string) {
  let fallback = empty;
  const read = () => {
    try { return localStorage.getItem(key) ?? fallback; } catch { return fallback; }
  };
  const listen = (notify: () => void) => {
    window.addEventListener(key, notify);
    window.addEventListener('storage', notify);
    return () => {
      window.removeEventListener(key, notify);
      window.removeEventListener('storage', notify);
    };
  };
  return {
    use: () => useSyncExternalStore(listen, read, () => empty),
    read,
    write(value: string) {
      fallback = value;
      try { localStorage.setItem(key, value); } catch { /* Keep the in-memory value. */ }
      window.dispatchEvent(new Event(key));
    },
  };
}

const saved = localValue('atlas-saved-tools', '[]');
const history = localValue('atlas-recent-tools', '[]');
export const directoryLayout = localValue('atlas-directory-layout', 'list');

function readSlugs(raw: string, limit: number): string[] {
  try {
    const value: unknown = JSON.parse(raw);
    return Array.isArray(value) ? [...new Set(value.filter((item): item is string => slug.safeParse(item).success))].slice(0, limit) : [];
  } catch { return []; }
}

function toggleSaved(id: string) {
  const current = readSlugs(saved.read(), 30);
  saved.write(JSON.stringify(current.includes(id) ? current.filter(item => item !== id) : [id, ...current].slice(0, 30)));
}

export function SaveTool({ slug: id, name }: { slug: string; name: string }) {
  const marked = readSlugs(saved.use(), 30).includes(id);
  return <button type="button" className="atlas-button secondary atlas-save-tool" aria-pressed={marked}
    aria-label={`Save ${name}`} onClick={() => toggleSaved(id)}>{marked ? 'Saved ✓' : 'Save'}</button>;
}

export function RecordToolView({ slug: id }: { slug: string }) {
  useEffect(() => {
    const current = readSlugs(history.read(), 6);
    if (current[0] !== id) history.write(JSON.stringify([id, ...current.filter(item => item !== id)].slice(0, 6)));
  }, [id]);
  return null;
}

export function DiscoveryCollections({ showEmpty = false, showRecent = true }: { showEmpty?: boolean; showRecent?: boolean }) {
  const savedRaw = saved.use();
  const recentRaw = history.use();
  const bookmarks = readSlugs(savedRaw, 30);
  const recent = showRecent ? readSlugs(recentRaw, 6) : [];
  const keys = [...new Set([...bookmarks, ...recent])].slice(0, 36).join(',');
  const [resolved, setResolved] = useState<{ keys: string; entries: ToolSummary[]; failed?: boolean }>();
  useEffect(() => {
    if (!keys) return;
    const controller = new AbortController();
    fetch(`/api/discovery?saved=${encodeURIComponent(keys)}`, { signal: controller.signal })
      .then(response => {
        if (!response.ok) throw new Error('Unavailable');
        return response.json();
      })
      .then((entries: ToolSummary[]) => { if (!controller.signal.aborted) setResolved({ keys, entries }); })
      .catch(() => { if (!controller.signal.aborted) setResolved({ keys, entries: [], failed: true }); });
    return () => controller.abort();
  }, [keys]);
  const current = resolved?.keys === keys ? resolved : undefined;
  const index = new Map(current?.entries.map(entry => [entry.slug, entry]));

  function collection(title: string, ids: string[], isHistory: boolean) {
    return <section className="atlas-home-section" aria-label={title}>
      <div className="atlas-section-heading"><h2>{title}</h2>
        {isHistory && <button type="button" className="atlas-button secondary" onClick={() => history.write('[]')}>Clear history</button>}
      </div>
      {!ids.length ? <p>Save tools from the directory to revisit them here.</p>
        : !current ? <p role="status">Loading tools…</p>
        : current.failed ? <p role="status">Catalog unavailable. Reload to try again.</p>
        : <ul className="atlas-discovery-collection">
          {ids.map(id => {
            const tool = index.get(id);
            return <li key={id}>
              {tool ? <Link href={`/tools/${id}/`}>
                <ToolIcon slug={id} name={tool.name} provider={tool.provider.name} size={32} /> {tool.name}
              </Link> : <span>{keys.split(',').includes(id) ? 'Tool unavailable' : 'Tool not loaded'}</span>}
              {!isHistory && <button type="button" className="atlas-button secondary"
                aria-label={`Remove ${tool?.name ?? id} from saved tools`} onClick={() => toggleSaved(id)}>Remove</button>}
            </li>;
          })}
        </ul>}
    </section>;
  }

  return <>
    {(showEmpty || bookmarks.length > 0) && collection('Saved tools', bookmarks, false)}
    {recent.length > 0 && collection('Recently viewed', recent, true)}
  </>;
}
