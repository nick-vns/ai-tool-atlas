'use client';

import { useState } from 'react';
import Link from 'next/link';
import { accessMethods, capabilities, categories, deployments, pricingTypes, types, type Filters } from '@/lib/atlas/schema';

export function SearchField({ value = '' }: { value?: string }) {
  return <div className="atlas-search">
    <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
      <circle cx="10.8" cy="10.8" r="6.3" /><path d="m16 16 4 4" />
    </svg>
    <label className="visually-hidden" htmlFor="atlas-query">Search tools</label>
    <input id="atlas-query" name="q" type="search" maxLength={120} placeholder="Search by tool or task" defaultValue={value} />
    <button className="atlas-button" type="submit">Search</button>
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
