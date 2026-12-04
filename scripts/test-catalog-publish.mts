// Disposable-only integration test. No OpenAI calls and no hosted access.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { createDraft } from "../src/lib/atlas/draft.ts";
import { listingSchema } from "../src/lib/atlas/schema.ts";
import {
  approveListings,
  materialDigest,
  prepareApproval,
} from "./catalog-approve.mts";
import { same, convertPrice } from "./catalog-publish.mts";

const cli = (args: string[]) =>
  execFileSync("npx", ["supabase", ...args], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
const status = JSON.parse(cli(["status", "-o", "json"]));
const url = status.API_URL as string;
assert.match(url, /^http:\/\/(127\.0\.0\.1|localhost):\d+$/);
const key = status.PUBLISHABLE_KEY || status.ANON_KEY;
const service = status.SECRET_KEY || status.SERVICE_ROLE_KEY;
assert.ok(key && service, "Local stack keys unavailable");
const options = {
  auth: {
    persistSession: false,
    autoRefreshToken: false,
    detectSessionInUrl: false,
  },
};
const operator = createClient(url, service, options),
  admin = createClient(url, key, options),
  visitor = createClient(url, key, options),
  outsider = createClient(url, key, options);
const id = randomUUID();
const slug = "publication-fixture-" + id;
const password = randomUUID();
const day = new Date().toISOString().slice(0, 10);
const users: string[] = [];
const accounts = async (client: typeof admin, role: string) => {
  const email = `atlas-publication-${role}-${id}@example.com`;
  const created = await operator.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });
  assert.ifError(created.error);
  const user = created.data.user!;
  users.push(user.id);
  assert.match(user.id, /^[a-f0-9-]{36}$/i);
  if (role === "editor")
    cli([
      "db",
      "query",
      `insert into atlas_private.admins(user_id) values ('${user.id}')`,
    ]);
  assert.ifError(
    (await client.auth.signInWithPassword({ email, password })).error,
  );
};
try {
  await accounts(admin, "editor");
  await accounts(outsider, "viewer");
  const synthetic = createDraft(
    "https://example.com/atlas-publication-fixture",
  );
  synthetic.slug = slug;
  synthetic.name = "Publication fixture " + id;
  synthetic.provider = {
    name: "Publication fixture " + id,
    website_url: "https://example.com",
  };
  synthetic.sources[0]!.checked_at = day;
  const seed = { schemaVersion: 2 as const, tools: [synthetic] };
  const review = {
    sourceCheckDate: day,
    entries: [
      {
        slug,
        status: "ready" as const,
        digest: materialDigest(synthetic),
        note: "Disposable publication integration fixture",
      },
    ],
  };
  const signed = {
    ...prepareApproval(seed, review, [slug]),
    humanReview: true,
    reviewedOn: day,
  };
  const { catalog } = approveListings(seed, review, signed);
  const listing = listingSchema.parse(catalog.tools[0]);
  const seedArgs = { payload: [listing], dry_run: true };
  for (const client of [visitor, outsider])
    assert.ok(
      (await client.rpc("publish_atlas_missing", seedArgs)).error,
      "Unauthorized seed accepted",
    );
  const preview = await admin.rpc("publish_atlas_missing", seedArgs);
  assert.ifError(preview.error);
  assert.equal(preview.data.created, 1);
  assert.equal(
    (
      await visitor
        .from("atlas_listings")
        .select("slug")
        .eq("slug", slug)
        .maybeSingle()
    ).data,
    null,
    "Seed preview persisted",
  );
  const added = await admin.rpc("publish_atlas_missing", {
    ...seedArgs,
    dry_run: false,
  });
  assert.ifError(added.error);
  assert.equal(added.data.created, 1);
  assert.equal(
    (await admin.rpc("publish_atlas_missing", { ...seedArgs, dry_run: false }))
      .error?.code,
    "PT409",
  );
  const read = async () => {
    const r = await visitor
      .from("atlas_listings")
      .select("id,listing")
      .eq("slug", slug)
      .single();
    assert.ifError(r.error);
    return r.data;
  };
  const before = await read();
  const source = listing.sources[0]!;
  const price = {
    ...listing.prices[0]!,
    key: "fixture-standard",
    name: "Fixture standard",
    pricing_type: "subscription" as const,
    scope: "Application" as const,
    currency: "USD",
    amount: 12,
    billing_interval: "month",
    usage_rate: null,
    usage_unit: null,
    free_tier: false,
    credits: null,
    limits: null,
    notes: null,
    verified_at: day,
  };
  const guideUrl = "https://example.com/quickstart";

  const guideSource = {
    url: guideUrl,
    source_type: "documentation" as const,
    fields: ["guide:ai-getting-started", "AI source checked"],
    pricing_key: null,
    checked_at: day,
    verified_at: null,
    verification_status: "unverified" as const,
    manually_verified: false,
  };

  const syntheticGuide = {
    slug: "ai-getting-started",
    title: "Synthetic getting-started guide",
    content: "A disposable database test guide.",
    prerequisites: ["Prepare the test environment."],
    steps: [
      "Configure the synthetic test product.",
      "Verify the synthetic result.",
    ],
    source_urls: [guideUrl],
    published: true,
  };
  const updated = listingSchema.parse({
    ...listing,
    description: "Synthetic test: automatically updated detailed description.",
    prices: [...listing.prices, price],
    guides: [...listing.guides, syntheticGuide],
    sources: [
      ...listing.sources,
      guideSource,
      {
        ...source,
        pricing_key: price.key,
        source_type: "pricing",
        fields: ["pricing", "AI source checked"],
        checked_at: day,
        verified_at: day,
        verification_status: "verified",
        manually_verified: false,
      },
    ],
  });
  const args = {
    expected: [before.listing],
    payload: [updated],
    dry_run: true,
  };
  for (const client of [visitor, outsider])
    assert.ok(
      (await client.rpc("publish_atlas_research", args)).error,
      "Unauthorized update accepted",
    );
  const dry = await admin.rpc("publish_atlas_research", args);
  assert.ifError(dry.error);
  assert.equal(dry.data.updated, 1);
  assert.ok(same(listingSchema.parse((await read()).listing), listing));
  const saved = await admin.rpc("publish_atlas_research", {
    ...args,
    dry_run: false,
  });
  assert.ifError(saved.error);
  assert.equal(saved.data.updated, 1);
  const after = await read();
  assert.equal(after.id, before.id);
  assert.ok(same(listingSchema.parse(after.listing), updated));
  assert.equal(
    (await admin.rpc("publish_atlas_research", { ...args, dry_run: false }))
      .error?.code,
    "PT409",
    "Stale baseline was accepted",
  );
  const unsupported = {
    ...updated,
    prices: updated.prices.map((p) =>
      p.key === price.key ? { ...p, amount: 13 } : p,
    ),
    sources: updated.sources.filter((s) => s.pricing_key !== price.key),
  };
  const unsupportedGuide = {
    ...updated,
    sources: updated.sources.filter((source) => source.url !== guideUrl),
  };

  assert.equal(listingSchema.safeParse(unsupportedGuide).success, false);

  assert.ok(
    (
      await admin.rpc("publish_atlas_research", {
        expected: [after.listing],
        payload: [unsupportedGuide],
        dry_run: false,
      })
    ).error,
    "Unsupported published guide accepted",
  );

  assert.ok(same(listingSchema.parse((await read()).listing), updated));
  assert.ok(
    (
      await admin.rpc("publish_atlas_research", {
        expected: [after.listing],
        payload: [unsupported],
        dry_run: false,
      })
    ).error,
    "Unsupported numeric price accepted",
  );
  assert.ok(same(listingSchema.parse((await read()).listing), updated));
  // Test conservative normalization against synthetic source text.
  const excerpt = "Standard plan costs USD 12 per month.";
  const doc = {
    id: "a".repeat(64),
    url: "https://example.com/pricing",
    hash: "b".repeat(64),
    title: "Fixture pricing",
    retrievedAt: new Date().toISOString(),
    excerpt,
  };
  const observation = {
    plan: "Standard",
    type: "subscription" as const,
    scope: "Application" as const,
    currency: "USD",
    amount: 12,
    billingInterval: "month",
    usageRate: null,
    usageUnit: null,
    freeTierConditions: null,
    credits: null,
    region: null,
    annualCommitment: null,
    limitations: null,
    evidence: { sourceId: doc.id, excerpt },
  };
  assert.equal(convertPrice(slug, observation, doc)?.amount, 12);
  assert.equal(
    convertPrice(slug, { ...observation, amount: 99 }, doc),
    undefined,
  );
  const ambiguous = "Standard plan costs $12 per month.";
  assert.equal(
    convertPrice(
      slug,
      { ...observation, evidence: { sourceId: doc.id, excerpt: ambiguous } },
      { ...doc, excerpt: ambiguous },
    ),
    undefined,
  );
  console.log(
    "PASS: local seed preview, seed recovery, editor-only access, update preview, numeric pricing evidence, public readback, stale conflict and unsupported price rejection.",
  );
} finally {
  try {
    cli([
      "db",
      "query",
      `delete from public.tools
       where slug='${slug}'`,
    ]);

    cli([
      "db",
      "query",
      `delete from public.providers
       where name='Publication fixture ${id}'
       and not exists (
         select 1 from public.tools
         where provider_id=providers.id
       )`,
    ]);
  } finally {
    for (const user of users) {
      await operator.auth.admin.deleteUser(user);
    }
  }
}
