'use client';

import Image from 'next/image';
import { useActionState, useState } from 'react';
import { ToolIcon } from './ToolIcon';
import { formatPrice } from '@/lib/atlas/display';
import { submitEditorial, type EditorialState } from '@/app/admin/editorial-actions';
import type { editorialSnapshot } from '../../scripts/catalog-editorial.mts';

type Snapshot = Awaited<ReturnType<typeof editorialSnapshot>>;
type Filter = 'pending' | 'descriptions' | 'pricing' | 'logos' | 'eligible' | 'rejected' | 'stale';

const filters: { key: Filter; label: string }[] = [
  { key: 'pending', label: 'Pending review' }, { key: 'descriptions', label: 'Descriptions' },
  { key: 'pricing', label: 'Pricing' }, { key: 'logos', label: 'Logos' },
  { key: 'eligible', label: 'Eligible changes' }, { key: 'rejected', label: 'Rejected changes' },
  { key: 'stale', label: 'Stale research' },
];
type Choice = 'approve' | 'reject';

function content(value: unknown) {
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return value.join(' · ');
  if (value && typeof value === 'object' && 'pricing_type' in value) {
    const price = value as Snapshot['entries'][number]['current']['prices'][number];
    return [price.name, formatPrice(price), price.notes, price.limits].filter(Boolean).join(' · ');
  }
  return 'None';
}

export function EditorialReview({ entries, notes, packageDigest, assetPreview }: Pick<Snapshot, 'entries' | 'notes' | 'packageDigest'> & {
  assetPreview?: string;
}) {
  const [filter, setFilter] = useState<Filter>('pending');
  const [choices, setChoices] = useState<Record<string, Record<string, Choice>>>({});
  const [state, action, busy] = useActionState(submitEditorial, {} satisfies EditorialState);
  const decisions = Object.entries(choices).map(([slug, fields]) => ({
    slug, approve: Object.keys(fields).filter(id => fields[id] === 'approve'),
    reject: Object.keys(fields).filter(id => fields[id] === 'reject'),
  })).filter(row => row.approve.length || row.reject.length);
  const payload = JSON.stringify(decisions);
  const preview = state.preview?.payload === payload ? state.preview : undefined;
  const visible = entries.filter(entry => filter === 'pending' ||
    (filter === 'eligible' && entry.changes.length) ||
    (filter === 'descriptions' && entry.changes.some(change => change.field === 'description')) ||
    (filter === 'pricing' && entry.changes.some(change => change.rate)) ||
    (filter === 'logos' && entry.assets.length) ||
    (filter === 'rejected' && (entry.protected.length || entry.unresolved.length)));
  return <section className="atlas-content-section">
    <h2>Consolidated research review</h2>
    <p>Review source evidence, choose individual changes, and preview the batch before applying it locally.</p>
    <label>Filter research <select value={filter} onChange={event => setFilter(event.currentTarget.value as Filter)}>
      {filters.map(item => <option key={item.key} value={item.key}>{item.label}</option>)}
    </select></label>
    {filter === 'stale' ? <ul>{notes.map((note, index) => <li key={index}>{note.slug} · {note.origin} · {note.reason}
      {note.links?.slice(0, 4).map((item, index) => <span key={index}>{' · '}<a href={item.url}>{new URL(item.url).hostname}</a></span>)}</li>)}</ul> :
      visible.length ? visible.map(entry => <details className="atlas-panel" key={entry.slug}>
        <summary><span className="atlas-tool-heading"><ToolIcon slug={entry.slug} name={entry.name} provider={entry.provider} size={32} />
          {entry.name} · {entry.changes.length} eligible fields</span></summary>
        <h3>Current description</h3><p>{entry.current.description}</p>
        <h3>Current pricing</h3><ul>{entry.current.prices.map(price => <li key={price.key}>{content(price)}</li>)}</ul>
        {entry.changes.map(change => <fieldset key={change.id} className="atlas-panel">
          <legend>{change.label}</legend>
          <p><strong>Proposed</strong> {content(change.after)}</p>
          {change.excerpt && <blockquote>{change.excerpt}</blockquote>}
          <ul>{change.evidence.map(item => <li key={item.url + item.checkedOn}>
            <a href={item.url}>{new URL(item.url).hostname}</a> · checked {item.checkedOn}</li>)}</ul>
          <label>Decision for {entry.name} {change.label} <select value={choices[entry.slug]?.[change.id] ?? ''}
            onChange={event => {
              const choice = event.currentTarget.value as Choice | '';
              setChoices(previous => {
                const next = { ...previous[entry.slug] };
                if (choice) next[change.id] = choice;
                else delete next[change.id];
                return { ...previous, [entry.slug]: next };
              });
            }}>
            <option value="">Leave pending</option><option value="approve">Approve</option><option value="reject">Reject</option>
          </select></label>
        </fieldset>)}
        {entry.excerpts.length > 0 && <details><summary>Supporting excerpts</summary>
          {entry.excerpts.map((item, index) => <blockquote key={index}>{item.text} <a href={item.url}>Source</a></blockquote>)}</details>}
        {entry.links.length > 0 && <details><summary>Official sources and research dates</summary><ul>
          {entry.links.map((item, index) => <li key={index}><a href={item.url}>{item.url}</a> · {item.checkedOn}</li>)}</ul></details>}
        {entry.observations.length > 0 && <details><summary>Other research observations</summary>
          <ul>{entry.observations.map((item, index) => <li key={index}><strong>{item.field}</strong> {item.text}</li>)}</ul>
        </details>}
        {entry.protected.length > 0 && <p><strong>Protected or rejected</strong> {entry.protected.join(' · ')}</p>}
        {entry.unresolved.length > 0 && <p><strong>Unresolved</strong> {entry.unresolved.join(' · ')}</p>}
        {entry.assets.length > 0 && <details open={filter === 'logos'}><summary>Asset candidates ({entry.assets.length})</summary>
          {entry.slug === 'graphite' && assetPreview && <Image unoptimized alt="Inspected Graphite favicon" src={assetPreview} width={64} height={64} />}
          <ul>{entry.assets.map((asset, index) => <li key={index}>
            {asset.kind} · <a href={asset.url}>Candidate</a>
            {asset.source && <> · <a href={asset.source}>Source page</a></>}
            {' · '}{['favicon', 'product-logo'].includes(asset.kind) ? 'Directory icon pending permission evidence' : 'Excluded from logo installation'}
          </li>)}</ul></details>}
      </details>) : <p>No entries match this filter.</p>}
    <form action={action} className="atlas-panel">
      <input type="hidden" name="digest" value={packageDigest} />
      <input type="hidden" name="decisions" value={payload} />
      <button type="submit" className="atlas-button" disabled={busy || !decisions.length}>Preview selected changes</button>
    </form>
    {preview && <form action={action} className="atlas-panel">
      <h3>Review batch preview</h3>
      {preview.changes.map((change, index) => <div key={index}><h4>{change.name} · {change.label}</h4>
        <p><strong>Before</strong> {content(change.before)}</p><p><strong>After</strong> {content(change.after)}</p></div>)}
      <p>{preview.decisions.reduce((count, row) => count + row.reject.length, 0)} selected field rejections.</p>
      <input type="hidden" name="mode" value="apply" />
      <input type="hidden" name="digest" value={preview.digest} />
      <input type="hidden" name="decisions" value={preview.payload} />
      <input type="hidden" name="token" value={preview.token} />
      <label className="atlas-editorial-confirm"><input type="checkbox" name="confirmed" value="yes" required /> I independently reviewed each selected field and its evidence.</label>
      <button type="submit" className="atlas-button" disabled={busy}>Apply reviewed selection locally</button>
    </form>}
    {state.error && <p role="alert">{state.error}</p>}
    {state.message && <p role="status">{state.message}</p>}
  </section>;
}
