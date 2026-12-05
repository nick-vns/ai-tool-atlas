// Cache-first publication. No paid calls unless --research is explicitly requested.
import { execFileSync, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import {
  readFile,
  readdir,
  mkdir,
  open,
  rename,
  unlink,
  writeFile,
} from "node:fs/promises";
import { isDeepStrictEqual, parseArgs } from "node:util";
import { createClient } from "@supabase/supabase-js";
import {
  catalogSchema,
  listingSchema,
  priceSchema,
  capabilities,
  deployments,
  accessMethods,
  type Listing,
  type Price,
} from "../src/lib/atlas/schema.ts";
import {
  resultSchema,
  validateResearch,
  type Result,
} from "./catalog-agent-research.mts";
import { hash } from "./catalog-agent-retrieval.mts";
import { reviewEntry, selectProducts } from "./catalog-agent.mts";
import { normalizeEditorialRate } from "./catalog-editorial.mts";
import { usefulDescription, textKey } from "./catalog-agent-coverage.mts";
import { splitCatalog } from "./catalog-batches.mts";

const root = "out/catalog-agent";
const catalogPath = "src/data/atlas.json";
const marker = "AI source checked";
type Source = Listing["sources"][number];
type Research = ReturnType<typeof validateResearch>;
type Observation = Research["pricing"][number];
const day = () => new Date().toISOString().slice(0, 10);
const norm = (x: Listing) => ({
  ...x,
  categories: [...x.categories].sort(),
  capabilities: [...x.capabilities].sort(),
  guides: [...x.guides].sort((a, b) => a.slug.localeCompare(b.slug)),
});
export const same = (a: Listing, b: Listing) =>
  isDeepStrictEqual(norm(a), norm(b));
const digest = (x: Listing) => hash(JSON.stringify(listingSchema.parse(x)));
const reviewed = (tool: Listing, field: RegExp) =>
  tool.sources.some(
    (s) =>
      s.manually_verified &&
      !s.pricing_key &&
      s.fields.some((f) => field.test(f)),
  );
const appendSource = (tool: Listing, source: Source) => {
  if (!tool.sources.some((s) => isDeepStrictEqual(s, source)))
    tool.sources.push(source);
};
const unique = (items: string[]) => [...new Set(items)];
const fresh = (iso: string) => {
  const age = Date.now() - Date.parse(iso);
  return Number.isFinite(age) && age >= 0 && age <= 30 * 86400000;
};

// The normalizer is deliberately narrow. It holds ambiguous units and prices instead of inventing them.
export function convertPrice(
  slug: string,
  item: Observation,
  doc: Result["documents"][number],
): Price | undefined {
  if (
    !fresh(doc.retrievedAt) ||
    !doc.excerpt.includes(item.evidence.excerpt.trim().replace(/\s+/g, " "))
  )
    return;
  const checkedOn = doc.retrievedAt.slice(0, 10);
  if (checkedOn > day()) return;
  // Reuse the previously source-checked pilot rates, but date them from their actual retrieval.
  const pilot = normalizeEditorialRate(slug, {
    ...item,
    source: doc.url,
    checkedOn,
  });
  if (pilot) {
    // Only retain terms actually present in the matched excerpt; never invent limits.
    const quote = item.evidence.excerpt.toLowerCase();
    const literal = (value: string | null) =>
      value && quote.includes(value.toLowerCase());
    return priceSchema.parse({
      ...pilot.price,
      limits: literal(pilot.price.limits) ? pilot.price.limits : null,
      notes:
        /\b(?:plus|excluding)\s+VAT\b|\+\s*VAT/i.test(doc.excerpt) &&
        pilot.price.pricing_type === "subscription"
          ? "Monthly equivalent; VAT is additional."
          : literal(pilot.price.notes)
            ? pilot.price.notes
            : null,
      verified_at: checkedOn,
    });
  }
  if (
    !/pric|bill|subscription|plan/i.test(
      doc.url + " " + doc.title + " " + item.evidence.excerpt,
    )
  )
    return;
  const excerpt = item.evidence.excerpt.replace(/\s+/g, " ").trim();
  const lower = excerpt.toLowerCase();
  const literal = (s: string | null) =>
    !s || lower.includes(s.toLowerCase().replace(/\s+/g, " ").trim());
  if (
    !literal(item.plan) ||
    !literal(item.region) ||
    !literal(item.annualCommitment) ||
    !literal(item.usageUnit)
  )
    return;
  if (item.type === "unknown" || item.type === "open-source/self-hosted")
    return;
  // Avoid transferring free trials to free plans or inferring that a seat price is a team price.
  if (
    item.type === "free" &&
    (!/\bfree (?:forever|plan|tier)\b/i.test(excerpt) ||
      /trial/i.test(excerpt) ||
      !literal(item.freeTierConditions) ||
      (item.amount !== null && item.amount !== 0))
  )
    return;
  if (
    item.type === "enterprise quote" &&
    !/custom (?:quote|pricing)|contact (?:sales|us).*pric/i.test(excerpt)
  )
    return;
  if (
    item.type === "subscription" &&
    (item.amount === null ||
      !item.billingInterval ||
      !literal(item.billingInterval))
  )
    return;
  if (
    item.type === "usage-based" &&
    (item.usageRate === null || !item.usageUnit)
  )
    return;
  if (item.credits !== null && !/credit/i.test(excerpt)) return;
  if (item.amount !== null || item.usageRate !== null) {
    if (item.type !== "free") {
      const money =
        item.currency === "USD"
          ? /\bUSD\b|US\$/i
          : item.currency === "EUR"
            ? /\bEUR\b|€/i
            : item.currency === "GBP"
              ? /\bGBP\b|£/i
              : null;
      if (
        !(money ? money.test(excerpt) : item.currency && literal(item.currency))
      )
        return;
      const numbers =
        excerpt
          .replace(/(?<=\d),(?=\d{3}\b)/g, "")
          .match(/\d+(?:\.\d+)?/g)
          ?.map(Number) ?? [];
      if (
        [item.amount, item.usageRate].some(
          (n) => n !== null && !numbers.includes(n),
        )
      )
        return;
      // A matching number elsewhere in a plan is not sufficient evidence of a charge.
      if (!/^[A-Z]{3}$/.test(item.currency ?? "")) return;
      const currencyToken =
        item.currency === "USD"
          ? "(?:USD|US\\$)"
          : item.currency === "EUR"
            ? "(?:EUR|€)"
            : item.currency === "GBP"
              ? "(?:GBP|£)"
              : item.currency;
      if (!currencyToken) return;
      const monetary = (n: number | null) => {
        if (n === null) return true;
        const number = String(n).replace(/\./g, "\\.");
        return new RegExp(
          "(?:" +
            currencyToken +
            "\\s*" +
            number +
            "(?![\\d.])|(?<![\\d.])" +
            number +
            "\\s*" +
            currencyToken +
            ")",
          "i",
        ).test(excerpt.replace(/(?<=\d),(?=\d{3}\b)/g, ""));
      };
      if (!monetary(item.amount) || !monetary(item.usageRate)) return;
      if (/\b(?:from|starting at|up to|approximately)\b/i.test(excerpt)) return;
      // A quote must not hide commitment or seat qualifications.
      if (
        /annual|yearly|billed (?:each|per) year/i.test(excerpt) &&
        !item.annualCommitment &&
        !/year|annual/i.test(item.billingInterval ?? "")
      )
        return;
      if (
        /per (?:user|seat|team)|includes? \d+ (?:users|seats)/i.test(excerpt) &&
        !/user|seat|team/i.test(item.billingInterval ?? "")
      )
        return;
    }
  }
  // Keep exact-source conditions only; the complete source text remains in the private evidence cache.
  const name = item.plan.trim();
  const key = (
    "ai-" +
    textKey(name).replace(/ /g, "-").slice(0, 43) +
    "-" +
    hash(
      JSON.stringify([
        item.scope,
        item.type,
        item.billingInterval,
        item.annualCommitment,
        item.usageUnit,
        item.region,
      ]),
    ).slice(0, 12)
  ).replace(/-+/g, "-");
  const parsed = priceSchema.safeParse({
    key,
    name,
    pricing_type: item.type,
    scope: item.scope,
    currency:
      item.type === "free" || item.type === "enterprise quote"
        ? null
        : item.currency,
    region: item.region,
    amount: item.type === "free" ? null : item.amount,
    billing_interval: item.billingInterval,
    usage_unit: item.usageUnit,
    usage_rate: item.usageRate,
    free_tier: item.type === "free",
    credits: item.credits,
    limits:
      [item.freeTierConditions, item.limitations]
        .filter((s): s is string => !!s && literal(s))
        .join(" ") || null,
    notes: item.annualCommitment || null,
    verified_at: checkedOn,
  });
  return parsed.success ? parsed.data : undefined;
}

export function enrich(
  base: Listing,
  current: Listing,
  result: Result,
  others: Set<string>,
) {
  if (
    result.slug !== base.slug ||
    digest(base) !== result.baseDigest ||
    !fresh(result.checkedAt)
  )
    throw new Error("Stale research baseline or date");
  const checked = validateResearch(base, result.research, result.documents);
  const eligible = reviewEntry(base, result, others, true);
  if (eligible.rejected.length) {
    console.log(`Publication review: ${base.slug}`, eligible.rejected);
  }
  let next = structuredClone(current);
  const skipped: string[] = [];
  const fields: string[] = [];
  const byId = new Map(result.documents.map((d) => [d.id, d]));
  const evidence = (
    claims: { sourceId: string; excerpt: string }[],
    field: string,
  ) => {
    const docs = unique(claims.map((c) => c.sourceId)).map((id) =>
      byId.get(id),
    );
    if (!docs.length || docs.some((d) => !d || !fresh(d.retrievedAt)))
      return [] as Source[];
    return docs.map(
      (d) =>
        ({
          url: d!.url,
          source_type: "documentation",
          fields: [field, marker],
          pricing_key: null,
          checked_at: d!.retrievedAt.slice(0, 10),
          verified_at: null,
          verification_status: "unverified",
          manually_verified: false,
        }) as Source,
    );
  };
  function stage(field: string, proposal: Listing, sources: Source[]) {
    if (!sources.length) {
      skipped.push(field + ": missing fresh evidence");
      return;
    }
    for (const s of sources) appendSource(proposal, s);
    const parsed = listingSchema.safeParse(proposal);
    if (!parsed.success) {
      skipped.push(field + ": schema rejected");
      return;
    }
    next = parsed.data;
    fields.push(field);
  }
  for (const field of ["summary", "description", "best_for"] as const) {
    const claim = checked[field];
    const explicitBestFor = reviewed(
      next,
      /best.for|description|reviewed listing changes/i,
    );
    const weakBestFor =
      !(next.best_for ?? "").trim() || (next.best_for ?? "").trim().length < 60;
    const proposed =
      eligible.changes[field] ??
      (field === "best_for" &&
      !explicitBestFor &&
      weakBestFor &&
      claim &&
      claim.text.trim().length >= 60
        ? claim.text.trim()
        : undefined);
    if (!claim || typeof proposed !== "string" || proposed === next[field])
      continue;
    if (
      claim.evidence.some(
        (c) =>
          !byId.has(c.sourceId) || !fresh(byId.get(c.sourceId)!.retrievedAt),
      )
    ) {
      skipped.push(field + ": stale evidence");
      continue;
    }
    if (!isDeepStrictEqual(next[field], base[field])) {
      skipped.push(field + ": changed since research");
      continue;
    }
    if (
      field === "description" &&
      (usefulDescription(next) || others.has(textKey(proposed)))
    )
      continue;
    const sourceLinks =
      field === "description"
        ? eligible.evidenceByField.description
        : undefined;
    const sources = sourceLinks
      ? sourceLinks
          .filter((s) => fresh(s.checkedOn + "T00:00:00.000Z"))
          .map(
            (s) =>
              ({
                url: s.url,
                source_type: "documentation",
                fields: [field, marker],
                pricing_key: null,
                checked_at: s.checkedOn,
                verified_at: null,
                verification_status: "unverified",
                manually_verified: false,
              }) as Source,
          )
      : evidence(claim.evidence, field);
    stage(
      field,
      { ...next, sources: [...next.sources], [field]: proposed },
      sources,
    );
  }
  // Existing manually reviewed fields stay protected; only append supported missing facts.
  for (const [field, claims, protection] of [
    ["prerequisites", checked.prerequisites, /prerequisit|requirements/i],
    ["restrictions", checked.limitations, /restriction|limitation/i],
    ["integrations", checked.integrations, /integration/i],
  ] as const) {
    if (
      !claims.length ||
      reviewed(next, protection) ||
      !isDeepStrictEqual(next[field], base[field])
    )
      continue;
    const original = next[field];
    const added = claims.filter(
      (c) => !original.some((s) => textKey(s) === textKey(c.text)),
    );
    if (!added.length) continue;
    const values = unique([
      ...original.filter(
        (s) =>
          !(
            field === "prerequisites" &&
            /^Check account, platform and regional requirements/i.test(s)
          ),
      ),
      ...added.map((c) => c.text),
    ]).slice(0, 16);
    if (isDeepStrictEqual(values, original)) continue;
    stage(
      field,
      { ...next, sources: [...next.sources], [field]: values },
      evidence(
        added.filter((c) => values.includes(c.text)).flatMap((c) => c.evidence),
        field,
      ),
    );
  }
  // Only exact existing taxonomy labels are accepted; don't invent new database enum values.
  for (const [field, claims, allowed, protection] of [
    ["capabilities", checked.capabilities, capabilities, /^capabilities$/i],
    ["deployment_options", checked.deployment, deployments, /deployment/i],
  ] as const) {
    if (
      reviewed(next, protection) ||
      !isDeepStrictEqual(next[field], base[field])
    )
      continue;
    const added = claims.filter(
      (c) =>
        (allowed as readonly string[]).includes(c.text) &&
        !(next[field] as readonly string[]).includes(c.text),
    );
    if (!added.length) continue;
    const values = unique([...next[field], ...added.map((c) => c.text)]).slice(
      0,
      field === "capabilities" ? 8 : 3,
    );
    stage(
      field,
      { ...next, sources: [...next.sources], [field]: values } as Listing,
      evidence(
        added.filter((c) => values.includes(c.text)).flatMap((c) => c.evidence),
        field,
      ),
    );
  }

  // Add documented access methods.
  // Preserve existing reviewed information.
  const researchedAccess = checked.access ?? [];

  if (
    !reviewed(next, /access.methods|access methods/i) &&
    isDeepStrictEqual(next.access_methods, base.access_methods)
  ) {
    const addedAccess = researchedAccess.filter(
      (claim) =>
        (accessMethods as readonly string[]).includes(claim.text) &&
        !(next.access_methods as readonly string[]).includes(claim.text),
    );

    if (addedAccess.length) {
      const values = unique([
        ...next.access_methods,
        ...addedAccess.map((claim) => claim.text),
      ]) as Listing["access_methods"];

      stage(
        "access_methods",
        {
          ...next,
          sources: [...next.sources],
          access_methods: values,
        },
        evidence(
          addedAccess.flatMap((claim) => claim.evidence),
          "access_methods",
        ),
      );
    }
  }

  // Establish positive API availability using
  // explicit supporting documentation.
  // Missing evidence never means API unavailable.
  const apiClaim = checked.api;

  if (
    next.api_available === null &&
    base.api_available === null &&
    !reviewed(next, /api availability|api_available/i) &&
    apiClaim
  ) {
    const apiEvidence = apiClaim.evidence.some(
      (item) =>
        /\b(?:provides|offers|exposes|supports|access|available|compatible|endpoint)\b/i.test(
          item.excerpt,
        ) &&
        /\bAPI\b/i.test(item.excerpt) &&
        !/\b(?:no API|not available|not supported|does not provide|third-party API)\b/i.test(
          item.excerpt,
        ),
    );

    if (apiEvidence) {
      stage(
        "api_available",
        {
          ...next,
          sources: [...next.sources],
          api_available: true,
        },
        evidence(apiClaim.evidence, "api_available"),
      );
    } else {
      skipped.push("api_available: insufficient explicit evidence");
    }
  }

  // Publish a source-backed getting-started guide.
  // Existing guides must never be overwritten automatically.
  const guide = checked.getting_started;

  const guideSlug = "ai-getting-started";
  const guideField = `guide:${guideSlug}`;

  if (
    guide &&
    !next.guides.some((item) => item.published) &&
    !next.guides.some((item) => item.slug === guideSlug) &&
    isDeepStrictEqual(next.guides, base.guides)
  ) {
    const claims = [
      guide.overview,
      ...guide.prerequisites,
      ...guide.steps,
      guide.verification,
    ];

    const sources = evidence(
      claims.flatMap((item) => item.evidence),
      guideField,
    );

    if (sources.length) {
      const newGuide: Listing["guides"][number] = {
        slug: guideSlug,
        title: "Getting started",
        content: guide.overview.text.trim(),
        prerequisites: guide.prerequisites.map((item) => item.text.trim()),
        steps: [
          ...guide.steps.map((item) => item.text.trim()),
          `Verify success: ${guide.verification.text.trim()}`,
        ],
        source_urls: unique(sources.map((source) => source.url)),
        published: true,
      };

      stage(
        guideField,
        {
          ...next,
          sources: [...next.sources],
          guides: [...next.guides, newGuide],
        },
        sources,
      );
    } else {
      skipped.push(guideField + ": missing fresh official evidence");
    }
  }

  // Do not replace an existing price, even an automated one, without a dedicated refresh policy.
  for (const item of checked.pricing) {
    const doc = byId.get(item.evidence.sourceId);
    if (!doc) continue;
    const price = convertPrice(next.slug, item, doc);
    if (!price) {
      skipped.push("pricing: " + item.plan + " unresolved");
      continue;
    }
    if (
      next.prices.some(
        (p) =>
          p.key === price.key ||
          (textKey(p.name) === textKey(price.name) && p.scope === price.scope),
      )
    )
      continue;
    // Conflicting observations for the same plan/billing/scope are not publishable.
    if (
      checked.pricing.some(
        (p) =>
          p !== item &&
          textKey(p.plan) === textKey(item.plan) &&
          p.scope === item.scope &&
          p.billingInterval === item.billingInterval &&
          p.annualCommitment === item.annualCommitment &&
          (p.amount !== item.amount ||
            p.usageRate !== item.usageRate ||
            p.currency !== item.currency),
      )
    ) {
      skipped.push("pricing: conflicting " + item.plan);
      continue;
    }
    const remaining = next.prices.filter(
      (p) =>
        !(
          p.key === "review" &&
          p.pricing_type === "unknown" &&
          p.scope === price.scope &&
          (price.amount !== null ||
            price.free_tier ||
            price.usage_rate !== null) &&
          !next.sources.some((s) => s.pricing_key === p.key)
        ),
    );
    stage(
      "pricing:" + price.name,
      { ...next, sources: [...next.sources], prices: [...remaining, price] },
      [
        {
          url: doc.url,
          source_type: "pricing",
          fields: ["pricing", marker],
          pricing_key: price.key,
          checked_at: doc.retrievedAt.slice(0, 10),
          verified_at: price.verified_at,
          verification_status: "verified",
          manually_verified: false,
        },
      ],
    );
  }
  return { next, fields, skipped };
}

// One-time recovery of the five descriptions already committed with explicit source markers.
export function committedDescription(base: Listing, local: Listing) {
  const newSources = local.sources.slice(base.sources.length);
  return (
    base.description !== local.description &&
    usefulDescription(local) &&
    newSources.length > 0 &&
    isDeepStrictEqual(
      local.sources.slice(0, base.sources.length),
      base.sources,
    ) &&
    newSources.every(
      (s) =>
        !s.manually_verified &&
        s.fields.includes(marker) &&
        s.fields.includes("description") &&
        !!s.checked_at &&
        fresh(s.checked_at + "T00:00:00.000Z"),
    ) &&
    same(
      { ...local, description: base.description, sources: base.sources },
      base,
    )
  );
}

async function atomic(file: string, data: unknown) {
  const temp = file + "." + randomUUID() + ".tmp";
  try {
    await writeFile(temp, JSON.stringify(data, null, 2) + "\n", {
      flag: "wx",
      mode: 0o600,
    });
    await rename(temp, file);
  } finally {
    await unlink(temp).catch(() => {});
  }
}

async function main() {
  const { values } = parseArgs({
    options: {
      apply: { type: "boolean" },
      hosted: { type: "boolean" },
      research: { type: "boolean" },
      inventory: { type: "boolean" },
      "add-missing": { type: "boolean" },
      slug: { type: "string", multiple: true },
      limit: { type: "string", default: "5" },
      baseline: { type: "string", default: "38ca600" },
    },
  });
  const limit = Number(values.limit);
  if (!Number.isInteger(limit) || limit < 1 || limit > 25)
    throw new Error("Use --limit=1..25");
  if (
    values.slug &&
    (new Set(values.slug).size !== values.slug.length ||
      values.slug.length > limit)
  )
    throw new Error("Use distinct --slug values within --limit");
  if (
    Number(!!values.inventory) +
      Number(!!values["add-missing"]) +
      Number(!!values.research) >
    1
  )
    throw new Error("Choose one operation");
  if (values.inventory && values.apply)
    throw new Error("Inventory is read-only");
  if (values["add-missing"] && !values.slug?.length)
    throw new Error("Name each missing published slug explicitly");
  if (values.research && limit > 5)
    throw new Error(
      "Paid runs are capped at five products; existing ledger limits still apply",
    );
  if (
    values.research &&
    (!values.apply || process.env.ATLAS_AGENT_ENABLED !== "1")
  )
    throw new Error(
      "Paid research requires --research --apply and ATLAS_AGENT_ENABLED=1; existing ledger limits still apply",
    );
  const envUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  let url = envUrl,
    key =
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
      "";
  if (values.hosted) {
    if (url.replace(/\/$/, "") !== "https://ivnhovoqplizvaqcfflt.supabase.co")
      throw new Error("Unexpected hosted Atlas database");
  } else {
    const status = JSON.parse(
      execFileSync("npx", ["supabase", "status", "-o", "json"], {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
      }),
    );
    url = status.API_URL;
    key = status.PUBLISHABLE_KEY || status.ANON_KEY;
    if (!/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(url))
      throw new Error("Expected disposable local Supabase");
  }
  if (!key || !process.env.ATLAS_SYNC_EMAIL || !process.env.ATLAS_SYNC_PASSWORD)
    throw new Error("Supply catalog editor email/password and publishable key");
  const opts = {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  };
  const admin = createClient(url, key, opts),
    visitor = createClient(url, key, opts);
  const login = await admin.auth.signInWithPassword({
    email: process.env.ATLAS_SYNC_EMAIL,
    password: process.env.ATLAS_SYNC_PASSWORD,
  });
  if (login.error) throw new Error("Catalog editor sign-in failed");
  try {
    const perm = await admin.rpc("atlas_admin");
    if (perm.error || perm.data !== true)
      throw new Error("Catalog editor access required");
    const initialCatalog = catalogSchema.parse(
      JSON.parse(await readFile(catalogPath, "utf8")),
    );
    if (values.inventory) {
      const remote = new Map<string, string>();
      for (let offset = 0; ; offset += 200) {
        const r = await admin
          .from("tools")
          .select("slug,status")
          .order("slug")
          .range(offset, offset + 199);
        if (r.error) throw new Error("Inventory read failed: " + r.error.code);
        for (const item of r.data) remote.set(item.slug, item.status);
        if (r.data.length < 200) break;
      }
      const published = initialCatalog.tools.filter(
        (t) => t.status === "published",
      );
      const localSlugs = new Set(published.map((t) => t.slug));
      const missing = published
        .filter((t) => !remote.has(t.slug))
        .map((t) => t.slug);
      const differentStatus = published
        .filter((t) => remote.has(t.slug) && remote.get(t.slug) !== "published")
        .map((t) => ({ slug: t.slug, status: remote.get(t.slug) }));
      console.log(
        JSON.stringify(
          {
            localPublished: published.length,
            remotePublished: [...remote.values()].filter(
              (s) => s === "published",
            ).length,
            missing,
            differentStatus,
            remoteOnly: [...remote]
              .filter(
                ([s, status]) => status === "published" && !localSlugs.has(s),
              )
              .map(([s]) => s),
          },
          null,
          2,
        ),
      );
      return;
    }
    if (values["add-missing"]) {
      const candidates = (values.slug ?? []).map((slug) => {
        const t = initialCatalog.tools.find(
          (t) => t.slug === slug && t.status === "published",
        );
        if (!t || !t.verified_at)
          throw new Error(
            "Not an existing dated published seed listing: " + slug,
          );
        return t;
      });
      for (const batch of splitCatalog(candidates)) {
        const args = { payload: batch, dry_run: true };
        const preview = await admin.rpc("publish_atlas_missing", args);
        if (
          preview.error ||
          preview.data?.created !== batch.length ||
          preview.data.conflicts?.length
        )
          throw new Error(
            "Missing listing preview failed: " +
              (preview.error?.message ?? "unexpected counts"),
          );
        console.log(
          "MISSING PREVIEW",
          preview.data,
          batch.map((t) => t.slug),
        );
        if (!values.apply) continue;
        const saved = await admin.rpc("publish_atlas_missing", {
          ...args,
          dry_run: false,
        });
        if (saved.error || saved.data?.created !== batch.length)
          throw new Error(
            "Missing listing import failed: " +
              (saved.error?.message ?? "unexpected counts"),
          );
        for (const t of batch) {
          const r = await visitor
            .from("atlas_listings")
            .select("listing")
            .eq("slug", t.slug)
            .eq("status", "published")
            .single();
          if (r.error || !same(listingSchema.parse(r.data.listing), t))
            throw new Error("Public verification failed: " + t.slug);
          console.log("PUBLIC VERIFIED NEW:", t.slug);
        }
      }
      if (!values.apply) console.log("Preview only; no catalog changes");
      return;
    }
    // Detect missing migration before spending; invalid empty request should fail validation.
    const probe = await admin.rpc("publish_atlas_research", {
      expected: [],
      payload: [],
      dry_run: true,
    });
    if (probe.error?.code !== "22023")
      throw new Error(
        "Publication RPC not ready: " +
          (probe.error?.code ?? "unexpected result") +
          "; apply the migration first",
      );
    if (values.research) {
      // Automatically choose high-gap products without a previous saved V2 response.
      // Previously researched products require explicit selection; no automatic paid retry.
      if (!values.slug?.length) {
        const existing = new Set(
          await readdir(root + "/results-v2").catch((e) => {
            if (e.code === "ENOENT") return [];
            throw e;
          }),
        );
        const chosen: string[] = [];
        for (const { tool } of selectProducts(initialCatalog.tools)) {
          if (existing.has(tool.slug + ".json")) continue;
          const r = await admin
            .from("atlas_listings")
            .select("listing")
            .eq("slug", tool.slug)
            .eq("status", "published")
            .maybeSingle();
          if (r.error)
            throw new Error(
              "Queue lookup failed: " + tool.slug + " " + r.error.code,
            );
          if (!r.data || !same(listingSchema.parse(r.data.listing), tool))
            continue;
          chosen.push(tool.slug);
          if (chosen.length === limit) break;
        }
        if (!chosen.length)
          throw new Error("No synchronized unresearched products in the queue");
        values.slug = chosen;
        console.log("Automatic research queue:", chosen);
      }
      // Do not spend on an unsynchronized or missing product; reconcile first.
      for (const slug of values.slug ?? []) {
        const local = initialCatalog.tools.find(
          (t) => t.slug === slug && t.status === "published",
        );
        const r = await admin
          .from("atlas_listings")
          .select("listing")
          .eq("slug", slug)
          .eq("status", "published")
          .maybeSingle();
        if (
          !local ||
          r.error ||
          !r.data ||
          !same(listingSchema.parse(r.data.listing), local)
        )
          throw new Error("Synchronize " + slug + " before paid research");
      }
      // Delegate all actual costs and quotas to the existing persistent agent ledger.
      const researchRun = spawnSync(
        process.execPath,
        [
          "scripts/catalog-agent.mts",
          "--run",
          `--limit=${limit}`,
          ...(values.slug ?? []).map((slug) => `--slug=${slug}`),
        ],
        {
          stdio: "inherit",
        },
      );

      if (researchRun.error) {
        throw researchRun.error;
      }

      if (researchRun.signal) {
        throw new Error(`Research interrupted by ${researchRun.signal}`);
      }

      if (researchRun.status !== 0) {
        console.warn(
          "Some research requests failed. " +
            "Continuing with available validated research. " +
            "No automatic paid retries will be made.",
        );

        process.exitCode = 1;
      }
    }
    const lockPath = "src/data/.atlas-approval.lock";
    const lock = await open(lockPath, "wx", 0o600);
    try {
      const raw = JSON.parse(await readFile(catalogPath, "utf8"));
      const catalog = catalogSchema.parse(raw);
      const baseline = catalogSchema.parse(
        JSON.parse(
          execFileSync(
            "git",
            [
              "show",
              "--end-of-options",
              `${values.baseline}:src/data/atlas.json`,
            ],
            { encoding: "utf8", maxBuffer: 20 * 1024 * 1024 },
          ),
        ),
      );
      const old = new Map(baseline.tools.map((t) => [t.slug, t]));
      const files = new Set(
        await readdir(root + "/results-v2").catch((e) => {
          if (e.code === "ENOENT") return [];
          throw e;
        }),
      );
      const jobs: {
        before: unknown;
        after: Listing;
        id: string;
        fields: string[];
      }[] = [];
      const skipped: string[] = [];
      const already: string[] = [];
      for (const slug of values.slug ?? [])
        if (
          !catalog.tools.some(
            (t) => t.slug === slug && t.status === "published",
          )
        )
          throw new Error("Unknown published product: " + slug);
      for (const local of catalog.tools) {
        if (
          local.status !== "published" ||
          (values.slug?.length && !values.slug.includes(local.slug))
        )
          continue;
        const historic = old.get(local.slug);
        const recovery = historic && committedDescription(historic, local);
        if (!recovery && !files.has(local.slug + ".json")) {
          if (values.slug?.includes(local.slug))
            skipped.push(local.slug + ": no saved V2 research");
          continue;
        }
        const remote = await admin
          .from("atlas_listings")
          .select("id,listing")
          .eq("slug", local.slug)
          .eq("status", "published")
          .maybeSingle();
        if (remote.error)
          throw new Error(
            "Database lookup failed: " + local.slug + " " + remote.error.code,
          );
        if (!remote.data) {
          skipped.push(local.slug + ": missing hosted/local record");
          continue;
        }
        const live = listingSchema.parse(remote.data.listing);
        let next = structuredClone(local);
        const fields: string[] =
          recovery && !same(live, local)
            ? ["description (committed recovery)"]
            : [];
        if (files.has(local.slug + ".json")) {
          const parsed = resultSchema.safeParse(
            JSON.parse(
              await readFile(
                root + "/results-v2/" + local.slug + ".json",
                "utf8",
              ),
            ),
          );
          if (parsed.success) {
            const base =
              parsed.data.baseDigest === digest(local)
                ? local
                : historic &&
                    (recovery || same(local, historic)) &&
                    parsed.data.baseDigest === digest(historic)
                  ? historic
                  : undefined;
            if (base) {
              try {
                const e = enrich(
                  base,
                  next,
                  parsed.data,
                  new Set([
                    ...catalog.tools
                      .filter((t) => t.slug !== local.slug)
                      .map((t) => textKey(t.description)),
                    ...jobs.map((j) => textKey(j.after.description)),
                  ]),
                );
                next = e.next;
                fields.push(...e.fields);
                skipped.push(...e.skipped.map((s) => local.slug + ": " + s));
              } catch (e) {
                skipped.push(local.slug + ": " + String(e));
              }
            } else skipped.push(local.slug + ": cached baseline stale");
          } else skipped.push(local.slug + ": invalid cached result");
        }
        if (same(live, next)) {
          if (
            fields.length ||
            recovery ||
            local.sources.some((s) => s.fields.includes(marker))
          ) {
            already.push(local.slug);
            console.log("Already synchronized:", local.slug);
          } else {
            skipped.push(local.slug + ": no new publishable fields");
          }
          if (values.hosted && values.apply && !same(local, next)) {
            const index = raw.tools.findIndex(
              (t: Listing) => t.slug === local.slug,
            );
            raw.tools[index] = next;
            catalogSchema.parse(raw);
            await atomic(catalogPath, raw);
          }
          continue;
        }
        if (
          !same(live, local) &&
          !(historic && recovery && same(live, historic))
        ) {
          skipped.push(
            local.slug + ": database differs from known local baseline",
          );
          continue;
        }
        if (!fields.length) {
          skipped.push(local.slug + ": no eligible update");
          continue;
        }
        jobs.push({
          before: remote.data.listing,
          after: next,
          id: remote.data.id,
          fields,
        });
        if (jobs.length >= limit) break;
      }
      console.table(
        jobs.map((j) => ({ slug: j.after.slug, fields: j.fields.join(", ") })),
      );
      console.log("Skipped/unresolved:", skipped);
      if (!jobs.length) {
        console.log(
          "No new publishable changes. Already synchronized:",
          already.length,
        );
        if (!already.length) process.exitCode = 1;
        return;
      }
      // Keep both expected and replacement payloads within the existing import bounds.
      const batches: (typeof jobs)[] = [];
      for (const batch of splitCatalog(jobs.map((j) => j.after))) {
        let group: typeof jobs = [];
        for (const item of batch) {
          const job = jobs.find((j) => j.after.slug === item.slug)!;
          const test = [...group, job];
          if (
            group.length &&
            Buffer.byteLength(JSON.stringify(test.map((j) => j.before))) >
              450000
          ) {
            batches.push(group);
            group = [];
          }
          if (Buffer.byteLength(JSON.stringify([job.before])) > 450000)
            throw new Error("Expected listing too large: " + item.slug);
          group.push(job);
        }
        if (group.length) batches.push(group);
      }
      const backups = root + "/publication-receipts";
      await mkdir(backups, { recursive: true, mode: 0o700 });
      const receipt = backups + "/" + randomUUID() + ".json";
      const log = {
        target: values.hosted ? "hosted" : "local",
        at: new Date().toISOString(),
        jobs,
        skipped,
        completed: [] as string[],
      };
      await atomic(receipt, log);
      const rpc = async (batch: typeof jobs, preview: boolean) => {
        const r = await admin.rpc("publish_atlas_research", {
          expected: batch.map((j) => j.before),
          payload: batch.map((j) => j.after),
          dry_run: preview,
        });
        if (
          r.error ||
          !r.data ||
          r.data.created !== 0 ||
          r.data.conflicts?.length
        )
          throw new Error(
            "Publication " +
              (preview ? "preview" : "apply") +
              " failed: " +
              (r.error?.code ?? "conflict") +
              " " +
              (r.error?.message ?? "") +
              "; receipt " +
              receipt,
          );
        console.log(preview ? "PREVIEW" : "APPLIED", r.data);
      };
      for (const batch of batches) await rpc(batch, true);
      if (!values.apply) {
        console.log("Preview only. Receipt:", receipt);
        return;
      }
      for (const batch of batches) {
        await rpc(batch, false);
        for (const j of batch) {
          const check = await visitor
            .from("atlas_listings")
            .select("id,listing")
            .eq("slug", j.after.slug)
            .eq("status", "published")
            .single();
          if (
            check.error ||
            check.data.id !== j.id ||
            !same(listingSchema.parse(check.data.listing), j.after)
          )
            throw new Error(
              "Public read verification failed: " +
                j.after.slug +
                "; see receipt " +
                receipt,
            );
          log.completed.push(j.after.slug);
          await atomic(receipt, log);
          // Disposable tests never change the canonical seed; only verified hosted writes do.
          if (values.hosted) {
            const index = raw.tools.findIndex(
              (t: Listing) => t.slug === j.after.slug,
            );
            raw.tools[index] = j.after;
            catalogSchema.parse(raw);
            await atomic(catalogPath, raw);
          }
          console.log("PUBLIC VERIFIED:", j.after.slug);
        }
      }
      console.log(
        "Completed",
        log.completed.length,
        "public updates. Receipt:",
        receipt,
      );
    } finally {
      await lock.close();
      await unlink(lockPath);
    }
  } finally {
    await admin.auth.signOut({ scope: "local" });
  }
}
if (import.meta.main) await main();
