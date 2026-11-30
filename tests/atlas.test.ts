import { compareLimit, comparisonSlugs } from '@/lib/atlas/selection';
import { describe, expect, it, vi } from 'vitest';
import seed from '@/data/atlas.json';
import { createDraft } from '@/lib/atlas/draft';
import { formatPrice } from '@/lib/atlas/display';
import { categories, catalogSchema, filtersSchema, listingSchema } from '@/lib/atlas/schema';
import { fetchModelDraft } from '@/lib/atlas/model-import';

describe('catalog validation', () => {
  it('validates the expanded catalog and covers every required category', () => {
    const tools = catalogSchema.parse(seed).tools;
    expect(tools.filter(tool => tool.status === 'published').length).toBeGreaterThanOrEqual(75);
    for (const tool of tools.filter(tool => tool.status === 'published')) {
      expect(tool.best_for, tool.slug).toBeTruthy();
      expect(tool.access_methods, tool.slug).not.toHaveLength(0);
      expect(tool.verified_at, tool.slug).toBeTruthy();
    }
    expect(new Set(tools.flatMap(tool => tool.categories)).size).toBe(categories.length);
  });

  it('keeps missing prices distinct from zero and preserves usage units', () => {
    const unknown = createDraft().prices[0]!;
    expect(formatPrice(unknown)).toBe('Pricing unconfirmed');
    expect(formatPrice({ ...unknown, pricing_type: 'usage-based', currency: 'USD', usage_unit: '1M input tokens', usage_rate: 0.025 }))
      .toBe('USD 0.025 / 1M input tokens');
    expect(formatPrice({ ...unknown, pricing_type: 'open-source/self-hosted' })).toBe('Hosting and compute costs vary');
  });

  it('rejects fake free pricing, unsafe URLs, and detached verification evidence', () => {
    const draft = createDraft();
    expect(listingSchema.safeParse({ ...draft, prices: [{ ...draft.prices[0], amount: 0 }] }).success).toBe(false);
    expect(listingSchema.safeParse({ ...draft, official_url: 'javascript:alert(1)' }).success).toBe(false);
    expect(listingSchema.safeParse({ ...draft, verified_at: '2020-01-01' }).success).toBe(false);
    const firecrawl = catalogSchema.parse(seed).tools.find(tool => tool.slug === 'firecrawl')!;
    expect(listingSchema.safeParse({ ...firecrawl, sources: firecrawl.sources.filter(source => source.pricing_key !== 'free') }).success).toBe(false);
  });

  it('bounds malformed queries and pagination', () => {
    expect(filtersSchema.parse({ page: '-2', q: 'x'.repeat(121), open: 'any', api: 'yes' }))
      .toMatchObject({ page: 1, q: '', open: undefined, api: 'yes' });
  });
});

describe('Hub metadata import', () => {
  const model = 'Qwen/Qwen2.5-7B-Instruct';
  it('generates an unverified draft and records the API check', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ id: model, private: false, pipeline_tag: 'text-generation' }));
    const output = await fetchModelDraft(model, fetcher);
    expect(fetcher.mock.calls[0]?.[0]).toBe(`https://huggingface.co/api/models/${model}`);
    expect(output.tools[0]).toMatchObject({ status: 'draft', open_source: null, verified_at: null,
      sources: [{ verification_status: 'unverified' }], prices: [{ pricing_type: 'unknown', amount: null }] });
  });

  it('rejects invalid, private, oversized, mismatched, and rate limited metadata', async () => {
    const fetcher = vi.fn<typeof fetch>();
    await expect(fetchModelDraft('https://example.com/x', fetcher)).rejects.toThrow();
    expect(fetcher).not.toHaveBeenCalled();
    const invalid = [
      Response.json({ id: model, private: true, pipeline_tag: 'text-generation' }),
      Response.json({ id: 'another/model', private: false, pipeline_tag: 'text-generation' }),
      Response.json({ oversized: 'x'.repeat(256_000) }),
      new Response(null, { status: 429 }),
    ];
    for (const response of invalid) {
      fetcher.mockResolvedValueOnce(response);
      await expect(fetchModelDraft(model, fetcher)).rejects.toThrow();
    }
  });
});


it('accepts five maximum-length comparison slugs while bounding the URL and removing duplicates', () => {
  const slugs = Array.from({ length: compareLimit }, (_, index) => String(index).padEnd(80, 'a'));
  expect(comparisonSlugs(slugs.join(','))).toEqual(slugs);
  expect(comparisonSlugs(slugs.join(',') + 'x')).toEqual([]);
  expect(comparisonSlugs('aider,aider,!,firecrawl,ollama,vllm,veed,descript')).toEqual([
    'aider', 'firecrawl', 'ollama', 'vllm', 'veed',
  ]);
});

it('keeps video editing facts grounded in reviewed evidence and accepts legacy records', () => {
  const tools = catalogSchema.parse(seed).tools;
  const video = tools.filter(tool => tool.categories.includes('Video editing'));
  expect(video).toHaveLength(5);
  expect(video.every(tool => tool.categories.includes('Media tools') && tool.video_editing)).toBe(true);
  const editor = video[0]!;
  const facts = editor.video_editing!;
  expect(listingSchema.safeParse({ ...editor, video_editing: { ...facts, captions: {
    ...facts.captions, source_url: 'https://example.com/unreviewed',
  } } }).success).toBe(false);
  expect(tools.find(tool => tool.slug === 'adobe-firefly')?.categories).not.toContain('Video editing');
});
