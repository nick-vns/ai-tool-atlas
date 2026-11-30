'use client';

import Link from 'next/link';
import { useCompareSelection } from './CompareSelection';
import { formatPrice } from '@/lib/atlas/display';
import type { Listing } from '@/lib/atlas/schema';

type DirectoryTool = Pick<Listing, 'slug' | 'name' | 'summary' | 'best_for' | 'provider' | 'type' | 'prices' | 'capabilities'>;

export function DirectoryResults({ tools }: { tools: DirectoryTool[] }) {
  const [selected, setSelected] = useCompareSelection();
  const slugs = Object.keys(selected);
  return <>
    <div className="atlas-compare-bar">
      <div aria-live="polite">{slugs.length ? `${slugs.length} of 3 selected` : 'Select up to 3 tools to compare'}</div>
      {slugs.length > 0 && <button type="button" className="atlas-text-button" onClick={() => setSelected({})}>Clear selection</button>}
      {slugs.length > 1 && <Link className="atlas-button" href={`/compare/?tools=${slugs.join(',')}`}>Compare</Link>}
    </div>
    {slugs.length > 0 && <p className="atlas-selected">{Object.values(selected).join(' · ')}</p>}
    <div className="atlas-table">
      <table>
        <thead><tr><th scope="col">Tool</th><th scope="col">Product type</th><th scope="col">Pricing</th><th scope="col">Compare</th></tr></thead>
        <tbody>{tools.map(tool => <tr key={tool.slug}>
          <td><Link className="atlas-tool-name" href={`/tools/${tool.slug}/`}>{tool.name}</Link>
            <div className="atlas-provider">{tool.provider.name}</div><p>{tool.summary}</p>
            {tool.best_for && <p><strong>Best for</strong> {tool.best_for}</p>}
            <div className="atlas-tags">{tool.capabilities.map(capability => <span key={capability}>{capability}</span>)}</div>
          </td>
          <td><span className="atlas-mobile-label">Product type</span>{tool.type}</td>
          <td><span className="atlas-mobile-label">Pricing</span>{[...new Set(tool.prices.slice(0, 3).map(formatPrice))].map(figure => <div key={figure}>{figure}</div>)}</td>
          <td><label className="atlas-check"><input type="checkbox" aria-label={`Compare ${tool.name}`}
            checked={!!selected[tool.slug]} disabled={slugs.length >= 3 && !selected[tool.slug]}
            onChange={event => {
              const checked = event.currentTarget.checked;
              setSelected(previous => {
                const next = { ...previous };
                if (checked && Object.keys(next).length < 3) next[tool.slug] = tool.name;
                if (!checked) delete next[tool.slug];
                return next;
              });
            }} /><span className="atlas-mobile-label">Compare</span></label></td>
        </tr>)}</tbody>
      </table>
    </div>
  </>;
}
