import { readCatalog } from './catalog-batches.mts';

const cutoff = new Date();
cutoff.setUTCDate(cutoff.getUTCDate() - 90);
const cutoffDate = cutoff.toISOString().slice(0, 10);
const { tools } = await readCatalog();
for (const tool of tools.filter(tool => tool.status === 'published')) {
  for (const price of tool.prices) {
    if (!price.verified_at || price.verified_at < cutoffDate || price.pricing_type === 'unknown') {
      const urls = tool.sources.filter(source => source.pricing_key === price.key).map(source => source.url);
      console.log([tool.slug, price.key, price.verified_at ?? 'unconfirmed', ...urls].join('\t'));
    }
  }
}
