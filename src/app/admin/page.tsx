import { readFile } from 'node:fs/promises';
import { EditorialReview } from '@/components/EditorialReview';
import { editorialSnapshot } from '../../../scripts/catalog-editorial.mts';
import { editorialReviewEnabled } from './editorial-actions';
import { AgentResearch } from '@/components/AgentResearch';
import { ToolIcon } from '@/components/ToolIcon';
import Link from 'next/link';
import { adminSession, reviewCutoff } from '@/lib/atlas/admin';
import { config } from '@/lib/atlas/data';
import { createDraft } from '@/lib/atlas/draft';
import { listingSchema, slug } from '@/lib/atlas/schema';
import { signOut } from './actions';
import { ArchiveForm, CatalogEditor, SignIn } from './forms';

export const metadata = { title: 'Catalog administration', robots: { index: false, follow: false } };
export const dynamic = 'force-dynamic';

function isStale(date: string | null, cutoff: string) {
  return !date || date < cutoff;
}

export default async function AdminPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  if (!config()) return <section className="atlas-page"><h1>Catalog administration</h1><p>Set up Supabase to enable admin access. See the project README for the local and hosted setup steps.</p></section>;
  const { client, signedIn } = await adminSession();
  if (!client) return <section className="atlas-page atlas-admin"><h1>Catalog administration</h1>
    {signedIn ? <><p>This account lacks catalog administrator access.</p><form action={signOut}><button className="atlas-button">Sign out</button></form></>
      : <><p>Sign in with your administrator account.</p><SignIn /></>}
  </section>;

  const params = await searchParams;
  const allowEditorial = await editorialReviewEnabled();
  if (params.review === '1' && allowEditorial) {
    const { entries, notes, packageDigest } = await editorialSnapshot();
    const inspection = await readFile('out/catalog-agent/v23-preview/graphite-favicon.png').catch(() => undefined);
    const assetPreview = inspection && inspection.length <= 100_000 && inspection.subarray(0, 8).toString('hex') === '89504e470d0a1a0a'
      ? 'data:image/png;base64,' + inspection.toString('base64') : undefined;
    return <section className="atlas-page atlas-admin">
      <h1>Catalog administration</h1><Link href="/admin/">All listings</Link>
      <EditorialReview entries={entries} notes={notes} packageDigest={packageDigest} assetPreview={assetPreview} />
    </section>;
  }

  const cutoff = reviewCutoff();
  const edit = slug.safeParse(params.edit);
  const rawPage = typeof params.page === 'string' && /^\d{1,4}$/.test(params.page) ? Number(params.page) : 1;
  const page = Math.max(1, rawPage);
  const start = (page - 1) * 25;
  const showStale = params.stale === '1';
  let query = client.from('atlas_listings').select('slug,name,status,verified_at', { count: 'exact' });
  if (showStale) query = query.eq('status', 'published').or(`verified_at.is.null,verified_at.lt.${cutoff}`);
  const [list, record] = await Promise.all([
    query.order('verified_at', { ascending: true, nullsFirst: true }).order('slug').range(start, start + 24),
    edit.success ? client.from('atlas_listings').select('listing').eq('slug', edit.data).maybeSingle() : null,
  ]);
  if (list.error || record?.error) throw new Error('Could not load admin catalog');
  const current = record?.data ? listingSchema.parse(record.data.listing) : null;
  const pageLink = (next: number) => `/admin/?page=${next}${showStale ? '&stale=1' : ''}`;
  return <section className="atlas-page atlas-admin">
    <header className="atlas-page-heading"><h1>Catalog administration</h1><p>Manage listings, evidence, prices, and guides.</p></header>
    <form action={signOut}><button className="atlas-button secondary">Sign out</button></form>
    {params.saved === '1' && <p role="status">Catalog saved.</p>}
    {params.archived === '1' && <p role="status">Listing archived.</p>}
    <nav className="atlas-link-row" aria-label="Catalog editor">
      <Link href="/admin/">All listings</Link><Link href="/admin/?stale=1">Stale listings</Link>
      {allowEditorial && <Link href="/admin/?review=1">Research review</Link>}
      <Link href="/admin/?new=1">Create listing</Link><Link href="/admin/?import=1">Import JSON</Link>
    </nav>
    {edit.success && !current && <p role="status">Listing unavailable.</p>}
    {current && <div className="atlas-panel">
      <h2 className="atlas-tool-heading"><ToolIcon slug={current.slug} name={current.name} provider={current.provider.name} size={32} /><span>Edit {current.name}</span></h2>
      <p>Update the dated evidence alongside claims. Set a guide’s <code>published</code> field to publish it with the listing.</p>
      <CatalogEditor key={JSON.stringify(current)} mode="edit" target={current.slug} initial={JSON.stringify(current, null, 2)} />
      <AgentResearch tool={current} />
      {current.status !== 'archived' && <ArchiveForm slug={current.slug} />}
    </div>}
    {params.new === '1' && <div className="atlas-panel">
      <h2>Create listing</h2>
      <p>Replace template values with reviewed information. Save as a draft while gathering sources.</p>
      <CatalogEditor key="new" mode="create" initial={JSON.stringify(createDraft(), null, 2)} />
    </div>}
    {params.import === '1' && <div className="atlas-panel">
      <h2>Import catalog</h2>
      <p>Upload or paste a schema version 2 catalog with 1–50 tools. The batch is atomic. Listings changed outside a previous batch import must be reviewed individually in the editor. Include every price, source and guide when updating a listing.</p>
      <CatalogEditor key="import" mode="import" initial="" />
    </div>}
    <div className="atlas-panel">
      <h2>{showStale ? 'Stale published listings' : 'Listings'}</h2>
      <p className="atlas-meta">Listing reviews become stale after 90 days.</p>
      {!showStale && list.count === 0 && <div>
        <p>The database catalog is empty. From the repository root, run <code>npm run catalog:batches</code> to generate the full catalog.</p>
        <p>In <Link href="/admin/?import=1">Import JSON</Link>, preview and import each file in the order listed in <code>out/atlas-import/manifest.txt</code>.</p>
      </div>}
      {list.data.length ? <ul>{list.data.map(tool => <li key={tool.slug}>
        <ToolIcon slug={tool.slug} name={tool.name} size={32} /> <Link href={`/admin/?edit=${tool.slug}`}>{tool.name}</Link> · {tool.status} · {tool.verified_at ?? 'Not verified'}
        {tool.status === 'published' && isStale(tool.verified_at, cutoff) && ' · Review due'}
      </li>)}</ul> : (showStale || list.count !== 0) && <p>No listings in this view.</p>}
      <nav className="atlas-pagination" aria-label="Admin listing pages">
        {page > 1 && <Link href={pageLink(page - 1)}>Previous</Link>}
        {start + 25 < (list.count ?? 0) && <Link href={pageLink(page + 1)}>Next</Link>}
      </nav>
    </div>
  </section>;
}
