'use client';

import Link from 'next/link';
import { ToolIcon } from './ToolIcon';
import { useCompareSelection } from './CompareSelection';
import { formatPrice } from '@/lib/atlas/display';
import { compareLimit } from '@/lib/atlas/selection';
import type { Listing } from '@/lib/atlas/schema';

type DirectoryTool = Pick<Listing, 'slug' | 'name' | 'summary' | 'best_for' | 'provider' | 'prices'>;

export function DirectoryResults({ tools }: { tools: DirectoryTool[] }) {
  const { selection, toggle } = useCompareSelection();
  return <ul className="atlas-results">
    {tools.map(tool => {
      const selected = selection.some(([key]) => key === tool.slug);
      return <li key={tool.slug} className={selected ? 'is-selected' : undefined}>
        <div>
          <div className="atlas-tool-heading">
            <ToolIcon slug={tool.slug} name={tool.name} provider={tool.provider.name} />
            <div>
              <h3><Link className="atlas-tool-name" href={`/tools/${tool.slug}/`}>{tool.name}</Link></h3>
              <div className="atlas-provider">{tool.provider.name}</div>
            </div>
          </div>
          <p>{tool.best_for ?? tool.summary}</p>
        </div>
        <div className="atlas-result-prices">
          <span className="atlas-meta">Pricing</span>
          {[...new Set(tool.prices.slice(0, 3).map(formatPrice))].map(figure => <div key={figure}>{figure}</div>)}
        </div>
        <label className="atlas-check">
          <input type="checkbox" aria-label={`Compare ${tool.name}`}
            checked={selected} disabled={selection.length >= compareLimit && !selected}
            onChange={event => toggle(tool.slug, tool.name, event.currentTarget.checked)} />
          Compare
        </label>
      </li>;
    })}
  </ul>;
}
