import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { readCatalog, splitCatalog } from './catalog-batches.mts';

function cli(args: string[]) {
  return execFileSync('npx', ['supabase', ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

const status = cli(['status', '-o', 'json']);
const { API_URL: url, ANON_KEY: anon, PUBLISHABLE_KEY: publishable, SERVICE_ROLE_KEY: service } = JSON.parse(status);
assert.match(url, /^http:\/\/(127\.0\.0\.1|localhost):\d+$/);
assert.ok(service && (anon || publishable), 'Local test stack keys are unavailable');
const options = { auth: { persistSession: false, autoRefreshToken: false } };
const operator = createClient(url, service, options);
const publicKey = publishable || anon;
const visitor = createClient(url, publicKey, options);
const admin = createClient(url, publicKey, options);
const runId = randomUUID();
const email = `atlas-test-${runId}@example.com`;
const password = randomUUID();
const user = await operator.auth.admin.createUser({ email, password, email_confirm: true });
if (user.error) throw new Error(`Could not create test administrator: ${user.error.message}`);
const adminId = user.data.user.id;
try {
  assert.match(adminId, /^[a-f0-9-]{36}$/i);
  cli(['db', 'query', `insert into atlas_private.admins(user_id) values ('${adminId}')`]);
  const login = await admin.auth.signInWithPassword({ email, password });
  assert.ifError(login.error);
  const seed = (await readCatalog()).tools.filter(tool => tool.status === 'published');
  for (const batch of splitCatalog(seed)) {
    const inserted = await admin.rpc('save_atlas', { payload: batch, import_mode: true });
    assert.ifError(inserted.error);
    const repeated = await admin.rpc('save_atlas', { payload: batch, import_mode: true });
    assert.ifError(repeated.error);
    assert.deepEqual(repeated.data, { created: 0, updated: 0, unchanged: batch.length, conflicts: [], dry_run: false });
  }
  const anonymousWrite = await visitor.rpc('save_atlas', { payload: seed.slice(0, 1), import_mode: true });
  assert.ok(anonymousWrite.error, 'Anonymous write succeeded unexpectedly');
  const anonymousUpdate = await visitor.from('tools').update({ name: 'Invalid' }).eq('slug', 'firecrawl');
  assert.ok(anonymousUpdate.error, 'Anonymous table update succeeded unexpectedly');
  const directory = await visitor.rpc('search_atlas', { filters: {} });
  assert.ifError(directory.error);
  assert.equal(directory.data.total, seed.length);
  console.log(`Verified live Supabase with ${directory.data.total} published listings, repeat imports, and anonymous write denial.`);

  const env = {
    ...process.env, NEXT_PUBLIC_SUPABASE_URL: url,
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: publicKey,
    ATLAS_TEST_ADMIN_EMAIL: email, ATLAS_TEST_ADMIN_PASSWORD: password, ATLAS_TEST_RUN_ID: runId,
  };
  execFileSync('npm', ['run', 'build', ...process.argv.slice(2)], { stdio: 'inherit', env });
  execFileSync('npm', ['run', 'test:e2e', '--', '--grep-invert', 'admin signs in'], { stdio: 'inherit', env });
  execFileSync('npm', ['run', 'test:e2e', '--', 'tests/admin.spec.ts'], { stdio: 'inherit', env });
} finally {
  cli(['db', 'query', `delete from public.tools where slug like 'e2e-${runId}-%'`]);
  await operator.auth.admin.deleteUser(adminId);
}
