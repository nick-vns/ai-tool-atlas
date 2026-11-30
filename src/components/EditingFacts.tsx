import type { Listing } from '@/lib/atlas/schema';

type Facts = NonNullable<Listing['video_editing']>;

export const editingCriteria = [
  ['captions', 'Automatic captions'],
  ['transcript_editing', 'Transcript editing'],
  ['clip_extraction', 'Automatic clip extraction'],
  ['watermark_free', 'Watermark-free on free access'],
  ['export_limits', 'Export limits'],
] as const satisfies readonly (readonly [keyof Facts, string])[];

export function EditingFact({ fact, showStatus = true }: { fact?: Facts[keyof Facts]; showStatus?: boolean }) {
  if (!fact) return <span className="atlas-meta">Unconfirmed</span>;
  return <>
    {(showStatus || fact.status === 'unconfirmed') && <strong className="atlas-fact-status">
      {fact.status === 'yes' ? 'Yes' : fact.status === 'no' ? 'No' : 'Unconfirmed'}
    </strong>}
    <span>{fact.detail}</span>
    {fact.source_url && <a className="atlas-fact-source" href={fact.source_url}>Official evidence</a>}
  </>;
}
