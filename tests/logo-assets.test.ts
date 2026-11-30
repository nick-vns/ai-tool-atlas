import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import seed from '@/data/atlas.json';
import assets from '../docs/catalog-quality/logos.json';
import { logoCandidates, logoFor } from '@/lib/atlas/logos';

it('resolves brand assets from a sourced local inventory using non-executable SVG paths', () => {
  const approved = new Set(assets.assets.map(row => `/logos/${row.asset}.svg`));
  for (const tool of seed.tools.filter(tool => tool.status === 'published')) {
    for (const path of logoCandidates(tool.slug, tool.provider.name)) {
      expect(approved.has(path), tool.slug).toBe(true);
      expect(readFileSync(`public${path}`, 'utf8')).toMatch(
        /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 24 24"><path d="[MmLlHhVvCcSsQqTtAaZzEe0-9 ,.+\-]+"\/><\/svg>\n$/,
      );
    }
  }
  expect(logoFor('unknown')).toBeUndefined();
  expect(logoCandidates('claude', 'Anthropic')).toEqual(['/logos/claude.svg', '/logos/anthropic.svg']);
});
