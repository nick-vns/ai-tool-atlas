import type { Price } from './schema';

export const priceLabels = {
  free: 'Free tier',
  subscription: 'Subscription',
  'usage-based': 'Usage-based',
  'open-source/self-hosted': 'Open-source / self-hosted',
  'enterprise quote': 'Enterprise quote',
  unknown: 'Unknown',
};

export function flag(value: boolean | null) {
  return value === null ? 'Unconfirmed' : value ? 'Yes' : 'No';
}

export function formatPrice(price: Price) {
  if (price.pricing_type === 'unknown') return 'Pricing unconfirmed';
  if (price.pricing_type === 'enterprise quote') return 'Contact provider for a quote';
  if (price.pricing_type === 'open-source/self-hosted') return 'Hosting and compute costs vary';
  const figures = [
    price.amount === null ? null : `${price.currency} ${price.amount}${price.billing_interval ? ` / ${price.billing_interval}` : ''}`,
    price.usage_rate === null ? null : `${price.currency} ${price.usage_rate} / ${price.usage_unit}`,
  ].filter(Boolean);
  if (figures.length) return figures.join(' + ');
  if (price.pricing_type === 'free') return 'Free tier';
  if (price.pricing_type === 'usage-based' && price.verified_at && price.usage_unit) {
    return `Variable rate / ${price.usage_unit}`;
  }
  return 'Pricing unconfirmed';
}

export function detailDescription(summary: string, description: string, restrictions: string[] = []) {
  const overview = summary.trim();
  const detail = description.trim();
  const normalized = (value: string) => value.toLowerCase().trim().replace(/[.!?]+$/, '');
  const repeated = [overview, ...restrictions].map(normalized);
  const tail = detail.slice(overview.length);
  const repeatsLead = overview && detail.toLowerCase().startsWith(overview.toLowerCase()) &&
    (/[.!?]$/.test(overview) ? /^\s/.test(tail) : /^[.!?](?:\s|$)/.test(tail));
  const result = repeatsLead ? tail.replace(/^[.!?]/, '').trim() : detail;
  return repeated.includes(normalized(result)) ? '' : result;
}
