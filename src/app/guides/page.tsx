import Link from 'next/link';
import { guideIndex } from '@/lib/atlas/data';

export const metadata = { title: 'Setup guides', description: 'Practical setup guides with official references.' };
export const dynamic = 'force-dynamic';

export default async function GuidesPage() {
  const guides = await guideIndex();
  return <section className="atlas-page">
    <header className="atlas-page-heading"><h1>Setup guides</h1><p>Follow step-by-step instructions and check the official sources for each workflow.</p></header>
    {guides.length ? <div className="atlas-category-grid">{guides.map(guide => <article className="atlas-panel" key={`${guide.toolSlug}/${guide.slug}`}>
      <p className="atlas-eyebrow">{guide.toolName}</p>
      <h2><Link href={`/guides/${guide.toolSlug}/${guide.slug}/`}>{guide.title}</Link></h2>
    </article>)}</div> : <p>No guides have been published yet.</p>}
  </section>;
}
