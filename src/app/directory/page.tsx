import type { Metadata } from 'next';
import Link from 'next/link';
import Form from 'next/form';
import { FilterFields, SearchField } from '@/components/AtlasSearch';
import { CompareTray } from '@/components/CompareSelection';
import { DirectoryResults } from '@/components/DirectoryResults';
import { searchCatalog } from '@/lib/atlas/data';
import { filtersSchema, pageSize } from '@/lib/atlas/schema';

export const metadata: Metadata = { title: 'Tool directory', description: 'Search and compare AI tools by capability, pricing, and deployment.' };
export const dynamic = 'force-dynamic';

export default async function DirectoryPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const filters = filtersSchema.parse(await searchParams);
  const { tools, total } = await searchCatalog(filters);
  const pageCount = Math.ceil(total / pageSize);
  const { page, ...rest } = filters;
  const pageLink = (next: number) => {
    const params = new URLSearchParams();
    Object.entries(rest).forEach(([key, value]) => { if (value) params.set(key, value); });
    if (next > 1) params.set('page', String(next));
    return `/directory/?${params}`;
  };
  return <section className="atlas-page">
    <header className="atlas-page-heading">
      <h1>Tool directory</h1>
      <p>Find tools by capability, compare how they’re priced, and see what you’ll need to deploy them.</p>
    </header>
    <Form action="/directory/" key={JSON.stringify(rest)} className="atlas-directory">
      <div className="atlas-directory-search"><SearchField value={filters.q} /></div>
      <FilterFields filters={filters} />
      <div className="atlas-directory-results">
        <h2 className="atlas-result-count">{total} {total === 1 ? 'tool' : 'tools'}{filters.q ? ` matching “${filters.q}”` : ''}</h2>
        {tools.length ? <DirectoryResults tools={tools.map(({ slug, name, provider, summary, best_for, prices }) =>
          ({ slug, name, provider, summary, best_for, prices }))} /> : <div className="atlas-panel">
          <h3>{total ? 'No results on this page' : 'No tools match these filters'}</h3>
          <p>{total ? 'Return to the first page to see matches.' : 'Try a shorter query or remove a filter.'}</p>
          <Link href={total ? pageLink(1) : '/directory/'}>{total ? 'First page' : 'Clear search and filters'}</Link>
        </div>}
        {pageCount > 1 && <nav className="atlas-pagination" aria-label="Result pages">
          {page > 1 && <Link href={pageLink(page - 1)}>Previous</Link>}
          <span>Page {page} of {pageCount}</span>
          {page < pageCount && <Link href={pageLink(page + 1)}>Next</Link>}
        </nav>}
        <CompareTray category={filters.category} />
      </div>
    </Form>
  </section>;
}
