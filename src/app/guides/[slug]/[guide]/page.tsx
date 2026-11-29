import Link from 'next/link';
import { notFound } from 'next/navigation';
import { TextList } from '@/components/ListingDetails';
import { getListing } from '@/lib/atlas/data';
import { slug as slugSchema } from '@/lib/atlas/schema';

type Props = { params: Promise<{ slug: string; guide: string }> };
async function getGuide(params: Props['params']) {
  const { slug, guide } = await params;
  if (!slugSchema.safeParse(slug).success || !slugSchema.safeParse(guide).success) return null;
  const tool = await getListing(slug);
  const match = tool?.guides.find(item => item.slug === guide && item.published);
  return tool && match ? { tool, guide: match } : null;
}

export async function generateMetadata({ params }: Props) {
  const result = await getGuide(params);
  return result ? { title: result.guide.title, description: result.guide.content } : { title: 'Guide unavailable' };
}

export default async function GuidePage({ params }: Props) {
  const result = await getGuide(params);
  if (!result) notFound();
  const { tool, guide } = result;
  return <article className="atlas-page atlas-reading">
    <Link href={`/tools/${tool.slug}/`}>← {tool.name}</Link>
    <header className="atlas-page-heading detail"><h1>{guide.title}</h1><p>{guide.content}</p></header>
    <section className="atlas-content-section"><h2>Prerequisites</h2><TextList items={guide.prerequisites} empty="None listed" /></section>
    <section className="atlas-content-section"><h2>Steps</h2><ol className="atlas-steps">{guide.steps.map((step, index) => <li key={index}>{step}</li>)}</ol></section>
    <section className="atlas-content-section"><h2>Official sources</h2><ul>{guide.source_urls.map(url => <li key={url}><a href={url}>{url}</a></li>)}</ul></section>
  </article>;
}
