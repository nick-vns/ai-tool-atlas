import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import seed from '@/data/atlas.json';
import assets from '../docs/catalog-quality/logos.json';
import { approvedResearchLogos, logoCandidates, logoFor } from '@/lib/atlas/logos';

it('resolves brand assets from a sourced local inventory using safe static formats', () => {
  const approved = new Set(assets.assets.map(row => `/logos/${row.asset.includes(".") ? row.asset : `${row.asset}.svg`}`));
  for (const item of Object.values(approvedResearchLogos)) {
    expect(item.file).toMatch(/^research-[a-f0-9]{64}\.png$/);
    approved.add('/logos/' + item.file);
  }
  for (const tool of seed.tools.filter(tool => tool.status === 'published')) {
    for (const path of logoCandidates(tool.slug, tool.provider.name)) {
      expect(approved.has(path), tool.slug).toBe(true);
      const image = readFileSync(`public${path}`);
      if (path.endsWith('.png')) {
        expect(image.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
        expect(image.readUInt32BE(16)).toBeLessThanOrEqual(256);
        expect(image.readUInt32BE(20)).toBeLessThanOrEqual(256);
        continue;
      }
      expect(image.toString('utf8')).toMatch(
        /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 24 24"><path d="[MmLlHhVvCcSsQqTtAaZzEe0-9 ,.+\-]+"\/><\/svg>\n$/,
      );
    }
  }
  expect(logoFor('unknown')).toBeUndefined();
  expect(logoCandidates('claude', 'Anthropic')).toEqual(['/logos/claude.svg', '/logos/anthropic.svg']);
});
