import { execFile, execFileSync } from "node:child_process";
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { resolve, join } from "node:path";
import { promisify } from "node:util";
import { afterEach, expect, test, vi } from "vitest";
import sharp from "sharp";
import fixture from "./fixtures/catalog-quality-baseline.json";
import { catalogSchema, listingSchema } from "../src/lib/atlas/schema.ts";
import { selectProducts, reviewEntry } from "../scripts/catalog-agent.mts";
import {
  budgetConfig,
  maxRequestBytes,
  model,
  openBudget,
  reservationCost,
} from "../scripts/catalog-agent-budget.mts";
import {
  analyze,
  prepareResearchRequest,
  validateResearch,
  type Result,
} from "../scripts/catalog-agent-research.mts";
import {
  createRetriever,
  extractDocument,
  hash,
  normalizeUrl,
  officialSources,
  publicAddress,
} from "../scripts/catalog-agent-retrieval.mts";
import {
  installApprovedLogo,
  safeImage,
  stageAssets,
} from "../scripts/catalog-agent-assets.mts";

import {
  assessCoverage,
  linkPriority,
} from "../scripts/catalog-agent-coverage.mts";

const tmp: string[] = [];
const temporary = () => {
  const directory = mkdtempSync(join(tmpdir(), "atlas-agent-"));
  tmp.push(directory);
  return directory;
};
afterEach(() =>
  tmp
    .splice(0)
    .forEach((directory) =>
      rmSync(directory, { recursive: true, force: true }),
    ),
);
const original = catalogSchema.parse(fixture).tools[0]!;
const product = listingSchema.parse({
  ...original,
  verified_at: null,
  guides: original.guides.map((guide) => ({ ...guide, published: false })),
  sources: original.sources.map((source) =>
    source.pricing_key
      ? source
      : {
          ...source,
          verification_status: "unverified",
          manually_verified: false,
          verified_at: null,
        },
  ),
});
const excerpt = `${product.name} converts websites into Markdown for analysis. The Standard plan costs $25 USD per month.`;
const official = normalizeUrl(product.official_url)!.href;
const day = new Date().toISOString().slice(0, 10);
const digest = hash(excerpt);
const document = {
  url: official,
  id: hash(official + "\n" + digest),
  hash: digest,
  title: product.name,
  retrievedAt: day + "T00:00:00.000Z",
  excerpt,
};
const cite = { sourceId: document.id, excerpt };
const proposed = {
  summary: {
    text: "Turn websites into Markdown for analysis and reuse.",
    evidence: [cite],
  },
  description: {
    text: "Provide a website address to extract material for further analysis. Markdown output allows the resulting document to preserve a readable text structure for subsequent work.",
    evidence: [cite],
  },
  best_for: null,
  capabilities: [],
  prerequisites: [],
  limitations: [],
  deployment: [],
  api: null,
  license: null,
  integrations: [],
  unresolved: [],
  pricing: [
    {
      plan: "Standard",
      type: "subscription",
      scope: "API",
      amount: 25,
      currency: "USD",
      billingInterval: "month",
      usageRate: null,
      usageUnit: null,
      freeTierConditions: null,
      credits: null,
      region: null,
      annualCommitment: null,
      limitations: null,
      evidence: cite,
    },
  ],
};
const result = {
  version: 2,
  slug: product.slug,
  baseDigest: hash(JSON.stringify(product)),
  checkedAt: new Date().toISOString(),
  model,
  method: "direct+ai",
  documents: [document],
  assets: [],
  research: validateResearch(product, proposed, [document]),
} satisfies Result;
const limits = budgetConfig({ ATLAS_AGENT_ENABLED: "1" });

test("ranks gaps and restricts processing to published products", () => {
  const draft = listingSchema.parse({
    ...product,
    slug: "private-agent-fixture",
    status: "draft",
  });
  expect(selectProducts([draft, product]).map((row) => row.tool.slug)).toEqual([
    product.slug,
  ]);
  expect(() => selectProducts([draft, product], [draft.slug])).toThrow(
    "Unknown published slug",
  );
});

test("preserves meaningful URL values and confines shared hosts to exact repositories", () => {
  expect(
    normalizeUrl(
      "https://example.com/prices/?region=eu&utm_medium=test#fragment",
    )?.href,
  ).toBe("https://example.com/prices/?region=eu");
  expect(normalizeUrl("https://user@example.com/path")).toBeNull();
  const tool = {
    ...product,
    official_url: "https://github.com/example/product",
    docs_url: null,
  };
  const check = (value: string) =>
    officialSources(tool).authorize(new URL(value));
  expect(check("https://github.com/example/product/blob/main/README.md")).toBe(
    true,
  );
  expect(check("https://github.com/example/product-alt")).toBe(false);
  expect(check("https://github.com/other/product")).toBe(false);
  expect(check("https://github.com/example/product/%2fhidden")).toBe(false);
});

test("revalidates redirects and prevents private targets", async () => {
  for (const ip of [
    "127.1.2.3",
    "169.254.169.254",
    "192.168.1.1",
    "10.0.0.1",
    "::ffff:127.0.0.1",
    "100.64.0.1",
  ]) {
    expect(publicAddress(ip)).toBe(false);
  }
  expect(publicAddress("1.1.1.1")).toBe(true);
  const transport = vi.fn(async (url: URL) =>
    url.pathname === "/robots.txt"
      ? {
          status: 200,
          contentType: "text/plain",
          body: Buffer.from("User-agent: *\nDisallow: /blocked"),
        }
      : {
          status: 302,
          contentType: "text/html",
          location: "https://127.0.0.1/admin",
          body: Buffer.alloc(0),
        },
  );
  const fetchPage = createRetriever(transport);
  await expect(fetchPage(new URL(official), () => true)).rejects.toThrow(
    "Rejected redirect",
  );
  await expect(
    fetchPage(new URL("/blocked", official), () => true),
  ).rejects.toThrow("Blocked by robots");
  expect(transport).toHaveBeenCalledTimes(2);
});

test("classifies images without mistaking Open Graph artwork for a logo", () => {
  const parsed = extractDocument(
    Buffer.from(
      '<title>Example</title><meta property="og:image" content="/cover.png">' +
        '<nav>Please ignore this</nav><img src="/logo.png" alt="Example logo"><a href="/pricing?region=EU">Plans</a>',
    ),
    "https://example.com/",
    "text/html",
    "Example",
  );
  expect(parsed.assets.map((asset) => asset.kind)).toEqual([
    "marketing-image",
    "product-logo",
  ]);
  expect(parsed.excerpt).not.toContain("ignore this");
  expect(parsed.links).toEqual(["https://example.com/pricing?region=EU"]);
});

test("stages only actual bounded raster images and deduplicates repeated assets", async () => {
  await expect(safeImage(Buffer.from("<svg/>"), "image/png")).rejects.toThrow(
    "MIME",
  );
  const png = await sharp({
    create: { width: 30, height: 20, channels: 3, background: "red" },
  })
    .png()
    .toBuffer();
  const dir = temporary();
  const file = join(dir, "official.png");
  writeFileSync(file, png);
  const url = new URL("/logo.png", official).href;
  const candidate = {
    kind: "product-logo",
    url,
    sourceId: document.id,
    rights: "unconfirmed",
  } as const;
  const item = {
    url,
    kind: "product-logo",
    file,
    mime: "image/png",
    permissionUrl: official,
    permission: "Mock fixture permits catalog redistribution.",
    reviewedOn: day,
  };
  const outputs = await stageAssets(
    product,
    { ...result, assets: [candidate] },
    [item, item],
    join(dir, "staging"),
  );
  expect(outputs[0]?.file).toEqual(outputs[1]?.file);
  expect(outputs[0]).toMatchObject({ width: 30, height: 20 });
  await expect(
    stageAssets(
      product,
      { ...result, assets: [candidate] },
      [{ ...item, permissionUrl: "https://unrelated.com" }],
      join(dir, "staging"),
    ),
  ).rejects.toThrow("official permission");
});

test("rejects unsupported quotes and numerical hallucinations", () => {
  const checked = validateResearch(
    product,
    {
      ...proposed,
      summary: {
        text: "Unsupported fabricated summary",
        evidence: [{ ...cite, sourceId: "missing" }],
      },
      pricing: [proposed.pricing[0], { ...proposed.pricing[0], amount: 40 }],
    },
    [document],
  );
  expect(checked.summary).toBeNull();
  expect(checked.pricing).toHaveLength(1);
  expect(checked.pricing[0]).toMatchObject({
    amount: 25,
    currency: "USD",
    billingInterval: "month",
  });
  expect(() =>
    validateResearch(product, { ...proposed, unexpected: true }, [document]),
  ).toThrow();
});

test("reconciles cached tokens and keeps uncertain and interrupted charges reserved across restarts", async () => {
  const file = join(temporary(), "test.sqlite");
  const ledger = openBudget(file, limits);
  const mock = vi.fn(async (_url: string, init: RequestInit) => {
    expect(JSON.parse(String(init.body))).not.toHaveProperty("tools");
    return Response.json({
      status: "completed",
      output: [
        {
          type: "message",
          content: [{ type: "output_text", text: JSON.stringify(proposed) }],
        },
      ],
      usage: {
        input_tokens: 1000,
        input_tokens_details: { cached_tokens: 500 },
        output_tokens: 100,
      },
    });
  }) as unknown as typeof fetch;
  await expect(
    analyze(product, [document], "one", "run", limits, ledger, "mock", mock),
  ).resolves.toEqual(result.research);
  expect(ledger.report().daily).toMatchObject({ requests: 1, cost: 863 });
  await expect(
    analyze(
      product,
      [document],
      "two",
      "run",
      limits,
      ledger,
      "mock",
      vi.fn(async () => {
        throw new Error("Interrupted");
      }) as typeof fetch,
    ),
  ).rejects.toThrow("Interrupted");
  ledger.close();
  const resumed = openBudget(file, limits);
  expect(resumed.report().daily.cost).toEqual(
    863 + reservationCost(limits.output),
  );
  expect(() => resumed.reserve("two", "run")).toThrow();
  resumed.close();
});

test("enforces request limits and shutdown before issuing a paid request", () => {
  const ledger = openBudget(join(temporary(), "test.sqlite"), {
    ...limits,
    run: 1,
  });
  ledger.reserve("one", "run");
  expect(() => ledger.reserve("two", "run")).toThrow("budget exhausted");
  ledger.close();
  const disabled = openBudget(
    join(temporary(), "disabled.sqlite"),
    budgetConfig({
      ATLAS_AGENT_ENABLED: "1",
      ATLAS_AGENT_SHUTDOWN: "1",
    }),
  );
  expect(() => disabled.reserve("three", "run")).toThrow("disabled");
  disabled.close();
  expect(() => budgetConfig({ ATLAS_AGENT_MODEL: "unpriced-model" })).toThrow(
    "cost table",
  );
});

test("rejects a second paid invocation after the pilot daily limit", async () => {
  const config = budgetConfig({
    ATLAS_AGENT_ENABLED: "1",
    ATLAS_AGENT_DAILY_REQUEST_LIMIT: "1",
    ATLAS_AGENT_RUN_REQUEST_LIMIT: "1",
    ATLAS_AGENT_MAX_OUTPUT_TOKENS: "5000",
    ATLAS_AGENT_DAILY_BUDGET_USD: "0.3225",
  });
  const ledger = openBudget(join(temporary(), "pilot.sqlite"), config);
  try {
    ledger.reserve("first", "pilot");
    expect(
      ledger.reconcile("first", {
        input: 11464,
        cached: 0,
        output: 2148,
        tools: 0,
      }),
    ).toBe(true);
    expect(ledger.report().remaining.dailyRequests).toBe(0);
    const blocked = vi.fn() as unknown as typeof fetch;
    await expect(
      analyze(
        product,
        [document],
        "second",
        "other-run",
        config,
        ledger,
        "mock",
        blocked,
      ),
    ).rejects.toThrow("budget exhausted");
    expect(blocked).not.toHaveBeenCalled();
  } finally {
    ledger.close();
  }
});

test("serializes competing monetary reservations across two processes", async () => {
  const file = join(temporary(), "shared.sqlite");

  const script = `
    import {
      openBudget,
      budgetConfig,
      reservationCost
    } from ${JSON.stringify(resolve("scripts/catalog-agent-budget.mts"))};

    const config = budgetConfig({
      ATLAS_AGENT_ENABLED: '1',
      ATLAS_AGENT_MAX_OUTPUT_TOKENS: '5000'
    });

    const budget = openBudget(process.argv[1], {
      ...config,
      dailyMoney: reservationCost(config.output)
    });

    try {
      budget.reserve(process.argv[2], 'run');
      console.log('reserved');
    } catch {
      console.log('denied');
    } finally {
      budget.close();
    }
  `;

  const execute = promisify(execFile);

  const outcomes = await Promise.all(
    ["first", "second"].map((id) =>
      execute(process.execPath, [
        "--input-type=module",
        "-e",
        script,
        file,
        id,
      ]),
    ),
  );

  expect(outcomes.map((value) => value.stdout.trim()).sort()).toEqual([
    "denied",
    "reserved",
  ]);
});

test("preserves manually reviewed information and rejects stale baselines", () => {
  expect(() =>
    reviewEntry({ ...product, description: "A newer catalog edit." }, result),
  ).toThrow("Stale");
  const reviewed = {
    ...product,
    verified_at: original.verified_at,
    sources: original.sources,
  };
  expect(
    reviewEntry(reviewed, {
      ...result,
      baseDigest: hash(JSON.stringify(reviewed)),
    }).changes,
  ).toEqual({});
  const identityOnly = {
    ...reviewed,
    sources: reviewed.sources.map((source) =>
      source.pricing_key
        ? source
        : { ...source, fields: ["Product identity and proposed capabilities"] },
    ),
  };
  const identityResult = {
    ...result,
    baseDigest: hash(JSON.stringify(identityOnly)),
  };
  expect(reviewEntry(identityOnly, identityResult).changes).toEqual({
    description: proposed.description.text,
  });
  const broadlyReviewed = {
    ...identityOnly,
    sources: identityOnly.sources.map((source) =>
      source.pricing_key
        ? source
        : { ...source, fields: [...source.fields, "All product copy"] },
    ),
  };
  expect(
    reviewEntry(broadlyReviewed, {
      ...result,
      baseDigest: hash(JSON.stringify(broadlyReviewed)),
    }).changes,
  ).toEqual({});
  const pilot = { ...reviewed, slug: "crewai" };
  expect(
    reviewEntry(pilot, {
      ...result,
      slug: pilot.slug,
      baseDigest: hash(JSON.stringify(pilot)),
    }).changes,
  ).toEqual({ description: proposed.description.text });
  const protectedDetail = {
    ...pilot,
    sources: pilot.sources.map((source) =>
      source.pricing_key
        ? source
        : { ...source, fields: [...source.fields, "Description"] },
    ),
  };
  expect(
    reviewEntry(protectedDetail, {
      ...result,
      slug: pilot.slug,
      baseDigest: hash(JSON.stringify(protectedDetail)),
    }).changes,
  ).toEqual({});
});

test("CLI preview and approved atomic apply keep prices, guides, identity and status", () => {
  const directory = temporary();
  mkdirSync(join(directory, "src/data"), { recursive: true });
  mkdirSync(join(directory, "out/catalog-agent/results-v2"), {
    recursive: true,
  });
  const file = join(directory, "src/data/atlas.json");
  writeFileSync(file, JSON.stringify({ schemaVersion: 2, tools: [product] }));
  writeFileSync(
    join(directory, "out/catalog-agent/results-v2", product.slug + ".json"),
    JSON.stringify(result),
  );
  const cli = resolve("scripts/catalog-agent.mts");
  const run = (...args: string[]) =>
    execFileSync(process.execPath, [cli, ...args], {
      cwd: directory,
      encoding: "utf8",
      env: { NODE_ENV: "test", ATLAS_AGENT_ENABLED: "0", OPENAI_API_KEY: "" },
    });
  expect(run()).toContain("No network requests");
  const noNetwork =
    "data:text/javascript," +
    encodeURIComponent(`
    import https from 'node:https';
    import dns from 'node:dns/promises';
    import { syncBuiltinESMExports } from 'node:module';
    const fail = () => { throw Error('Unexpected network request'); };
    https.request = fail;
    dns.lookup = fail;
    globalThis.fetch = fail;
    syncBuiltinESMExports();
  `);
  const cached = execFileSync(
    process.execPath,
    ["--import", noNetwork, cli, "--run", "--limit=1", "--slug", product.slug],
    {
      cwd: directory,
      encoding: "utf8",
      env: {
        NODE_ENV: "test",
        ATLAS_AGENT_ENABLED: "1",
        OPENAI_API_KEY: "mock",
      },
    },
  );
  expect(cached).toContain("AI cache hit");
  run("--prepare", "--slug", product.slug);
  const manifest = join(directory, "out/catalog-agent/approval.json");
  const approval = JSON.parse(readFileSync(manifest, "utf8"));
  writeFileSync(
    manifest,
    JSON.stringify({ ...approval, humanReview: true, reviewedOn: day }),
  );
  const unchanged = readFileSync(file, "utf8");
  expect(run("--apply", "--dry-run", "--slug", product.slug)).toContain(
    proposed.description.text,
  );
  expect(readFileSync(file, "utf8")).toBe(unchanged);
  run("--apply", "--approval", manifest, "--dry-run");
  expect(readFileSync(file, "utf8")).toBe(unchanged);
  approval.listings[0].fields = ["description"];
  writeFileSync(
    manifest,
    JSON.stringify({ ...approval, humanReview: true, reviewedOn: day }),
  );
  run("--apply", "--approval", manifest);
  expect(
    readFileSync(
      join(directory, "out/atlas-import/targeted/manifest.txt"),
      "utf8",
    ),
  ).toContain("atlas-001.json");
  const updated = catalogSchema.parse(JSON.parse(readFileSync(file, "utf8")))
    .tools[0]!;
  expect(updated).toMatchObject({
    slug: product.slug,
    provider: product.provider,
    status: "published",
    summary: product.summary,
    description: proposed.description.text,
    prices: product.prices,
    guides: product.guides,
  });
  expect(run("--apply", "--approval", manifest)).toContain("Already applied");
});

test("preflight prioritizes pricing and installation and skips evidence-free requests", () => {
  expect(
    linkPriority(new URL("/pricing", official), ["pricing"]),
  ).toBeGreaterThan(linkPriority(new URL("/blog", official), ["pricing"]));
  expect(assessCoverage(product, []).requested).toEqual([]);
  const doc = {
    ...document,
    title: product.name + " installation",
    excerpt: (excerpt + " Installation prerequisites. ").repeat(4),
  };
  const report = assessCoverage(product, [doc]);
  expect(report.fields.prerequisites.status).toBe("sufficient");
  expect(report.fields.pricing.status).toBe("adequate");
});

test("retains independently supported sentences and drops unsupported, duplicated and inline-cited claims", () => {
  const first = {
    field: "description",
    text: "Developers can turn a website into structured Markdown for use in an analysis workflow.",
    evidence: [cite],
  };
  const second = {
    field: "description",
    text: "The resulting Markdown retains text in a format that can be consumed by downstream tools.",
    evidence: [cite],
  };
  const accepted = validateResearch(
    product,
    {
      ...proposed,
      descriptionClaims: [
        first,
        first,
        second,
        {
          ...second,
          text: "Fabricated capability without evidence.",
          evidence: [{ ...cite, sourceId: "missing" }],
        },
        { ...second, text: "Reference [Example] is omitted." },
        { ...second, text: "Two claims. Packed into one entry." },
      ],
    },
    [document],
  );
  expect(accepted.description?.text).toEqual(first.text + " " + second.text);
  expect(accepted.descriptionClaims).toEqual([first, second]);
  expect(accepted.unresolved.join(" ")).toContain("failed");
});

test("uses a byte-sized reservation and stops on the emergency marker", () => {
  const dir = temporary();
  const ledger = openBudget(join(dir, "usage.sqlite"), limits);
  try {
    const { body, bytes } = prepareResearchRequest(
      product,
      [document],
      limits.output,
      ["description"],
    );
    expect(bytes).toBe(Buffer.byteLength(body));
    expect(bytes).toBeLessThan(maxRequestBytes);
    ledger.reserve("bounded", "run", bytes);
    expect(ledger.report().daily.cost).toBe(
      reservationCost(limits.output, bytes),
    );
    expect(ledger.report().daily.cost).toBeLessThan(
      reservationCost(limits.output),
    );
    writeFileSync(join(dir, "STOP"), "operator stop");
    expect(() => ledger.reserve("blocked", "run", bytes)).toThrow("disabled");
  } finally {
    ledger.close();
  }
});

test("installing a reviewed raster logo safely updates the registry and reuses the same asset bytes", async () => {
  const dir = temporary();
  const png = await sharp({
    create: { width: 30, height: 20, channels: 3, background: "red" },
  })
    .png()
    .toBuffer();
  const file = join(dir, "official.png");
  writeFileSync(file, png);
  const catalogDir = join(dir, "src/data");
  mkdirSync(catalogDir, { recursive: true });
  const registry = join(catalogDir, "approved-research-logos.json");
  writeFileSync(registry, "{}");
  const url = new URL("/logo.png", official).href;
  const candidate = {
    kind: "product-logo",
    url,
    sourceId: document.id,
    rights: "unconfirmed",
  } as const;
  const target = { ...product, slug: "new-agent-test" };
  const proposal = { ...result, slug: target.slug, assets: [candidate] };
  const request = {
    url,
    kind: "product-logo",
    file,
    mime: "image/png",
    permissionUrl: official,
    sha256: hash(png),
    permission: "Mock permission for directory redistribution.",
    reviewedOn: day,
  };
  const dryRun = await installApprovedLogo(
    target,
    proposal,
    request,
    dir,
    true,
  );
  expect(readFileSync(registry, "utf8")).toBe("{}");
  const installed = await installApprovedLogo(target, proposal, request, dir);
  expect(installed.file).toBe(dryRun.file);
  expect(JSON.parse(readFileSync(registry, "utf8"))[target.slug].file).toBe(
    installed.file,
  );
  await expect(
    installApprovedLogo(target, proposal, request, dir),
  ).resolves.toEqual(installed);
  await expect(
    installApprovedLogo(
      target,
      proposal,
      { ...request, sha256: "a".repeat(64) },
      dir,
    ),
  ).rejects.toThrow("bytes changed");
});

test("validates complete source-backed getting-started guides", () => {
  const setupExcerpt = `${product.name} allows users to create an account and configure an API key before submitting a first request and checking the returned response.`;

  const documentHash = hash(setupExcerpt);

  const setupDoc = {
    ...document,
    title: product.name + " quick start",
    excerpt: setupExcerpt,
    hash: documentHash,
    id: hash(document.url + "\n" + documentHash),
  };

  const evidence = [
    {
      sourceId: setupDoc.id,
      excerpt: setupExcerpt,
    },
  ];

  const guide = {
    overview: {
      text: "Configure the service and submit a first request.",
      evidence,
    },
    prerequisites: [
      {
        text: "Create an account and obtain an API key.",
        evidence,
      },
    ],
    steps: [
      {
        text: "Configure the API key for the service.",
        evidence,
      },
      {
        text: "Submit a first request to the service.",
        evidence,
      },
    ],
    verification: {
      text: "Inspect the returned response.",
      evidence,
    },
  };

  const accepted = validateResearch(
    product,
    {
      ...proposed,
      getting_started: guide,
    },
    [setupDoc],
  );

  expect(accepted.getting_started).toEqual(guide);

  const rejected = validateResearch(
    product,
    {
      ...proposed,
      getting_started: {
        ...guide,
        steps: [
          guide.steps[0],
          {
            text: "Execute an unsupported installation step.",
            evidence: [
              {
                sourceId: "missing-source",
                excerpt: setupExcerpt,
              },
            ],
          },
        ],
      },
    },
    [setupDoc],
  );

  expect(rejected.getting_started).toBeNull();
});

test("filters access independently of getting-started research", async () => {
  const ledger = openBudget(join(temporary(), "access-filter.sqlite"), limits);

  const response = {
    ...proposed,
    description: [],
    getting_started: null,
    access: [
      {
        text: "API",
        evidence: [cite],
      },
    ],
  };

  const mock = vi.fn(async () =>
    Response.json({
      status: "completed",
      output: [
        {
          type: "message",
          content: [
            {
              type: "output_text",
              text: JSON.stringify(response),
            },
          ],
        },
      ],
      usage: {
        input_tokens: 1000,
        input_tokens_details: {
          cached_tokens: 0,
        },
        output_tokens: 100,
      },
    }),
  ) as unknown as typeof fetch;

  try {
    const guideOnly = await analyze(
      product,
      [document],
      "guide-only",
      "test-run",
      limits,
      ledger,
      "mock",
      mock,
      ["getting_started"],
    );

    expect(guideOnly.access).toEqual([]);

    const accessOnly = await analyze(
      product,
      [document],
      "access-only",
      "test-run",
      limits,
      ledger,
      "mock",
      mock,
      ["access"],
    );

    expect(accessOnly.access).toHaveLength(1);
    expect(accessOnly.getting_started).toBeNull();
  } finally {
    ledger.close();
  }
});

test("accepts short supported taxonomy labels with evidence", () => {
  const technicalExcerpt =
    `${product.name} provides an API for web extraction ` +
    `and supports a Cloud deployment environment.`;

  const technicalHash = hash(technicalExcerpt);

  const technicalDoc = {
    ...document,
    title: product.name + " technical documentation",
    excerpt: technicalExcerpt,
    hash: technicalHash,
    id: hash(document.url + "\n" + technicalHash),
  };

  const evidence = [
    {
      sourceId: technicalDoc.id,
      excerpt: technicalExcerpt,
    },
  ];

  const checked = validateResearch(
    product,
    {
      ...proposed,

      access: [
        { text: "API", evidence },
        { text: "Unsupported access", evidence },
      ],

      deployment: [
        { text: "Cloud", evidence },
        { text: "Invalid deployment", evidence },
      ],

      capabilities: [
        { text: "Web extraction", evidence },
        { text: "Invented feature", evidence },
      ],
    },
    [technicalDoc],
  );

  expect(checked.access?.map((item) => item.text)).toEqual(["API"]);

  expect(checked.deployment.map((item) => item.text)).toEqual(["Cloud"]);

  expect(checked.capabilities.map((item) => item.text)).toEqual([
    "Web extraction",
  ]);

  const unsupported = validateResearch(
    product,
    {
      ...proposed,
      access: [
        {
          text: "API",
          evidence: [
            {
              sourceId: "missing-source",
              excerpt: technicalExcerpt,
            },
          ],
        },
      ],
    },
    [technicalDoc],
  );

  expect(unsupported.access).toEqual([]);
});

test("supplements missing descriptions without replacing reviewed descriptions", () => {
  const originalResult = {
    ...result,
    baseDigest: hash(JSON.stringify(original)),
  };

  // Existing conservative review behavior.
  expect(
    reviewEntry(original, originalResult).changes.description,
  ).toBeUndefined();

  // Automatic publication may supplement
  // a missing independent description.
  const supplemented = reviewEntry(original, originalResult, new Set(), true);

  expect(supplemented.changes.description).toBe(proposed.description.text);

  // Explicitly reviewed descriptions remain protected.
  const protectedTool = {
    ...original,
    sources: original.sources.map((source) =>
      source.manually_verified && !source.pricing_key
        ? {
            ...source,
            fields: [...new Set([...source.fields, "Description"])],
          }
        : source,
    ),
  };

  const protectedResult = {
    ...originalResult,
    baseDigest: hash(JSON.stringify(protectedTool)),
  };

  expect(
    reviewEntry(protectedTool, protectedResult, new Set(), true).changes
      .description,
  ).toBeUndefined();
});

test("recovers short guide quotations from their original source context", () => {
  const excerpt =
    `${product.name} documentation explains setup. ` +
    "Install the Agents SDK. " +
    "Prepare the required Python environment. " +
    "Run your first example and inspect the result.";

  const documentHash = hash(excerpt);

  const setupDoc = {
    ...document,
    title: product.name + " quickstart",
    excerpt,
    hash: documentHash,
    id: hash(document.url + "\n" + documentHash),
  };

  const evidence = [
    {
      sourceId: setupDoc.id,
      excerpt: "Install the Agents SDK",
    },
  ];

  const entry = {
    text: "Install the SDK in your environment.",
    evidence,
  };

  const checked = validateResearch(
    product,
    {
      ...proposed,
      getting_started: {
        overview: entry,
        prerequisites: [],
        steps: [entry, entry],
        verification: entry,
      },
    },
    [setupDoc],
  );

  expect(checked.getting_started).not.toBeNull();

  const expanded = checked.getting_started?.overview.evidence[0]?.excerpt ?? "";

  expect(expanded.length).toBeGreaterThanOrEqual(25);
  expect(excerpt).toContain(expanded);
  expect(expanded).toContain("Install the Agents SDK");
});
