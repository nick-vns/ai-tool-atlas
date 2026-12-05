import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mkdir, writeFile, rename } from "node:fs/promises";

import { catalogSchema, listingSchema } from "../src/lib/atlas/schema.ts";

import { resultSchema, validateResearch } from "./catalog-agent-research.mts";

import { hash } from "./catalog-agent-retrieval.mts";

import { enrich, same } from "./catalog-publish.mts";

const slug = "openai-agents-sdk";
const root = "out/catalog-agent";
const file = `${root}/results-v2/${slug}.json`;

const catalog = catalogSchema.parse(
  JSON.parse(readFileSync("src/data/atlas.json", "utf8")),
);

const receiptPath =
  `${root}/publication-receipts/` + "b30e1957-a2d2-4e2a-b25a-2a3f783e9354.json";

const receipt = JSON.parse(readFileSync(receiptPath, "utf8"));

assert.equal(receipt.target, "hosted");

assert.ok(receipt.completed.includes(slug), "Publication was not completed");

const job = receipt.jobs.find(
  (item: { after: { slug: string } }) => item.after.slug === slug,
);

assert.ok(job, "Publication job not found");

assert.deepEqual(
  job.fields,
  ["access_methods"],
  "Unexpected publication fields",
);

const base = listingSchema.parse(job.before);
const published = listingSchema.parse(job.after);

const current = catalog.tools.find((tool) => tool.slug === slug);

assert.ok(base && current);
assert.equal(current.status, "published");

assert.ok(
  same(current, published),
  "Current listing differs from the completed publication",
);

const originalText = readFileSync(file, "utf8");
const saved = resultSchema.parse(JSON.parse(originalText));

const digest = (tool: typeof current) =>
  hash(JSON.stringify(listingSchema.parse(tool)));

assert.equal(saved.slug, slug);
console.table({
  savedResearch: saved.baseDigest,
  receiptBefore: digest(base),
  receiptAfter: digest(published),
  currentListing: digest(current),
});

assert.equal(
  saved.baseDigest,
  digest(base),
  "Saved research does not match the publication receipt baseline",
);

// Only allow the already-published access changes.
const previousAccess = new Set(base.access_methods);

assert.ok(
  [...previousAccess].every((access) =>
    current.access_methods.includes(access),
  ),
);

const restored = {
  ...current,
  access_methods: base.access_methods,
  sources: current.sources.filter(
    (source) =>
      !(
        !source.manually_verified &&
        source.fields.includes("access_methods") &&
        source.fields.includes("AI source checked")
      ),
  ),
};

assert.ok(same(restored, base), "Unexpected catalog changes; recovery blocked");

const validation = JSON.parse(
  readFileSync(`${root}/validation/${slug}.json`, "utf8"),
);

const rejectedGuide = validation.rejected.find(
  (item: { field: string }) => item.field === "getting_started",
)?.value;

assert.ok(rejectedGuide, "No rejected guide available");

// Recover only description and guide information.
// Do not reapply the disputed access classifications.
const research = validateResearch(
  current,
  {
    summary: null,
    description: saved.research.description,
    descriptionClaims: saved.research.descriptionClaims,
    best_for: null,
    capabilities: [],
    prerequisites: [],
    limitations: [],
    deployment: [],
    access: [],
    api: null,
    license: null,
    integrations: [],
    pricing: [],
    unresolved: [],
    getting_started: rejectedGuide,
  },
  saved.documents,
);

const recovered = resultSchema.parse({
  ...saved,
  baseDigest: digest(current),
  research,
});

const preview = enrich(
  current,
  current,
  recovered,
  new Set(
    catalog.tools
      .filter((tool) => tool.slug !== slug)
      .map((tool) =>
        tool.description
          .toLowerCase()
          .replace(/[^\p{L}\p{N}]+/gu, " ")
          .trim(),
      ),
  ),
);

console.log("Eligible fields:", preview.fields);
console.log("Skipped:", preview.skipped);
console.log("Description:", preview.next.description);
console.dir(preview.next.guides, {
  depth: null,
});

assert.ok(
  preview.fields.includes("description"),
  "Description recovery was not eligible",
);

if (!process.argv.includes("--prepare")) {
  console.log("Preview only. No research cache modified.");
  process.exit(0);
}

// Preserve the original research and its fingerprint.
const backupDir = `${root}/recovery-backups`;

await mkdir(backupDir, {
  recursive: true,
  mode: 0o700,
});

await writeFile(`${backupDir}/${slug}-${Date.now()}.json`, originalText, {
  flag: "wx",
  mode: 0o600,
});

const temporary = `${file}.recovery.tmp`;

await writeFile(temporary, JSON.stringify(recovered, null, 2), {
  flag: "wx",
  mode: 0o600,
});

await rename(temporary, file);

console.log("Recovered research prepared. No API calls or database writes.");
