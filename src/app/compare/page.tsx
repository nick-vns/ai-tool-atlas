import Link from 'next/link';
import { Suspense } from 'react';
import Comparison from '@/components/Comparison';
import { ListingGuides, Pricing, TextList } from '@/components/ListingDetails';
import { catalog } from '@/lib/catalog';
import { getListing } from '@/lib/atlas/data';
import { flag } from '@/lib/atlas/display';
import { slug } from '@/lib/atlas/schema';

export const metadata = { title: 'Compare AI tools', description: 'Compare AI tool pricing, deployment, and limitations side by side.' };

export default async function ComparePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  if (typeof params.task === 'string' || params.workflow === '1') return <Suspense fallback={<p role="status">Loading comparison…</p>}><Comparison catalog={catalog} /></Suspense>;
  const slugs = typeof params.tools === 'string' && params.tools.length <= 245
    ? [...new Set(params.tools.split(',').filter(value => slug.safeParse(value).success))].slice(0, 3) : [];
  const tools = (await Promise.all(slugs.map(getListing))).filter(tool => tool !== null);
  return <section className="atlas-page">
    <header className="atlas-page-heading"><h1>Compare tools</h1>
      <p>See pricing, capabilities and setup side by side.</p><Link href="/directory/">Choose tools in the directory</Link>
    </header>
    {slugs.length !== tools.length && <p role="status">Some selected tools are no longer available.</p>}
    {tools.length ? <div className="atlas-comparison" tabIndex={0} role="region" aria-label="Side-by-side comparison">
      <table><thead><tr><th scope="col">Feature</th>{tools.map(tool => <th scope="col" key={tool.slug}><Link href={`/tools/${tool.slug}/`}>{tool.name}</Link></th>)}</tr></thead>
        <tbody>
          <tr><th scope="row">Product type</th>{tools.map(tool => <td key={tool.slug}>{tool.type}</td>)}</tr>
          <tr><th scope="row">Best for</th>{tools.map(tool => <td key={tool.slug}>{tool.best_for ?? tool.summary}</td>)}</tr>
          <tr><th scope="row">Access</th>{tools.map(tool => <td key={tool.slug}>{tool.access_methods.join(', ') || 'Not verified'}</td>)}</tr>
          <tr><th scope="row">Capabilities</th>{tools.map(tool => <td key={tool.slug}>{tool.capabilities.join(', ')}</td>)}</tr>
          <tr><th scope="row">Pricing</th>{tools.map(tool => <td key={tool.slug}><Pricing listing={tool} compact /></td>)}</tr>
          <tr><th scope="row">Deployment</th>{tools.map(tool => <td key={tool.slug}>{tool.deployment_options.join(', ')}</td>)}</tr>
          <tr><th scope="row">API</th>{tools.map(tool => <td key={tool.slug}>{flag(tool.api_available)}</td>)}</tr>
          <tr><th scope="row">Open source</th>{tools.map(tool => <td key={tool.slug}>{flag(tool.open_source)}</td>)}</tr>
          <tr><th scope="row">Limitations</th>{tools.map(tool => <td key={tool.slug}><TextList items={tool.restrictions} /></td>)}</tr>
          <tr><th scope="row">Setup</th>{tools.map(tool => <td key={tool.slug}><ListingGuides listing={tool} /></td>)}</tr>
          <tr><th scope="row">Last verified</th>{tools.map(tool => <td key={tool.slug}>{tool.verified_at ?? 'Not verified'}</td>)}</tr>
        </tbody>
      </table>
    </div> : <div className="atlas-panel"><h2>No tools selected</h2><p>Choose up to three tools from the directory.</p></div>}
  </section>;
}
