'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ToolIcon } from './ToolIcon';
import type { ToolSummary } from '@/lib/atlas/discovery';
import Link from 'next/link';
import { accessMethods, capabilities, categories, deployments, pricingTypes, types, type Filters } from '@/lib/atlas/schema';

export function SearchField({ value = '' }: { value?: string }) {
  const [query, setQuery] = useState(value);
  const [expanded, setExpanded] = useState(false);
  const [active, setActive] = useState(-1);
  const [result, setResult] = useState<{ query: string; tools: ToolSummary[]; failed?: boolean }>();
  const input = useRef<HTMLInputElement>(null);
  const router = useRouter();
  const id = useId();
  const term = query.trim();
  const open = expanded && term.length >= 2;
  const current = result?.query === term ? result : undefined;
  const tools = current?.tools ?? [];

  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if (!event.defaultPrevented && (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        input.current?.focus();
      }
    }
    window.addEventListener('keydown', shortcut);
    return () => window.removeEventListener('keydown', shortcut);
  }, []);

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const response = await fetch(`/api/discovery?q=${encodeURIComponent(term)}`, { signal: controller.signal });
        if (!response.ok) throw new Error('Unavailable');
        const matches: ToolSummary[] = await response.json();
        if (!controller.signal.aborted) setResult({ query: term, tools: matches });
      } catch {
        if (!controller.signal.aborted) setResult({ query: term, tools: [], failed: true });
      }
    }, 200);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [open, term]);

  function select(slug: string) {
    setExpanded(false);
    setActive(-1);
    router.push(`/tools/${slug}/`);
  }

  return <div className="atlas-search-wrap">
    <div className="atlas-search">

    <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
      <circle cx="10.8" cy="10.8" r="6.3" /><path d="m16 16 4 4" />
    </svg>
    <label className="visually-hidden" htmlFor="atlas-query">Search tools</label>
    <input id="atlas-query" ref={input} name="q" role="combobox" type="search" maxLength={120} placeholder="Search by tool or task" value={query}
      autoComplete="off" aria-expanded={open} aria-haspopup="listbox" aria-autocomplete="list"
      aria-controls={open ? id : undefined}
      aria-activedescendant={open && tools[active] ? `${id}-${active}` : undefined}
      onFocus={() => setExpanded(true)} onBlur={() => { setExpanded(false); setActive(-1); }}
      onChange={event => { setQuery(event.target.value); setExpanded(true); setActive(-1); }}
      onKeyDown={event => {
        if (event.key === 'Escape' && open) { event.preventDefault(); setExpanded(false); setActive(-1); }
        if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && tools.length) {
          event.preventDefault();
          setExpanded(true);
          setActive(previous => event.key === 'ArrowDown' ? (previous + 1) % tools.length :
            previous <= 0 ? tools.length - 1 : previous - 1);
        }
        const selected = tools[active];
        if (event.key === 'Enter' && open && selected) { event.preventDefault(); select(selected.slug); }
      }} />
    <button className="atlas-button" type="submit">Search</button>
    </div>
    {open && <div className="atlas-search-popover">
      {!tools.length && <p role="status">{!current ? 'Searching…' : current.failed ? 'Suggestions are unavailable. Submit to search the directory.' : 'No suggestions found.'}</p>}
      <ul id={id} role="listbox" aria-label="Search suggestions">
        {tools.map((tool, index) => <li key={tool.slug} id={`${id}-${index}`} role="option" aria-selected={index === active}
          onPointerDown={event => event.preventDefault()} onClick={() => select(tool.slug)}>
          <ToolIcon slug={tool.slug} name={tool.name} provider={tool.provider.name} size={32} />
          <span><strong>{tool.name}</strong> <small>{tool.provider.name}</small><span>{tool.summary}</span></span>
        </li>)}
      </ul>
    </div>}
  </div>;
}

export function FilterFields({ filters }: { filters: Filters }) {
  const [expanded, setExpanded] = useState(false);
  const fields = [
    ['collection', 'Collection', ['popular']], ['category', 'Category', categories], ['type', 'Product type', types],
    ['capability', 'Capability', capabilities], ['pricing', 'Pricing', pricingTypes],
    ['access', 'Access type', accessMethods], ['deployment', 'Deployment', deployments], ['open', 'Open source', ['yes', 'no', 'unknown']],
    ['api', 'API availability', ['yes', 'no', 'unknown']],
  ] as const;
  return <aside className="atlas-filter">
    <button type="button" className="atlas-filter-toggle atlas-button secondary" aria-expanded={expanded}
      aria-controls="atlas-filter-content" onClick={() => setExpanded(value => !value)}>
      {expanded ? 'Hide filters' : 'Show filters'}
    </button>
    <div id="atlas-filter-content" className={expanded ? 'is-expanded' : undefined}>
      <div className="atlas-filter-title"><h2>Filters</h2><Link href="/directory/">Reset</Link></div>
      <div className="atlas-filter-fields">
        {fields.map(([key, label, options]) => <div className="atlas-filter-field" key={key}>
          <label htmlFor={`atlas-filter-${key}`}>{label}</label>
          <select id={`atlas-filter-${key}`} name={key} defaultValue={filters[key] ?? ''}>
            <option value="">Any</option>
            {options.map(option => <option key={option} value={option}>{option.charAt(0).toUpperCase() + option.slice(1)}</option>)}
          </select>
        </div>)}
      </div>
      <button type="submit" className="atlas-button secondary">Apply filters</button>
    </div>
  </aside>;
}
