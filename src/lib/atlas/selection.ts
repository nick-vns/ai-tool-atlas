import { maxSlugLength, slug } from './schema.ts';

export const compareLimit = 5;
export const compareMin = 2;
const maxCompareLength = compareLimit * maxSlugLength + compareLimit - 1;

export function comparisonSlugs(value: unknown) {
  if (typeof value !== 'string' || value.length > maxCompareLength) return [];
  return [...new Set(value.split(',').filter(part => slug.safeParse(part).success))].slice(0, compareLimit);
}

export function comparisonHref(slugs: string[], category?: string) {
  const query = `tools=${slugs.join(',')}`;
  return `/compare/?${query}${category ? `&category=${encodeURIComponent(category)}` : ''}`;
}
