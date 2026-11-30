import type { Listing } from './schema';

export type ToolSummary = Pick<Listing, 'slug' | 'name' | 'provider' | 'summary'>;

export function toolSummary({ slug, name, provider, summary }: Listing): ToolSummary {
  return { slug, name, provider, summary };
}

export type PreviewDetails = ToolSummary & Pick<Listing, 'official_url' | 'capabilities' | 'prices' | 'sources'>;

export function previewDetails(tool: Listing): PreviewDetails {
  const { official_url, capabilities, prices, sources } = tool;
  return { ...toolSummary(tool), official_url, capabilities, prices,
    sources: sources.filter(source => source.pricing_key !== null),
  };
}
