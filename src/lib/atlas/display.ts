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
  return value === null ? 'Not verified' : value ? 'Yes' : 'No';
}

export function formatPrice(price: Price) {
  if (price.pricing_type === 'unknown') return 'Price not verified';
  if (price.pricing_type === 'enterprise quote') return 'Contact provider for a quote';
  if (price.pricing_type === 'open-source/self-hosted') return 'Hosting and compute costs vary';
  const figures = [
    price.amount === null ? null : `${price.currency} ${price.amount}${price.billing_interval ? ` / ${price.billing_interval}` : ''}`,
    price.usage_rate === null ? null : `${price.currency} ${price.usage_rate} / ${price.usage_unit}`,
  ].filter(Boolean);
  return figures.join(' + ') || (price.pricing_type === 'free' ? 'Free tier' : 'Rate not verified');
}
