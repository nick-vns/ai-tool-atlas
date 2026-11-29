import { createClient } from '@supabase/supabase-js';
import { cache } from 'react';
import seed from '@/data/atlas.json';
import { atlasSchema, listingSchema, pageSize, type Filters } from './schema';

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

const bundled = atlasSchema.parse(seed).tools.filter(tool => tool.status === 'published');
const boolValue = (value: boolean | null) => value === null ? 'unknown' : value ? 'yes' : 'no';

export async function searchCatalog(filters: Filters) {
  const client = publicClient();
  if (client) {
    const { data, error } = await client.rpc('search_atlas', { filters });
    if (error) throw new Error('Catalog search unavailable', { cause: error });
    return { total: Number(data.total), tools: listingSchema.array().parse(data.tools) };
  }

  const tokens = filters.q.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  const matches = bundled.filter(tool => {
    const haystack = [tool.name, tool.provider.name, tool.summary, tool.description, tool.type,
      ...tool.capabilities, ...tool.categories, ...tool.integrations].join(' ').toLowerCase();
    return tokens.every(token => haystack.includes(token)) &&
      (!filters.category || tool.categories.includes(filters.category)) &&
      (!filters.type || tool.type === filters.type) &&
      (!filters.capability || tool.capabilities.includes(filters.capability)) &&
      (!filters.pricing || tool.prices.some(price => price.pricing_type === filters.pricing)) &&
      (!filters.deployment || tool.deployment_options.includes(filters.deployment)) &&
      (!filters.api || boolValue(tool.api_available) === filters.api) &&
      (!filters.open || boolValue(tool.open_source) === filters.open);
  }).sort((a, b) => a.name.localeCompare(b.name));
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
