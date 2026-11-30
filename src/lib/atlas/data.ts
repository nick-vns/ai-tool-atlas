import { createClient } from '@supabase/supabase-js';
import { cache } from 'react';
import seed from '@/data/atlas.json';
import { popularLimit, popularSlugs } from './popular';
import { discoveryQuery, matchesCatalogFilters } from './search';
import { catalogSchema, listingSchema, pageSize, type Filters, type Listing } from './schema';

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
export async function publishedBySlugs(slugs: readonly string[]) {
  let entries = bundled;
  const client = publicClient();
  if (client) {
    const { data, error } = await client.from('atlas_listings').select('listing')
      .in('slug', [...slugs]).eq('status', 'published');
    if (error) throw new Error('Catalog search unavailable', { cause: error });
    entries = listingSchema.array().parse(data.map(row => row.listing));
  }
  const index = new Map(entries.filter(tool => tool.status === 'published').map(tool => [tool.slug, tool]));
  return slugs.flatMap(slug => {
    const tool = index.get(slug);
    return tool ? [tool] : [];
  });
}

export async function getPopularListings() {
  return (await publishedBySlugs(popularSlugs)).slice(0, popularLimit);
}

function listingPage(tools: Listing[], page: number) {
  const offset = (page - 1) * pageSize;
  return { total: tools.length, tools: tools.slice(offset, offset + pageSize) };
}

export async function searchCatalog(request: Filters) {
  const { filters, slugs } = discoveryQuery(request);
  if (filters.collection === 'popular') {
    const popular = (await getPopularListings()).filter(tool => matchesCatalogFilters(tool, filters));
    if (slugs) {
      const index = new Map(popular.map(tool => [tool.slug, tool]));
      return listingPage(slugs.flatMap(slug => {
        const tool = index.get(slug);
        return tool ? [tool] : [];
      }), filters.page);
    }
    return listingPage(filters.q ? rankListings(popular, filters.q) : popular, filters.page);
  }
  if (slugs) {
    const found = (await publishedBySlugs(slugs)).filter(tool => matchesCatalogFilters(tool, filters));
    return listingPage(found, filters.page);
  }
  const client = publicClient();
  if (client) {
    const { data, error } = await client.rpc('search_atlas', { filters });
    if (error) throw new Error('Catalog search unavailable', { cause: error });
    return { total: Number(data.total), tools: listingSchema.array().parse(data.tools) };
  }

  return listingPage(rankListings(bundled.filter(tool => matchesCatalogFilters(tool, filters)), filters.q), filters.page);
}

export async function suggestListings(query: string) {
  const normalized = query.toLowerCase();
  const client = publicClient();
  const prefixMatches = async () => {
    if (!client) return bundled.filter(tool => tool.name.toLowerCase().startsWith(normalized));
    // The only wildcard in this predicate is the suffix supplied by Atlas.
    if (!/^[\p{L}\p{N} .'-]+$/u.test(query)) return [];
    const { data, error } = await client.from('atlas_listings').select('listing')
      .eq('status', 'published').ilike('name', `${query}%`).order('name').limit(6);
    if (error) throw new Error('Catalog suggestions unavailable', { cause: error });
    return listingSchema.array().parse(data.map(row => row.listing));
  };
  const [{ tools }, prefixes] = await Promise.all([searchCatalog({ q: query, page: 1 }), prefixMatches()]);
  const distinct = new Map([...prefixes, ...tools].map(tool => [tool.slug, tool]));
  const exact = (tool: Listing) => Number(tool.name.toLowerCase() === normalized);
  return [...distinct.values()].filter(tool => tool.status === 'published')
    .sort((a, b) => exact(b) - exact(a)).slice(0, 6);
}

function rankListings(entries: Listing[], query: string) {
  const stopWords = new Set(['a', 'an', 'and', 'can', 'for', 'i', 'in', 'me', 'my', 'the', 'to', 'with']);
  const tokenize = (value: string) => value.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  const tokens = [...new Set(tokenize(query).filter(token => !stopWords.has(token)))];
  const ranked = entries.map(tool => {
    const words = new Set(tokenize([tool.name, tool.provider.name, tool.summary, tool.description, tool.best_for, tool.type,
      ...tool.capabilities, ...tool.categories, ...tool.integrations, ...tool.access_methods].join(' ')));
    const rank = tokens.filter(token => words.has(token) || words.has(`${token}s`) ||
      (token.endsWith('s') && words.has(token.slice(0, -1)))).length;
    return { tool, rank, exact: tool.name.toLowerCase() === query.toLowerCase() };
  });
  const strict = ranked.filter(({ rank }) => rank === tokens.length);
  return (strict.length ? strict : ranked.filter(({ rank }) => rank > 0))
    .sort((a, b) => Number(b.exact) - Number(a.exact) || b.rank - a.rank || a.tool.name.localeCompare(b.tool.name) || a.tool.slug.localeCompare(b.tool.slug))
    .map(({ tool }) => tool);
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

export async function getRelatedListings(tool: Listing) {
  const category = tool.categories[0];
  const { tools } = await searchCatalog({ q: '', page: 1, category });
  return tools.filter(candidate => candidate.slug !== tool.slug && candidate.status === 'published')
    .map(candidate => ({
      candidate,
      score: 4 * candidate.capabilities.filter(value => tool.capabilities.includes(value)).length +
        3 * Number(candidate.type === tool.type) +
        candidate.access_methods.filter(value => tool.access_methods.includes(value)).length +
        candidate.deployment_options.filter(value => tool.deployment_options.includes(value)).length,
    }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 5)
    .map(({ candidate }) => candidate);
}
