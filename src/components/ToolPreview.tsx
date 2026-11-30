'use client';

import Link from 'next/link';
import { useEffect, useId, useRef, useState } from 'react';
import type { PreviewDetails } from '@/lib/atlas/discovery';
import { compareLimit } from '@/lib/atlas/selection';
import { useCompareSelection } from './CompareSelection';
import { SaveTool } from './DiscoveryCollections';
import { Pricing } from './ListingDetails';
import { ToolIcon } from './ToolIcon';
import { ProductMedia } from './ProductMedia';

export function ToolPreview({ slug, name, onClose }: { slug: string; name: string; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useId();
  const [state, setState] = useState<{ tool?: PreviewDetails; failed?: boolean }>();
  const { selection, toggle } = useCompareSelection();
  const selected = selection.some(([id]) => id === slug);
  useEffect(() => {
    const node = dialog.current;
    const trigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    node?.showModal();
    return () => { node?.close(); trigger?.focus(); };
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/discovery?slug=${encodeURIComponent(slug)}`, { signal: controller.signal })
      .then(response => {
        if (!response.ok) throw new Error('Unavailable');
        return response.json();
      })
      .then((tool: PreviewDetails) => { if (!controller.signal.aborted) setState({ tool }); })
      .catch(() => { if (!controller.signal.aborted) setState({ failed: true }); });
    return () => controller.abort();
  }, [slug]);
  const tool = state?.tool;

  return <dialog ref={dialog} className="atlas-preview" aria-labelledby={heading}
    onCancel={event => { event.preventDefault(); onClose(); }}>
    <header className="atlas-section-heading">
      <div className="atlas-tool-heading">{tool && <ToolIcon slug={slug} name={name} provider={tool.provider.name} />}
        <div><h2 id={heading}>{name}</h2>{tool && <p className="atlas-meta">{tool.provider.name}</p>}</div>
      </div>
      <button type="button" className="atlas-button secondary" onClick={onClose}>Close</button>
    </header>
    {!state && <p role="status">Loading preview…</p>}
    {state?.failed && <p role="status">Preview unavailable. <Link href={`/tools/${slug}/`}>Open full listing</Link></p>}
    {tool && <>
      <p>{tool.summary}</p>
      <ul className="atlas-tags">{tool.capabilities.map(capability => <li key={capability}>{capability}</li>)}</ul>
      <ProductMedia slug={slug} />
      <h3>Pricing</h3><Pricing listing={tool} />
      <div className="atlas-link-row">
        <a className="atlas-button" href={tool.official_url}>Official site ↗</a>
        <Link href={`/tools/${slug}/`}>Full product page</Link>
        <button type="button" className="atlas-button secondary" aria-pressed={selected}
          disabled={!selected && selection.length >= compareLimit}
          onClick={() => toggle(slug, name, !selected, tool.provider.name)}>{selected ? 'Selected for comparison' : 'Compare'}</button>
        <SaveTool slug={slug} name={name} />
      </div>
    </>}
  </dialog>;
}
