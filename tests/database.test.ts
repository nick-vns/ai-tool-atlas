import { readFileSync, readdirSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, expect, it } from 'vitest';
import seed from '@/data/atlas.json';
import { splitCatalog } from '../scripts/catalog-batches.mts';
import { catalogSchema, listingSchema } from '@/lib/atlas/schema';

const db = new PGlite();
const admin = '00000000-0000-4000-8000-000000000001';
const visitor = '00000000-0000-4000-8000-000000000002';
const draftEditor = '00000000-0000-4000-8000-000000000003';
const tools = catalogSchema.parse(seed).tools;
const published = tools.filter(tool => tool.status === 'published');
const drafts = tools.filter(tool => tool.status === 'draft');
async function importBatch(payload: unknown, dryRun = false) {
  const { rows } = await db.query<{ result: { created: number; updated: number; unchanged: number; conflicts: string[] } }>(
    'select public.save_atlas(payload => $1::jsonb, import_mode => true, dry_run => $2) as result',
    [JSON.stringify(payload), dryRun],
  );
  return rows[0]!.result;
}

async function asRole(role: 'anon' | 'authenticated', user = '') {
  await db.exec(`reset role; set request.jwt.claim.sub = '${user}'; set role ${role};`);
}

async function save(payload: unknown, archive: string | null = null) {
  await db.query('select public.save_atlas($1::jsonb, $2::public.atlas_slug)', [JSON.stringify(payload), archive]);
}

async function search(filters: object) {
  const { rows } = await db.query<{ result: { total: number; tools: unknown[] } }>(
    'select public.search_atlas($1::jsonb) as result', [JSON.stringify(filters)],
  );
  return rows[0]!.result;
}

beforeAll(async () => {
  await db.exec(`
    create role anon;
    create role authenticated;
    create schema auth;
    create table auth.users(id uuid primary key);
    insert into auth.users values ('${admin}'), ('${visitor}'), ('${draftEditor}');
    create function auth.uid() returns uuid language sql stable
    as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    grant usage on schema auth to anon, authenticated;
  `);
  for (const file of readdirSync('supabase/migrations').filter(file => file.endsWith('.sql')).sort()) {
    await db.exec(readFileSync(`supabase/migrations/${file}`, 'utf8'));
  }
  await db.exec(`insert into atlas_private.admins values ('${admin}'), ('${draftEditor}')`);
  await asRole('authenticated', admin);
  for (const batch of splitCatalog(published)) await importBatch(batch);
  await asRole('authenticated', draftEditor);
  for (const batch of splitCatalog(drafts)) await importBatch(batch);
}, 30000);

afterAll(async () => { await db.close(); });

it('pages the full editor catalog and exposes only published records to visitors', async () => {
  await asRole('authenticated', draftEditor);
  const count = await db.query<{ total: number }>('select count(*)::int as total from public.atlas_listings');
  expect(count.rows[0]?.total).toBe(tools.length);
  const pageSize = 8;
  const offset = Math.floor((drafts.length - 1) / pageSize) * pageSize;
  const editorPage = await db.query<{ slug: string }>('select slug from public.atlas_listings where status = $1 order by slug limit $2 offset $3', ['draft', pageSize, offset]);
  expect(editorPage.rows.map(row => row.slug)).toEqual(drafts.map(tool => tool.slug).sort().slice(offset));
  const privateTool = drafts.find(tool => tool.slug === 'relay-app')!;
  for (const [role, user] of [['anon', ''], ['authenticated', visitor]] as const) {
    await asRole(role, user);
    expect((await db.query('select slug from public.atlas_listings where slug = $1', [privateTool.slug])).rows).toEqual([]);
    const last = await search({ page: Math.ceil(published.length / 8) });
    expect(last.total).toBe(published.length);
    expect(last.tools).toHaveLength((published.length - 1) % 8 + 1);
    expect((await search({ q: privateTool.slug })).tools.map(tool => listingSchema.parse(tool).slug)).not.toContain(privateTool.slug);
  }
});

it('queries PostgreSQL full-text search, combined filters and stable pages', async () => {
  await asRole('anon');
  const result = await search({ q: 'local chat', deployment: 'Local', api: 'yes', open: 'yes', pricing: 'open-source/self-hosted' });
  expect(result.total).toBeGreaterThan(0);
  const localChat = result.tools.map(tool => listingSchema.parse(tool));
  expect(localChat.map(tool => tool.slug)).toContain('ollama');
  expect(localChat.every(tool => tool.deployment_options.includes('Local') && tool.api_available && tool.open_source)).toBe(true);
  const first = await search({});
  const second = await search({ page: 2 });
  expect(first.total).toBe(published.length);
  expect(first.tools).toHaveLength(8);
  expect(second.tools).toHaveLength(8);
  expect(first.tools).not.toContainEqual(second.tools[0]);
});

it('rejects public and signed-in non-admin writes while hiding drafts', async () => {
  const draft = { ...tools[0]!, slug: 'permissions-fixture', status: 'draft' };
  await asRole('anon');
  await expect(save([draft])).rejects.toThrow(/permission denied/);
  await expect(db.exec("update public.tools set name = 'Changed'")).rejects.toThrow(/permission denied/);
  await asRole('authenticated', visitor);
  await expect(save([draft])).rejects.toThrow(/Catalog admin required/);
  await asRole('authenticated', admin);
  await save([draft]);
  await asRole('anon');
  const { rows } = await db.query("select listing from public.atlas_listings where slug = 'permissions-fixture'");
  expect(rows).toHaveLength(0);
  expect((await search({})).total).toBe(published.length);
});

it('updates and archives as admin and rolls back a partially invalid batch', async () => {
  const edition = { ...tools[0]!, slug: 'transaction-fixture', name: 'Transaction fixture' };
  await asRole('authenticated', admin);
  await save([edition]);
  await save([{ ...edition, name: 'Updated fixture' }]);
  await expect(save([{ ...edition, name: 'Must roll back' }, { ...edition, slug: 'invalid-fixture', sources: [] }])).rejects.toThrow();
  const { rows } = await db.query<{ name: string }>("select name from public.tools where slug = 'transaction-fixture'");
  expect(rows[0]?.name).toBe('Updated fixture');
  await save(null, 'transaction-fixture');
  await asRole('anon');
  expect((await db.query("select slug from public.atlas_listings where slug = 'transaction-fixture'")).rows).toEqual([]);
});


it('previews imports and rejects an edited listing without modifying the rest of its batch', async () => {
  const fixture = { ...tools[0]!, slug: 'import-conflict-fixture', status: 'draft' };
  const second = { ...fixture, slug: 'import-conflict-second' };
  await asRole('authenticated', admin);
  expect(await importBatch([fixture], true)).toMatchObject({ created: 1, conflicts: [] });
  expect(await importBatch([fixture])).toMatchObject({ created: 1, conflicts: [] });
  expect(await importBatch([fixture])).toMatchObject({ unchanged: 1, conflicts: [] });
  await save([{ ...fixture, name: 'Editor revision' }]);
  expect(await importBatch([fixture, second], true)).toMatchObject({ created: 1, conflicts: [fixture.slug] });
  await expect(importBatch([fixture, second])).rejects.toThrow(/requires review/);
  const rows = await db.query('select slug, name from public.tools where slug in ($1, $2)', [fixture.slug, second.slug]);
  expect(rows.rows).toEqual([{ slug: fixture.slug, name: 'Editor revision' }]);
});


it('finds every editing product and retains its comparison evidence after import', async () => {
  await asRole('anon');
  const editors = published.filter(tool => tool.categories.includes('Video editing'));
  const matches = await search({ q: 'video editing', category: 'Video editing' });
  expect(matches.total).toBe(editors.length);
  expect(matches.tools.map(tool => listingSchema.parse(tool).slug).sort()).toEqual(editors.map(tool => tool.slug).sort());
  expect(listingSchema.array().parse(matches.tools).find(tool => tool.slug === 'adobe-premiere-pro')
    ?.video_editing?.clip_extraction.status).toBe('unconfirmed');
  const { tools: unfiltered } = await search({ q: 'video editing' });
  expect(listingSchema.array().parse(unfiltered).map(tool => tool.slug)).toEqual(expect.arrayContaining(editors.map(tool => tool.slug)));
});

it('rejects malformed editing facts and invalid preview commands at the RPC boundary', async () => {
  await asRole('authenticated', admin);
  const draft = { ...tools[0]!, slug: 'validated-write-fixture', status: 'draft' };
  await expect(save([draft, { ...draft, slug: 'missing-facts', video_editing: {} }])).rejects.toThrow(/Invalid video editing facts/);
  expect((await db.query('select slug from public.tools where slug = $1', [draft.slug])).rows).toEqual([]);
  await expect(save([{ ...draft, sources: [...draft.sources, { ...draft.sources[0], pricing_key: 'missing' }] }]))
    .rejects.toThrow(/unknown price/);
  await expect(save([{ ...draft, official_url: 'https://name:password@example.com/' }]))
    .rejects.toThrow(/canonical HTTPS/);
  await save([draft]);
  await expect(db.query(
    'select public.save_atlas(payload => null, archive_slug => $1::public.atlas_slug, dry_run => true)', [draft.slug],
  )).rejects.toThrow(/Invalid catalog write options/);
  expect((await db.query('select status from public.tools where slug = $1', [draft.slug])).rows).toEqual([{ status: 'draft' }]);
  await expect(save(Array.from({ length: 51 }, () => draft))).rejects.toThrow(/1–50 listings/);
  await expect(save([{ ...draft, description: 'x'.repeat(481000) }])).rejects.toThrow(/Invalid catalog request/);
});


it('keeps a draft provider edit from changing a published listing', async () => {
  await asRole('authenticated', admin);
  const existing = published.find(tool => tool.slug === 'firecrawl')!;
  const draft = { ...existing, slug: 'provider-privacy-fixture', status: 'draft',
    provider: { ...existing.provider, website_url: 'https://example.com/draft' } };
  await expect(save([draft])).rejects.toThrow(/shared provider website/);
  await asRole('anon');
  const { tools: rows } = await search({ q: 'Firecrawl' });
  expect(listingSchema.array().parse(rows).find(tool => tool.slug === existing.slug)?.provider).toEqual(existing.provider);
});

it('imports a reviewed revision over the same published slug and keeps the public count stable', async () => {
  const tool = published.find(tool => tool.slug === 'tavily')!;
  const revised = { ...tool, summary: 'Revision fixture for import identity and count.' };
  await asRole('authenticated', draftEditor);
  expect(await importBatch([revised], true)).toMatchObject({ created: 0, updated: 1, conflicts: [] });
  expect(await importBatch([revised])).toMatchObject({ created: 0, updated: 1, conflicts: [] });
  expect(await importBatch([revised])).toMatchObject({ created: 0, unchanged: 1, conflicts: [] });
  await asRole('anon');
  expect((await search({})).total).toBe(published.length);
  const { rows } = await db.query<{ listing: unknown }>('select listing from public.atlas_listings where slug = $1', [tool.slug]);
  expect(rows).toHaveLength(1);
  expect(listingSchema.parse(rows[0]!.listing)).toMatchObject({
    summary: revised.summary, slug: tool.slug, prices: tool.prices,
  });
});
