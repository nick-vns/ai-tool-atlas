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
  const pageLink = (next: number, omit?: string, add?: [string, string]) => {
    const params = new URLSearchParams();
    Object.entries(rest).forEach(([key, value]) => { if (value && key !== omit) params.set(key, value); });
    if (add) params.set(...add);
    if (next > 1) params.set('page', String(next));
    return `/directory/?${params}`;
  };
  const quickFilters = [
    ['Popular', 'collection', 'popular'], ['Free', 'pricing', 'free'],
    ['Open source', 'open', 'yes'], ['API access', 'api', 'yes'],
    ['Local deployment', 'deployment', 'Local'], ['Cloud deployment', 'deployment', 'Cloud'],
  ] as const;
  const activeFilters = Object.entries(rest).filter(([key, value]) => key !== 'q' && value);
  return <section className="atlas-page">
    <header className="atlas-page-heading">
      <h1>Tool directory</h1>
      <p>Find tools by capability, compare how they’re priced, and see what you’ll need to deploy them.</p>
    </header>
    <Form action="/directory/" key={JSON.stringify(rest)} className="atlas-directory">
      <div className="atlas-directory-search"><SearchField value={filters.q} /></div>
      <nav className="atlas-quick-filters" aria-label="Quick filters">
        <Link href={filters.q ? `/directory/?q=${encodeURIComponent(filters.q)}` : '/directory/'}
          aria-current={activeFilters.length ? undefined : 'true'}>All tools</Link>
        {quickFilters.map(([label, key, value]) => <Link key={label}
          aria-current={filters[key] === value ? 'true' : undefined}
          href={filters[key] === value ? pageLink(1, key) : pageLink(1, key, [key, value])}>{label}</Link>)}
      </nav>
      <FilterFields filters={filters} />
      <div className="atlas-directory-results">
        <h2 className="atlas-result-count">{total} {total === 1 ? 'tool' : 'tools'}{filters.q ? ` matching “${filters.q}”` : ''}</h2>
        {activeFilters.length > 0 && <nav className="atlas-quick-filters atlas-active-filters" aria-label="Active filters">
          {activeFilters.map(([key, value]) => <Link key={key} href={pageLink(1, key)}
            aria-label={`Remove ${key} filter ${value}`}>{key}: {value} ×</Link>)}
          <Link href={filters.q ? `/directory/?q=${encodeURIComponent(filters.q)}` : '/directory/'}>Reset filters</Link>
        </nav>}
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
