'use client';

import Link from 'next/link';
import { useState } from 'react';
import { directoryLayout, SaveTool } from './DiscoveryCollections';
import { ToolPreview } from './ToolPreview';
import { ToolIcon } from './ToolIcon';
import { useCompareSelection } from './CompareSelection';
import { formatPrice } from '@/lib/atlas/display';
import { compareLimit } from '@/lib/atlas/selection';
import type { Listing } from '@/lib/atlas/schema';

type DirectoryTool = Pick<Listing, 'slug' | 'name' | 'summary' | 'best_for' | 'provider' | 'prices'>;

export function DirectoryResults({ tools }: { tools: DirectoryTool[] }) {
  const { selection, toggle } = useCompareSelection();
  const layout = directoryLayout.use();
  const [preview, setPreview] = useState<DirectoryTool | null>(null);
  return <>
  <div className="atlas-view-controls" role="group" aria-label="Directory layout">
    <button type="button" className="atlas-button secondary" aria-pressed={layout !== 'grid'} onClick={() => directoryLayout.write('list')}>List</button>
    <button type="button" className="atlas-button secondary" aria-pressed={layout === 'grid'} onClick={() => directoryLayout.write('grid')}>Grid</button>
  </div>
  <ul className={`atlas-results${layout === 'grid' ? ' atlas-results-grid' : ''}`}>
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
        <div className="atlas-result-actions">
        <button type="button" className="atlas-button secondary" aria-label={`Preview ${tool.name}`} onClick={() => setPreview(tool)}>Preview</button>
        <SaveTool slug={tool.slug} name={tool.name} />
        <label className="atlas-check">
          <input type="checkbox" aria-label={`Compare ${tool.name}`}
            checked={selected} disabled={selection.length >= compareLimit && !selected}
            onChange={event => toggle(tool.slug, tool.name, event.currentTarget.checked, tool.provider.name)} />
          Compare
        </label>
        </div>
      </li>;
    })}
  </ul>
  {preview && <ToolPreview key={preview.slug} slug={preview.slug} name={preview.name} onClose={() => setPreview(null)} />}
  </>;
}
