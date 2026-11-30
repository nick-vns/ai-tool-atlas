const products: Readonly<Record<string, string>> = { ollama: 'ollama', n8n: 'n8n', perplexity: 'perplexity' };
const providers: Readonly<Record<string, string>> = { 'hugging face': 'huggingface', vercel: 'vercel' };

export function logoFor(slug: string, provider?: string) {
  const key = provider?.trim().toLowerCase() ?? '';
  const file = (Object.hasOwn(products, slug) ? products[slug] : undefined) ??
    (Object.hasOwn(providers, key) ? providers[key] : undefined);
  return file ? `/logos/${file}.svg` : undefined;
}

export function toolInitials(name: string) {
  const words = name.match(/[\p{L}\p{N}]+/gu) ?? [];
  const first = words[0] ?? '';
  return [...(words.length > 1 ? [...first].slice(0, 1).join('') + [...words[1]!].slice(0, 1).join('') : first)]
    .slice(0, 2).join('').toLocaleUpperCase('en') || 'AI';
}
