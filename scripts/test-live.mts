import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { approveListings, materialDigest, prepareApproval } from './catalog-approve.mts';
import { listingSchema } from '../src/lib/atlas/schema.ts';
import { createDraft } from '../src/lib/atlas/draft.ts';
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
const seedEditor = createClient(url, publicKey, options);
const nonEditor = createClient(url, publicKey, options);
const runId = randomUUID();
const email = `atlas-test-${runId}@example.com`;
const password = randomUUID();
const user = await operator.auth.admin.createUser({ email, password, email_confirm: true });
if (user.error) throw new Error(`Could not create test administrator: ${user.error.message}`);
const adminId = user.data.user.id;
let nonEditorId: string | undefined;
let seedEditorId: string | undefined;
try {
  assert.match(adminId, /^[a-f0-9-]{36}$/i);
  cli(['db', 'query', `insert into atlas_private.admins(user_id) values ('${adminId}')`]);
  const login = await admin.auth.signInWithPassword({ email, password });
  assert.ifError(login.error);
  const env = {
    ...process.env, NEXT_PUBLIC_SUPABASE_URL: url,
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: publicKey,
    ATLAS_TEST_ADMIN_EMAIL: email, ATLAS_TEST_ADMIN_PASSWORD: password, ATLAS_TEST_RUN_ID: runId,
  };
  execFileSync('npm', ['run', 'build', ...process.argv.slice(2)], { stdio: 'inherit', env });
  const startingDirectory = await visitor.rpc('search_atlas', { filters: {} });
  assert.ifError(startingDirectory.error);
  if (startingDirectory.data.total === 0) {
    execFileSync('npm', ['run', 'test:e2e', '--', '--grep', 'empty configured catalog'], {
      stdio: 'inherit', env: { ...env, ATLAS_TEST_EMPTY_CATALOG: '1' },
    });
  }

  const catalog = await readCatalog();
  const seed = catalog.tools.filter(tool => tool.status === 'published');
  const seedEmail = `atlas-seed-${runId}@example.com`;
  const seedAccount = await operator.auth.admin.createUser({ email: seedEmail, password, email_confirm: true });
  assert.ifError(seedAccount.error);
  seedEditorId = seedAccount.data.user!.id;
  assert.match(seedEditorId, /^[a-f0-9-]{36}$/i);
  cli(['db', 'query', `insert into atlas_private.admins(user_id) values ('${seedEditorId}')`]);
  assert.ifError((await seedEditor.auth.signInWithPassword({ email: seedEmail, password })).error);
  for (const batch of splitCatalog(seed)) {
    const inserted = await seedEditor.rpc('save_atlas', { payload: batch, import_mode: true });
    assert.ifError(inserted.error);
    const repeated = await seedEditor.rpc('save_atlas', { payload: batch, import_mode: true });
    assert.ifError(repeated.error);
    assert.deepEqual(repeated.data, { created: 0, updated: 0, unchanged: batch.length, conflicts: [], dry_run: false });
  }
  const candidate = catalog.tools.find(tool => tool.status === 'draft');
  if (candidate) {
    const draft = { ...candidate, slug: `e2e-${runId}-expansion-draft` };
    const saved = await admin.rpc('save_atlas', { payload: [draft], import_mode: true });
    assert.ifError(saved.error);
    const repeated = await admin.rpc('save_atlas', { payload: [draft], import_mode: true });
    assert.ifError(repeated.error);
    assert.equal(repeated.data.unchanged, 1);
    const publicSearch = await visitor.rpc('search_atlas', { filters: { q: candidate.name } });
    assert.ifError(publicSearch.error);
    assert.equal(publicSearch.data.tools.some((tool: { slug: string }) => tool.slug === draft.slug), false);
    const publicDetail = await visitor.from('atlas_listings').select('slug').eq('slug', draft.slug).maybeSingle();
    assert.ifError(publicDetail.error);
    assert.equal(publicDetail.data, null);
  }
  const anonymousWrite = await visitor.rpc('save_atlas', { payload: seed.slice(0, 1), import_mode: true });
  assert.ok(anonymousWrite.error, 'Anonymous write succeeded unexpectedly');
  const anonymousUpdate = await visitor.from('tools').update({ name: 'Invalid' }).eq('slug', 'firecrawl');
  assert.ok(anonymousUpdate.error, 'Anonymous table update succeeded unexpectedly');
  const directory = await visitor.rpc('search_atlas', { filters: {} });
  assert.ifError(directory.error);
  assert.equal(directory.data.total, seed.length);
  console.log(`Verified live Supabase with ${directory.data.total} published listings, repeat imports, and anonymous write denial.`);
  const timings: number[] = [];
  for (const filters of [{}, { q: 'video editing' }, { category: 'Research tools', page: 2 }]) {
    for (let sample = 0; sample < 5; sample++) {
      const start = performance.now();
      const result = await visitor.rpc('search_atlas', { filters });
      assert.ifError(result.error);
      timings.push(performance.now() - start);
    }
  }
  timings.sort((a, b) => a - b);
  console.log(`Local search RPC median ${timings[7]!.toFixed(1)} ms across 15 requests. First page JSON: ${Buffer.byteLength(JSON.stringify(directory.data))} bytes.`);

  const account = await operator.auth.admin.createUser({
    email: `atlas-viewer-${runId}@example.com`, password, email_confirm: true,
  });
  assert.ifError(account.error);
  nonEditorId = account.data.user!.id;
  const signedIn = await nonEditor.auth.signInWithPassword({ email: account.data.user!.email!, password });
  assert.ifError(signedIn.error);
  const fixture = { ...seed[0]!, slug: `e2e-${runId}-private`, status: 'draft' };
  const created = await admin.rpc('save_atlas', { payload: [fixture], create_only: true });
  assert.ifError(created.error);
  const id = await admin.from('atlas_listings').select('id').eq('slug', fixture.slug).single();
  assert.ifError(id.error);
  for (const client of [visitor, nonEditor]) {
    const read = await client.from('atlas_listings').select('slug').eq('slug', fixture.slug);
    assert.ifError(read.error);
    assert.deepEqual(read.data, []);
    for (const table of ['guides', 'sources', 'pricing_plans']) {
      const children = await client.from(table).select('id').eq('tool_id', id.data.id);
      assert.ifError(children.error);
      assert.deepEqual(children.data, []);
    }
    for (const operation of [{ payload: [fixture] }, { payload: null, archive_slug: fixture.slug },
      { payload: [fixture], import_mode: true }]) {
      const denied = await client.rpc('save_atlas', operation);
      assert.equal(denied.error?.code, '42501');
    }
  }
  const invalid = await admin.rpc('save_atlas', { payload: [{ ...fixture, video_editing: {} }] });
  assert.equal(invalid.error?.code, '22023');
  const privateProvider = await admin.rpc('save_atlas', {
    payload: [{ ...fixture, provider: { ...fixture.provider, website_url: 'https://example.com/review' } }],
  });
  assert.equal(privateProvider.error?.code, 'PT422');
  const previewArchive = await admin.rpc('save_atlas', { payload: null, archive_slug: fixture.slug, dry_run: true });
  assert.equal(previewArchive.error?.code, '22023');
  const unchanged = await admin.from('tools').select('status').eq('slug', fixture.slug).single();
  assert.equal(unchanged.data?.status, 'draft');
  console.log('Verified both anonymous and signed-in non-editor restrictions and database validation.');

  execFileSync('npm', ['run', 'test:e2e', '--', '--grep-invert', 'empty configured catalog'], { stdio: 'inherit', env });

  // Exercise the approval-to-import path with synthetic evidence in a disposable database.
  const day = new Date().toISOString().slice(0, 10);
  const synthetic = createDraft('https://example.com/atlas-approval-fixture');
  synthetic.slug = `e2e-${runId}-approval`;
  synthetic.name = `Approval test ${runId}`;
  synthetic.sources[0]!.checked_at = day;
  const testCatalog = { schemaVersion: 2 as const, tools: [synthetic] };
  const review = { sourceCheckDate: day, entries: [
    { slug: synthetic.slug, status: 'ready' as const, digest: materialDigest(synthetic), note: 'Synthetic integration test' },
  ] };
  const signed = { ...prepareApproval(testCatalog, review, [synthetic.slug]), humanReview: true, reviewedOn: day };
  const { catalog: approved } = approveListings(testCatalog, review, signed);
  const publishedFixture = approved.tools[0]!;
  const evidence = publishedFixture.sources[0]!;
  const reviewedFixture = listingSchema.parse({
    ...publishedFixture,
    prices: [{ ...publishedFixture.prices[0]!, key: 'fixture-price', name: 'Fixture subscription',
      pricing_type: 'subscription', scope: 'Application', amount: 12, currency: 'USD',
      billing_interval: 'month', verified_at: day }],
    sources: [...publishedFixture.sources, { ...evidence, pricing_key: 'fixture-price', source_type: 'pricing', fields: ['Price'] }],
    guides: [{ slug: 'fixture-setup', title: 'Fixture setup', content: 'Reviewed fixture instructions.',
      steps: ['Open the fixture.'], prerequisites: [], source_urls: [evidence.url], published: true }],
  });
  const upload = { payload: splitCatalog([reviewedFixture])[0]!, import_mode: true };
  const preview = await admin.rpc('save_atlas', { ...upload, dry_run: true });
  assert.ifError(preview.error);
  assert.equal(preview.data.created, 1);
  const stillPrivate = await visitor.from('atlas_listings').select('slug').eq('slug', synthetic.slug).maybeSingle();
  assert.ifError(stillPrivate.error);
  assert.equal(stillPrivate.data, null);
  const imported = await admin.rpc('save_atlas', upload);
  assert.ifError(imported.error);
  assert.equal(imported.data.created, 1);
  const repeat = await admin.rpc('save_atlas', upload);
  assert.ifError(repeat.error);
  assert.equal(repeat.data.unchanged, 1);
  const found = await visitor.rpc('search_atlas', { filters: { q: synthetic.name, category: 'AI apps' } });
  assert.ifError(found.error);
  assert.equal(found.data.tools[0]?.slug, synthetic.slug);
  const detail = await visitor.from('atlas_listings').select('id, slug').eq('slug', synthetic.slug).single();
  assert.ifError(detail.error);
  assert.equal(detail.data.slug, synthetic.slug);
  const beforeRevision = await visitor.rpc('search_atlas', { filters: {} });
  assert.ifError(beforeRevision.error);
  const revised = { ...reviewedFixture, summary: 'Reviewed revision smoke-test fixture.' };
  const revisionPayload = { payload: [revised], import_mode: true };
  const revisionPreview = await admin.rpc('save_atlas', { ...revisionPayload, dry_run: true });
  assert.ifError(revisionPreview.error);
  assert.equal(revisionPreview.data.updated, 1);
  const revision = await admin.rpc('save_atlas', revisionPayload);
  assert.ifError(revision.error);
  assert.equal(revision.data.created, 0);
  assert.equal(revision.data.updated, 1);
  const revisedDetail = await visitor.from('atlas_listings').select('id, listing').eq('slug', synthetic.slug).single();
  assert.ifError(revisedDetail.error);
  assert.equal(revisedDetail.data.id, detail.data.id);
  assert.equal(revisedDetail.data.listing.summary, revised.summary);
  assert.deepEqual(revisedDetail.data.listing.prices, reviewedFixture.prices);
  assert.deepEqual(revisedDetail.data.listing.guides, reviewedFixture.guides);
  const latestDirectory = await visitor.rpc('search_atlas', { filters: {} });
  assert.ifError(latestDirectory.error);
  assert.equal(latestDirectory.data.total, beforeRevision.data.total);
  console.log('Verified idempotent published import and public revision of the same slug without increasing the count.');

} finally {
  cli(['db', 'query', `delete from public.tools where slug like 'e2e-${runId}-%'`]);
  if (seedEditorId) await operator.auth.admin.deleteUser(seedEditorId);
  if (nonEditorId) await operator.auth.admin.deleteUser(nonEditorId);
  await operator.auth.admin.deleteUser(adminId);
}
