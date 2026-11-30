import { createClient } from '@supabase/supabase-js';
import { cache } from 'react';
import seed from '@/data/atlas.json';
import { discoveryQuery, matchesCatalogFilters } from './search';
import { catalogSchema, listingSchema, pageSize, type Filters } from './schema';

export function config() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url && !key) return null;
  if (!url || !key) throw new Error('Both Supabase URL and publishable key are required');
  return { url, key };
}

export function publicClient() {
  const settings = config();
  return settings && createClient(settings.url, settings.key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: (input, init) => fetch(input, { ...init, cache: 'no-store', signal: AbortSignal.timeout(8000) }) },
  });
}

const bundled = catalogSchema.parse(seed).tools.filter(tool => tool.status === 'published');
export async function searchCatalog(request: Filters) {
  const { filters, slugs } = discoveryQuery(request);
  const client = publicClient();
  if (slugs) {
    let entries = bundled;
    if (client) {
      const { data, error } = await client.from('atlas_listings').select('listing')
        .in('slug', [...slugs]).eq('status', 'published');
      if (error) throw new Error('Catalog search unavailable', { cause: error });
      entries = listingSchema.array().parse(data.map(row => row.listing));
    }
    const index = new Map(entries.map(tool => [tool.slug, tool]));
    const found = slugs.flatMap(slug => {
      const tool = index.get(slug);
      return tool && matchesCatalogFilters(tool, filters) ? [tool] : [];
    });
    const offset = (filters.page - 1) * pageSize;
    return { total: found.length, tools: found.slice(offset, offset + pageSize) };
  }
  if (client) {
    const { data, error } = await client.rpc('search_atlas', { filters });
    if (error) throw new Error('Catalog search unavailable', { cause: error });
    return { total: Number(data.total), tools: listingSchema.array().parse(data.tools) };
  }

  const stopWords = new Set(['a', 'an', 'and', 'can', 'for', 'i', 'in', 'me', 'my', 'the', 'to', 'with']);
  const tokenize = (value: string) => value.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  const tokens = [...new Set(tokenize(filters.q).filter(token => !stopWords.has(token)))];
  const ranked = bundled.filter(tool => matchesCatalogFilters(tool, filters)).map(tool => {
    const words = new Set(tokenize([tool.name, tool.provider.name, tool.summary, tool.description, tool.best_for, tool.type,
      ...tool.capabilities, ...tool.categories, ...tool.integrations, ...tool.access_methods].join(' ')));
    const rank = tokens.filter(token => words.has(token) || words.has(`${token}s`) ||
      (token.endsWith('s') && words.has(token.slice(0, -1)))).length;
    return { tool, rank, exact: tool.name.toLowerCase() === filters.q.toLowerCase() };
  });
  const strict = ranked.filter(({ rank }) => rank === tokens.length);
  const matches = (strict.length ? strict : ranked.filter(({ rank }) => rank > 0))
    .sort((a, b) => Number(b.exact) - Number(a.exact) || b.rank - a.rank || a.tool.name.localeCompare(b.tool.name) || a.tool.slug.localeCompare(b.tool.slug))
    .map(({ tool }) => tool);
  const offset = (filters.page - 1) * pageSize;
  return { total: matches.length, tools: matches.slice(offset, offset + pageSize) };
}

export const getListing = cache(async (slug: string) => {
  const client = publicClient();
  if (!client) return bundled.find(tool => tool.slug === slug) ?? null;
  const { data, error } = await client.from('atlas_listings').select('listing')
    .eq('slug', slug).eq('status', 'published').maybeSingle();
  if (error) throw new Error('Listing unavailable', { cause: error });
  return data ? listingSchema.parse(data.listing) : null;
});

export async function guideIndex() {
  const client = publicClient();
  if (!client) return bundled.flatMap(tool => tool.guides.filter(guide => guide.published)
    .map(guide => ({ slug: guide.slug, title: guide.title, toolSlug: tool.slug, toolName: tool.name })));
  const { data, error } = await client.from('guides').select('slug,title,tools!inner(slug,name)')
    .eq('published', true).eq('tools.status', 'published').order('title').limit(100);
  if (error) throw new Error('Guides unavailable', { cause: error });
  return (data as unknown as { slug: string; title: string; tools: { slug: string; name: string } }[])
    .map(guide => ({ slug: guide.slug, title: guide.title, toolSlug: guide.tools.slug, toolName: guide.tools.name }));
}
