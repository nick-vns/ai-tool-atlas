import { readFileSync, readdirSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, expect, it } from 'vitest';
import seed from '@/data/atlas.json';
import { atlasSchema, listingSchema } from '@/lib/atlas/schema';

const db = new PGlite();
const admin = '00000000-0000-4000-8000-000000000001';
const visitor = '00000000-0000-4000-8000-000000000002';
const tools = atlasSchema.parse(seed).tools;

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
    insert into auth.users values ('${admin}'), ('${visitor}');
    create function auth.uid() returns uuid language sql stable
    as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    grant usage on schema auth to anon, authenticated;
  `);
  for (const file of readdirSync('supabase/migrations').filter(file => file.endsWith('.sql')).sort()) {
    await db.exec(readFileSync(`supabase/migrations/${file}`, 'utf8'));
  }
  await db.exec(`insert into atlas_private.admins values ('${admin}')`);
  await asRole('authenticated', admin);
  await save(tools);
}, 30000);

afterAll(async () => { await db.close(); });

it('queries PostgreSQL full-text search, combined filters and stable pages', async () => {
  await asRole('anon');
  const result = await search({ q: 'local chat', deployment: 'Local', api: 'yes', open: 'yes', pricing: 'open-source/self-hosted' });
  expect(result.total).toBe(1);
  expect(listingSchema.parse(result.tools[0]).slug).toBe('ollama');
  const first = await search({});
  const second = await search({ page: 2 });
  expect(first.total).toBe(17);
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
  expect((await search({})).total).toBe(17);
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
  expect((await search({ q: 'Updated fixture' })).total).toBe(0);
});
