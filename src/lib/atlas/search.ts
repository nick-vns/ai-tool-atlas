import type { Filters, Listing } from './schema';

const gemini = ['gemini', 'gemini-api', 'gemini-cli', 'gemini-notebook', 'google-secops-gemini'];
const deepseek = ['deepseek-chat', 'deepseek-api', 'deepseek-r1', 'deepseek-r1-distill-qwen-7b'];
const nanoBanana = ['nano-banana'];
const productQueries: Readonly<Record<string, readonly string[]>> = {
  gemini, 'google gemini': gemini, 'gemini api': ['gemini-api', 'gemini'],
  'notebooklm': ['gemini-notebook'], 'gemini notebook': ['gemini-notebook'],
  deepseek, 'deep seek': deepseek, deesek: deepseek, 'deepseek api': ['deepseek-api', ...deepseek.filter(slug => slug !== 'deepseek-api')],
  'nano banana': nanoBanana, 'nano banano': nanoBanana, 'nano banana 2': nanoBanana,
  'nano banana 2.1': nanoBanana, 'nano banana pro': nanoBanana,
  seedance: ['seedance'], 'seedance 2.5': ['seedance'],
  seedream: ['seedream'], 'seedream 5.5': ['seedream'],
  'gpt image': ['gpt-image'], veo: ['veo'], higgsfield: ['higgsfield'],
  windsurf: ['devin-desktop'], 'devin desktop': ['devin-desktop'],
  'microsoft copilot': ['microsoft-copilot', 'microsoft-365-copilot', 'microsoft-copilot-studio'],
  chatgpt: ['chatgpt', 'openai-api'], claude: ['claude', 'anthropic-api', 'claude-code'],
  copilot: ['microsoft-copilot', 'microsoft-365-copilot', 'github-copilot', 'microsoft-copilot-studio'],
  'github copilot': ['github-copilot'], 'claude code': ['claude-code'], 'gemini cli': ['gemini-cli'],
};

export function discoveryQuery(filters: Filters) {
  const key = filters.q.toLowerCase().trim().replace(/\s+/g, ' ');
  // Match local repository work by deployment metadata. Requiring the word
  // "local" in prose hides tools whose description already says "repository".
  if (/^(?:(?:choose|find) (?:a )?)?coding agent for (?:a |my )?local (?:git )?(?:repo|repository)$/.test(key)) {
    return {
      slugs: undefined,
      filters: {
        ...filters, q: 'coding agent repository', category: filters.category ?? 'AI coding tools',
        deployment: filters.deployment ?? 'Local',
      } satisfies Filters,
    };
  }
  const slugs = Object.hasOwn(productQueries, key) ? productQueries[key] : undefined;
  const category = key === 'ai coding' ? 'AI coding tools' : key === 'ai research' ? 'Research tools' : undefined;
  const capability = key === 'image generation' ? 'Image generation' : key === 'video generation' ? 'Video generation' : undefined;
  return {
    slugs,
    filters: category && (!filters.category || filters.category === category) ? { ...filters, category, q: '' } as Filters
      : capability && (!filters.capability || filters.capability === capability) ? { ...filters, capability, q: '' } as Filters
      : filters,
  };
}

const boolValue = (value: boolean | null) => value === null ? 'unknown' : value ? 'yes' : 'no';

export function matchesCatalogFilters(tool: Listing, filters: Filters) {
  return tool.status === 'published' && (!filters.category || tool.categories.includes(filters.category)) &&
    (!filters.type || tool.type === filters.type) &&
    (!filters.capability || tool.capabilities.includes(filters.capability)) &&
    (!filters.pricing || tool.prices.some(price => price.pricing_type === filters.pricing)) &&
    (!filters.deployment || tool.deployment_options.includes(filters.deployment)) &&
    (!filters.access || tool.access_methods.includes(filters.access)) &&
    (!filters.api || boolValue(tool.api_available) === filters.api) &&
    (!filters.open || boolValue(tool.open_source) === filters.open);
}
