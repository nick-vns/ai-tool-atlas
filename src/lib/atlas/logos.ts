import approved from '../../data/approved-research-logos.json' with { type: 'json' };

const products: Readonly<Record<string, string>> = {
  "firecrawl": "firecrawl.png",
  "ollama": "ollama",
  "n8n": "n8n",
  "perplexity": "perplexity",
  "claude": "claude",
  "cursor": "cursor",
  "elevenlabs": "elevenlabs",
  "suno": "suno",
  "zapier": "zapier",
  "milvus": "milvus",
  "temporal": "temporal",
  "quizlet": "quizlet",
  "grammarly": "grammarly",
  "openrouter": "openrouter",
  "replicate": "replicate",
  "make": "make",
  "airbyte": "airbyte",
  "dvc": "dvc"
};
const providers: Readonly<Record<string, string>> = {
  "hugging face": "huggingface",
  "vercel": "vercel",
  "notion": "notion",
  "brave": "brave",
  "duolingo": "duolingo",
  "anthropic": "anthropic",
  "mistral ai": "mistralai",
  "langchain": "langchain",
  "project jupyter": "jupyter",
  "pydantic": "pydantic",
  "pytorch": "pytorch",
  "livekit": "livekit",
  "sentry": "sentry",
  "intercom": "intercom",
  "dropbox": "dropbox",
  "deepl": "deepl",
  "framer": "framer",
  "stackblitz": "stackblitz",
  "weights & biases": "weightsandbiases"
};


export const approvedResearchLogos = approved as Record<string, { file: string; kind: 'product-logo' | 'favicon' }>;
export function logoKind(slug: string, provider?: string) {
  if (Object.hasOwn(products, slug)) return 'product';
  if (Object.hasOwn(approvedResearchLogos, slug)) return 'approved';
  if (provider && Object.hasOwn(providers, provider.trim().toLowerCase())) return 'provider';
  return 'initials';
}

export function logoCandidates(slug: string, provider?: string) {
  const key = provider?.trim().toLowerCase() ?? '';
  const installed = Object.hasOwn(approvedResearchLogos, slug) ? approvedResearchLogos[slug]?.file : undefined;
  const product = Object.hasOwn(products, slug) ? products[slug] : installed;
  const company = Object.hasOwn(providers, key) ? providers[key] : undefined;
  return [...new Set([product, company])].flatMap(file => file ? [`/logos/${file.includes(".") ? file : `${file}.svg`}`] : []);
}

export function logoFor(slug: string, provider?: string) {
  return logoCandidates(slug, provider)[0];
}

export function toolInitials(name: string) {
  const words = name.match(/[\p{L}\p{N}]+/gu) ?? [];
  const first = words[0] ?? '';
  return [...(words.length > 1 ? [...first].slice(0, 1).join('') + [...words[1]!].slice(0, 1).join('') : first)]
    .slice(0, 2).join('').toLocaleUpperCase('en') || 'AI';
}
