import type { Listing } from './schema';

export function createDraft(officialUrl = 'https://example.com/'): Listing {
  return {
    slug: 'new-tool', name: 'New tool', provider: { name: 'Provider name', website_url: officialUrl },
    summary: 'Replace with the reviewed product summary.', description: 'Replace with reviewed details.',
    best_for: null, access_methods: [],
    type: 'Application', official_url: officialUrl, docs_url: null, api_available: null, open_source: null,
    deployment_options: ['Local'], status: 'draft', verified_at: null, categories: ['AI apps'],
    capabilities: ['Chat'], integrations: [], prerequisites: [], restrictions: [],
    prices: [{
      key: 'unknown', name: 'Price under review', pricing_type: 'unknown', scope: 'Software',
      currency: null, region: null, amount: null, billing_interval: null, usage_unit: null, usage_rate: null,
      free_tier: false, credits: null, limits: null, notes: null, verified_at: null,
    }],
    sources: [{
      url: officialUrl, source_type: 'documentation', fields: ['Summary'], pricing_key: null,
      checked_at: null, verified_at: null, verification_status: 'unverified', manually_verified: false,
    }],
    guides: [],
  };
}
