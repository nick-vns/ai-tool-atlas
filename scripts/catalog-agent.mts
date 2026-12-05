import { randomUUID } from "node:crypto";
import {
  mkdir,
  open,
  readFile,
  rename,
  unlink,
  writeFile,
} from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";
import { z } from "zod";
import {
  catalogSchema,
  listingSchema,
  slug as slugSchema,
  type Listing,
} from "../src/lib/atlas/schema.ts";
import {
  assessCoverage,
  copyFields,
  linkPriority,
  textKey,
  usefulDescription,
  type ResearchField,
} from "./catalog-agent-coverage.mts";
import { writeCatalogBatches } from "./catalog-batches.mts";
import { auditCatalog, type Proposal } from "./catalog-quality.mts";
import { applyReviewedQuality } from "./catalog-quality-approval.mts";
import { materialDigest } from "./catalog-approve.mts";
import { detailDescription } from "../src/lib/atlas/display.ts";
import { logoFor, logoKind } from "../src/lib/atlas/logos.ts";
import {
  BudgetExhausted,
  DuplicateReservation,
  budgetConfig,
  maxRequestBytes,
  model,
  openBudget,
  reservationCost,
} from "./catalog-agent-budget.mts";
import {
  createRetriever,
  extractDocument,
  hash,
  normalizeUrl,
  officialSources,
} from "./catalog-agent-retrieval.mts";
import {
  ResearchConfigurationError,
  analyze,
  documentSchema,
  resultSchema,
  validateResearch,
  type Asset,
  type Evidence,
  type Result,
} from "./catalog-agent-research.mts";

const root = "out/catalog-agent";
const catalogPath = "src/data/atlas.json";
const packagePath = path.join(root, "review.json");
const ledgerPath = path.join(root, "ledger.sqlite");
const resultFile = (slug: string) =>
  path.join(root, "results-v2", slug + ".json");
const fullDigest = (tool: Listing) =>
  hash(JSON.stringify(listingSchema.parse(tool)));

export function selectProducts(tools: Listing[], slugs: string[] = []) {
  const audit = auditCatalog(tools);
  const checks = [
    audit.repeatsSummary,
    audit.placeholderText,
    audit.unknownPricing,
    audit.missingSpecificPrerequisite,
    audit.needsSpecificLimitReview,
    audit.missingBestFor,
    audit.missingDocumentation,
    audit.unknownOpenSource,
    audit.unknownApi,
  ].map((rows) => new Set(rows));
  const published = tools.filter((tool) => tool.status === "published");
  for (const slug of slugs)
    if (!published.some((tool) => tool.slug === slug))
      throw new Error(`Unknown published slug: ${slug}`);
  return published
    .map((tool) => ({
      tool,
      score:
        checks.reduce(
          (count, check) => count + Number(check.has(tool.slug)),
          0,
        ) + Number(!logoFor(tool.slug, tool.provider.name)),
    }))
    .filter(({ tool, score }) =>
      slugs.length ? slugs.includes(tool.slug) : score > 0,
    )
    .sort(
      (a, b) => b.score - a.score || a.tool.slug.localeCompare(b.tool.slug),
    );
}

async function atomic(file: string, value: unknown) {
  await mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
  const temp = file + "." + randomUUID() + ".tmp";
  try {
    await writeFile(temp, JSON.stringify(value, null, 2) + "\n", {
      flag: "wx",
      mode: 0o600,
    });
    await rename(temp, file);
  } finally {
    await unlink(temp).catch((error) => {
      if (error.code !== "ENOENT") throw error;
    });
  }
}

async function optionalJson(file: string): Promise<unknown> {
  try {
    return JSON.parse(await readFile(file, "utf8"));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

async function researchDocuments(
  tool: Listing,
  retrieve: ReturnType<typeof createRetriever>,
  age: number,
  refresh: boolean,
) {
  const { seeds, authorize } = officialSources(tool);
  const pending = [...seeds];
  const missing = Object.entries(assessCoverage(tool, []).fields)
    .filter(([, field]) => field.status !== "adequate")
    .map(([field]) => field as ResearchField);
  const seen = new Set<string>();
  const uniqueContent = new Set<string>();
  const docs = new Map<string, Evidence>();
  const assets = new Map<string, Asset>();
  const failures: { url: string; reason: string }[] = [];
  let hits = 0;
  while (pending.length && seen.size < (tool.slug === "crewai" ? 9 : 6)) {
    const url = pending.shift()!;
    if (seen.has(url.href) || !authorize(url)) continue;
    seen.add(url.href);
    try {
      const cache = path.join(root, "pages", hash(url.href) + ".json");
      const saved = z
        .object({
          doc: documentSchema,
          links: z.array(z.string()),
          assets: z.array(
            z.object({
              url: z.string(),
              kind: z.enum([
                "favicon",
                "marketing-image",
                "brand-kit",
                "product-logo",
                "screenshot",
              ]),
            }),
          ),
        })
        .safeParse(await optionalJson(cache));
      let page;
      if (
        !refresh &&
        saved.success &&
        Date.now() - Date.parse(saved.data.doc.retrievedAt) < age &&
        authorize(new URL(saved.data.doc.url))
      ) {
        page = saved.data;
        hits++;
      } else {
        const response = await retrieve(url, authorize);
        const { title, excerpt, links, assets } = extractDocument(
          response.body,
          response.url,
          response.contentType,
          tool.name,
        );
        const digest = hash(response.body);
        page = {
          doc: {
            id: hash(response.url + "\n" + digest),
            url: response.url,
            hash: digest,
            retrievedAt: new Date().toISOString(),
            title,
            excerpt,
          },
          links,
          assets,
        };
        await atomic(cache, page);
      }
      const content = hash(page.doc.excerpt);
      if (page.doc.excerpt.length >= 80 && !uniqueContent.has(content)) {
        docs.set(page.doc.id, page.doc);
        uniqueContent.add(content);
      }
      for (const asset of page.assets) {
        if (assets.size >= 50) break;
        assets.set(asset.kind + ":" + asset.url, {
          ...asset,
          rights: "unconfirmed",
          sourceId: page.doc.id,
        });
      }
      pending.push(
        ...page.links.flatMap((link) => {
          const next = normalizeUrl(link);
          return next && authorize(next) ? [next] : [];
        }),
      );
      pending.sort(
        (a, b) => linkPriority(b, missing) - linkPriority(a, missing),
      );
    } catch (error) {
      failures.push({
        url: url.href,
        reason: error instanceof Error ? error.message : "Retrieval failed",
      });
    }
  }
  return {
    documents: [...docs.values()],
    assets: [...assets.values()],
    hits,
    failures,
  };
}

export function reviewEntry(
  tool: Listing,
  result: Result,
  otherDescriptions = new Set<string>(),
  allowDescriptionSupplement = false,
) {
  if (
    tool.status !== "published" ||
    result.slug !== tool.slug ||
    result.baseDigest !== fullDigest(tool)
  ) {
    throw new Error(`Stale or ineligible research for ${tool.slug}`);
  }
  const research = validateResearch(tool, result.research, result.documents);
  const editorialNotes: string[] = [];
  if (research.description && research.descriptionClaims) {
    const statements = research.descriptionClaims.filter(
      (claim) =>
        !/\bpresents itself as\b|\bpricing page (?:shows|lists)\b/i.test(
          claim.text,
        ),
    );
    if (statements.length !== research.descriptionClaims.length) {
      editorialNotes.push(
        "Marketing or pricing sentences excluded from catalog description; inspect the original result.",
      );
      if (statements.length >= 2) {
        research.description = {
          text: statements.map((claim) => claim.text.trim()).join(" "),
          evidence: statements.flatMap((claim) => claim.evidence),
        };
      } else research.description = null;
    }
  }
  const changes: Proposal["changes"] = {};
  const sourceByField: Partial<Record<(typeof copyFields)[number], string[]>> =
    {};
  const rejected: string[] = [...editorialNotes];
  const existingReviewed =
    tool.verified_at ||
    tool.sources.some(
      (source) => source.manually_verified && !source.pricing_key,
    );
  for (const field of copyFields) {
    const claim = research[field];
    if (!claim || claim.text.trim() === tool[field]) continue;
    const reviewedFields = tool.sources
      .filter((source) => source.manually_verified && !source.pricing_key)
      .flatMap((source) => source.fields);
    const identityOnly =
      reviewedFields.length > 0 &&
      reviewedFields.every((label) =>
        /^product identity and proposed capabilities$/i.test(label),
      );
    const crewPilotEvidence =
      tool.slug === "crewai" &&
      reviewedFields.every((label) =>
        /^(summary|capabilities|prerequisites|restrictions|deployment|api availability)$/i.test(
          label,
        ),
      );
    const independentlyReviewedFields =
      reviewedFields.length > 0 &&
      reviewedFields.every((label) =>
        /^(summary|capabilities|prerequisites|restrictions|deployment|api availability|open source|license|access methods|product identity and proposed capabilities)$/i.test(
          label.trim(),
        ),
      );

    const emptyDetail =
      field === "description" &&
      (identityOnly ||
        crewPilotEvidence ||
        (allowDescriptionSupplement && independentlyReviewedFields)) &&
      !detailDescription(tool.summary, tool.description, tool.restrictions);
    if (
      field === "description" &&
      (usefulDescription(tool) ||
        !usefulDescription(tool, claim.text) ||
        otherDescriptions.has(textKey(claim.text)))
    ) {
      rejected.push(
        "description: existing detail is useful or replacement is inadequate or duplicated",
      );
      continue;
    }
    if (existingReviewed && !emptyDetail)
      rejected.push(`${field}: existing manual review protected`);
    else {
      changes[field] = claim.text.trim();
      sourceByField[field] = [
        ...new Set(claim.evidence.map((entry) => entry.sourceId)),
      ];
    }
  }
  const combined = listingSchema.parse({ ...tool, ...changes });
  if (
    (changes.summary || changes.description) &&
    combined.description
      .toLowerCase()
      .startsWith(combined.summary.toLowerCase())
  ) {
    delete changes.summary;
    delete changes.description;
    delete sourceByField.summary;
    delete sourceByField.description;
    rejected.push("Summary and description repeat");
  }
  return {
    slug: tool.slug,
    baseDigest: materialDigest(tool),
    fullDigest: result.baseDigest,
    changes,
    before: Object.fromEntries(
      Object.keys(changes).map((key) => [key, tool[key as keyof Listing]]),
    ),
    current: {
      summary: tool.summary,
      description: tool.description,
      best_for: tool.best_for,
    },
    proposed: {
      summary: research.summary,
      description: research.description,
      best_for: research.best_for,
      statements: research.descriptionClaims,
    },
    sources: result.documents.map(({ id, url, title, retrievedAt }) => ({
      id,
      url,
      title,
      retrievedAt,
    })),
    evidenceByField: Object.fromEntries(
      Object.entries(sourceByField).map(([field, ids]) => [
        field,
        result.documents
          .filter((doc) => ids.includes(doc.id))
          .map((doc) => ({
            url: doc.url,
            checkedOn: doc.retrievedAt.slice(0, 10),
          })),
      ]),
    ),
    evidence: result.documents
      .filter((doc) =>
        Object.values(sourceByField).some((ids) => ids.includes(doc.id)),
      )
      .map((doc) => ({
        url: doc.url,
        checkedOn: doc.retrievedAt.slice(0, 10),
      })),
    pricing: research.pricing.map((price) => {
      const source = result.documents.find(
        (doc) => doc.id === price.evidence.sourceId,
      )!;
      return {
        ...price,
        source: source.url,
        checkedOn: source.retrievedAt.slice(0, 10),
      };
    }),
    assets: result.assets.filter((asset) =>
      result.documents.some((doc) => doc.id === asset.sourceId),
    ),
    observations: {
      capabilities: research.capabilities,
      prerequisites: research.prerequisites,
      limitations: research.limitations,
      deployment: research.deployment,
      integrations: research.integrations,
      api: research.api,
      license: research.license,
    },
    unresolved: research.unresolved,
    rejected,
  };
}

const knownDescriptions = (tools: Listing[], slug: string) =>
  new Set(
    tools
      .filter((tool) => tool.slug !== slug)
      .map((tool) => textKey(tool.description)),
  );

async function buildReport(tools: Listing[]) {
  const entries: ReturnType<typeof reviewEntry>[] = [];
  const rejected: string[] = [];
  for (const tool of tools) {
    const parsed = resultSchema.safeParse(
      await optionalJson(resultFile(tool.slug)),
    );
    if (!parsed.success) continue;
    try {
      entries.push(
        reviewEntry(tool, parsed.data, knownDescriptions(tools, tool.slug)),
      );
    } catch {
      rejected.push(tool.slug);
    }
  }
  return { entries, rejected };
}

const approvalSchema = z.strictObject({
  humanReview: z.literal(true),
  reviewedOn: z.iso.date(),
  packageDigest: z.string(),
  listings: z
    .array(
      z.strictObject({
        slug: slugSchema,
        includePricing: z.literal(false),
        fields: z.array(z.enum(copyFields)).min(1).max(3).optional(),
      }),
    )
    .min(1)
    .max(40),
});

async function main() {
  const { values } = parseArgs({
    options: {
      limit: { type: "string", default: "3" },
      slug: { type: "string", multiple: true },
      run: { type: "boolean" },
      retrieve: { type: "boolean" },
      audit: { type: "boolean" },
      report: { type: "boolean" },
      budget: { type: "boolean" },
      prepare: { type: "boolean" },
      apply: { type: "boolean" },
      approval: { type: "string" },
      "dry-run": { type: "boolean" },
      "auto-apply": { type: "boolean" },
      "retry-incomplete": { type: "boolean" },
      "asset-manifest": { type: "string" },
      "install-logo": { type: "boolean" },
      "asset-coverage": { type: "boolean" },
    },
  });
  const actions = [
    values.run,
    values.retrieve,
    values.audit,
    values.report,
    values.budget,
    values.prepare,
    values.apply,
    values["auto-apply"],
    values["asset-manifest"],
    values["asset-coverage"],
  ].filter(Boolean);
  if (actions.length > 1) throw new Error("Select one action");
  const canonical = await readFile(catalogPath, "utf8");
  const raw = JSON.parse(canonical);
  const catalog = catalogSchema.parse(raw);
  const selected = selectProducts(catalog.tools, values.slug);
  const limit = Number(values.limit);
  if (!Number.isInteger(limit) || limit < 1 || limit > 25)
    throw new Error("Limit must be from 1 to 25");
  if (values["install-logo"] && !values["asset-manifest"])
    throw new Error("Provide an approved asset manifest");
  if (values["asset-coverage"]) {
    const stats = { product: 0, provider: 0, approved: 0, initials: 0 };
    for (const tool of catalog.tools.filter(
      (tool) => tool.status === "published",
    ))
      stats[logoKind(tool.slug, tool.provider.name)]++;
    const candidates = z.object({
      assets: z.array(z.object({ url: z.url(), kind: z.string() })).max(50),
    });
    const discovered = await Promise.all(
      catalog.tools
        .filter((tool) => tool.status === "published")
        .map(async (tool) => {
          const saved = candidates.safeParse(
            await optionalJson(
              path.join(root, "retrieval", tool.slug + ".json"),
            ),
          );
          const result = candidates.safeParse(
            await optionalJson(resultFile(tool.slug)),
          );
          return [
            ...(saved.success ? saved.data.assets : []),
            ...(result.success ? result.data.assets : []),
          ];
        }),
    );
    const urls = new Set(
      discovered.flatMap((assets) => assets.map((asset) => asset.url)),
    );
    const pending = new Set(
      discovered.flatMap((assets) =>
        assets
          .filter(
            (asset) =>
              asset.kind === "product-logo" ||
              asset.kind === "favicon" ||
              asset.kind === "brand-kit",
          )
          .map((asset) => asset.url),
      ),
    );
    console.log({
      ...stats,
      candidates: urls.size,
      awaitingPermission: pending.size,
      nonLogoObservations: [...urls].filter((url) => !pending.has(url)).length,
    });
    return;
  }
  if (values["asset-manifest"]) {
    if (values.slug?.length !== 1 || !selected[0])
      throw new Error("Provide one published --slug for asset staging");
    const tool = selected[0].tool;
    const result = resultSchema.parse(
      await optionalJson(resultFile(tool.slug)),
    );
    if (result.baseDigest !== fullDigest(tool) || result.slug !== tool.slug)
      throw new Error("Stale asset research");
    const { stageAssets, installApprovedLogo } =
      await import("./catalog-agent-assets.mts");
    if (values["install-logo"]) {
      const approved = z
        .strictObject({
          humanReview: z.literal(true),
          baseDigest: z.string(),
          asset: z.unknown(),
        })
        .parse(await optionalJson(values["asset-manifest"]));
      if (approved.baseDigest !== result.baseDigest)
        throw new Error("Asset approval baseline changed");
      console.log(
        await installApprovedLogo(
          tool,
          result,
          approved.asset,
          process.cwd(),
          !!values["dry-run"],
        ),
      );
      return;
    }
    const outputs = await stageAssets(
      tool,
      result,
      await optionalJson(values["asset-manifest"]),
      path.join(root, "assets"),
    );
    await atomic(path.join(root, "assets", tool.slug + ".json"), outputs);
    console.table(
      outputs.map(({ file, kind, width, height }) => ({
        file,
        kind,
        width,
        height,
      })),
    );
    return;
  }
  if (values.audit) {
    console.log(
      JSON.stringify(
        Object.fromEntries(
          Object.entries(auditCatalog(catalog.tools)).map(([key, rows]) => [
            key,
            rows.length,
          ]),
        ),
        null,
        2,
      ),
    );
    return;
  }
  if (values.report || values.prepare) {
    const report = await buildReport(catalog.tools);
    const digest = hash(JSON.stringify(report));
    if (values.prepare) {
      const slugs = values.slug ?? [];
      if (
        !slugs.length ||
        slugs.length > 40 ||
        new Set(slugs).size !== slugs.length ||
        slugs.some(
          (slug) =>
            !report.entries.some(
              (entry) =>
                entry.slug === slug && Object.keys(entry.changes).length,
            ),
        )
      ) {
        throw new Error("Name 1–40 distinct eligible slugs with --slug");
      }
      await atomic(path.join(root, "approval.json"), {
        humanReview: false,
        reviewedOn: null,
        packageDigest: digest,
        listings: slugs.map((slug) => ({
          slug,
          includePricing: false,
          fields: Object.keys(
            report.entries.find((entry) => entry.slug === slug)!.changes,
          ),
        })),
      });
    }
    await atomic(packagePath, report);
    console.log({
      report: packagePath,
      digest,
      results: report.entries.length,
      rejected: report.rejected,
      eligible: report.entries.filter(
        (entry) => Object.keys(entry.changes).length,
      ).length,
      prices: report.entries.reduce((n, entry) => n + entry.pricing.length, 0),
      assets: report.entries.reduce((n, entry) => n + entry.assets.length, 0),
    });
    return;
  }

  if (values["auto-apply"]) {
    const report = await buildReport(catalog.tools);

    const candidates = report.entries
      .filter(
        (entry) =>
          (!values.slug?.length || values.slug.includes(entry.slug)) &&
          typeof entry.changes.description === "string",
      )
      .slice(0, limit);

    const updated = new Map<string, Listing>();

    for (const entry of candidates) {
      const tool = catalog.tools.find((item) => item.slug === entry.slug);

      if (!tool || tool.status !== "published") continue;

      if (fullDigest(tool) !== entry.fullDigest) {
        console.warn("Stale research:", entry.slug);
        continue;
      }

      const description = entry.changes.description;

      if (typeof description !== "string") continue;

      const evidence = entry.evidenceByField.description ?? [];

      if (!evidence.length) {
        console.warn("Missing evidence:", entry.slug);
        continue;
      }

      const duplicate = catalog.tools.some(
        (other) =>
          other.slug !== tool.slug &&
          textKey(updated.get(other.slug)?.description ?? other.description) ===
            textKey(description),
      );

      if (duplicate) {
        console.warn("Duplicate description:", entry.slug);
        continue;
      }

      const sources: Listing["sources"] = evidence.map((item) => ({
        url: item.url,
        source_type: "documentation",
        fields: ["description", "AI source checked"],
        pricing_key: null,
        checked_at: item.checkedOn,
        verified_at: null,
        verification_status: "unverified",
        manually_verified: false,
      }));

      const candidate = listingSchema.safeParse({
        ...tool,
        description,
        sources: [...tool.sources, ...sources],
      });

      if (!candidate.success) {
        console.warn(
          "Catalog validation rejected:",
          entry.slug,
          candidate.error.issues,
        );
        continue;
      }

      updated.set(tool.slug, candidate.data);

      console.log("\nPRODUCT:", tool.name);
      console.log("BEFORE:", tool.description);
      console.log("AFTER:", description);
      console.log("Evidence sources:", sources.length);
      console.log("Status: AI source checked");
    }

    console.log("\nEligible updates:", updated.size);

    if (values["dry-run"]) {
      console.log("Dry run. Catalog unchanged.");
      return;
    }

    if (!updated.size) {
      console.log("No eligible updates.");
      return;
    }

    const merged = {
      ...raw,
      tools: raw.tools.map((tool: Listing) => updated.get(tool.slug) ?? tool),
    };

    catalogSchema.parse(merged);

    const lockPath = "src/data/.atlas-approval.lock";
    const lock = await open(lockPath, "wx", 0o600);

    try {
      if ((await readFile(catalogPath, "utf8")) !== canonical) {
        throw new Error("Catalog changed concurrently");
      }

      const backup = path.join(root, "backups", `atlas-${randomUUID()}.json`);

      await atomic(backup, raw);

      await writeCatalogBatches(
        [...updated.values()],
        "out/atlas-import/targeted",
      );

      await atomic(catalogPath, merged);

      console.log("Backup:", backup);
      console.log("Updated products:", updated.size);
      console.log("Local catalog updated automatically.");
      console.log("No paid API requests made.");
    } finally {
      await lock.close();
      await unlink(lockPath);
    }

    return;
  }

  if (values.apply) {
    if (values["dry-run"] && !values.approval) {
      const report = await buildReport(catalog.tools);
      console.log(
        JSON.stringify(
          report.entries
            .filter(
              (entry) =>
                (!values.slug?.length || values.slug.includes(entry.slug)) &&
                Object.keys(entry.changes).length,
            )
            .map(({ slug, before, changes, rejected }) => ({
              slug,
              before,
              after: changes,
              rejected,
            })),
          null,
          2,
        ),
      );
      return;
    }
    if (!values.approval)
      throw new Error("Provide an explicit human-reviewed --approval file");
    const signed = approvalSchema.parse(await optionalJson(values.approval));
    const savedPackage = await optionalJson(packagePath);
    const report = z
      .object({
        entries: z.array(
          z
            .object({
              slug: slugSchema,
              fullDigest: z.string(),
              baseDigest: z.string(),
              changes: z.record(z.string(), z.unknown()),
              evidence: z.array(
                z.object({ url: z.string(), checkedOn: z.iso.date() }),
              ),
            })
            .passthrough(),
        ),
      })
      .passthrough()
      .parse(savedPackage);
    if (signed.packageDigest !== hash(JSON.stringify(savedPackage)))
      throw new Error("Review package changed");
    const entries = report.entries.filter((entry) =>
      signed.listings.some((selection) => selection.slug === entry.slug),
    );
    if (
      entries.length !== signed.listings.length ||
      new Set(entries.map((entry) => entry.slug)).size !== entries.length
    ) {
      throw new Error("Invalid approval selection");
    }
    const selectedEntries = entries.map((entry) => {
      const selection = signed.listings.find((row) => row.slug === entry.slug)!;
      const fields = selection.fields ?? Object.keys(entry.changes);
      if (
        new Set(fields).size !== fields.length ||
        fields.some((field) => !Object.hasOwn(entry.changes, field))
      ) {
        throw new Error(`Invalid field selection for ${entry.slug}`);
      }
      const fieldEvidence = z
        .record(
          z.string(),
          z.array(z.object({ url: z.string(), checkedOn: z.iso.date() })),
        )
        .optional()
        .parse(entry.evidenceByField);
      const evidence = fieldEvidence
        ? entry.evidence.filter((source) =>
            fields.some((field) =>
              fieldEvidence[field]?.some(
                (item) =>
                  item.url === source.url &&
                  item.checkedOn === source.checkedOn,
              ),
            ),
          )
        : entry.evidence;
      return {
        ...entry,
        changes: Object.fromEntries(
          fields.map((field) => [field, entry.changes[field]]),
        ),
        evidence,
      };
    });
    const pending = selectedEntries.filter((entry) => {
      const tool = catalog.tools.find((tool) => tool.slug === entry.slug);
      if (
        !tool ||
        tool.status !== "published" ||
        !Object.keys(entry.changes).length
      )
        throw new Error(`Invalid target ${entry.slug}`);
      if (fullDigest(tool) === entry.fullDigest) return true;
      if (
        tool.verified_at === signed.reviewedOn &&
        Object.entries(entry.changes).every(
          ([field, value]) => tool[field as keyof Listing] === value,
        ) &&
        entry.evidence.every((evidence) =>
          tool.sources.some(
            (source) =>
              source.url === evidence.url &&
              source.manually_verified &&
              source.verified_at === signed.reviewedOn &&
              source.fields.includes("Reviewed listing changes"),
          ),
        )
      )
        return false;
      throw new Error(`Stale research for ${entry.slug}`);
    });
    if (!pending.length) {
      console.log("Already applied");
      return;
    }
    for (const entry of pending) {
      const tool = catalog.tools.find((item) => item.slug === entry.slug)!;
      const result = resultSchema.parse(
        await optionalJson(resultFile(entry.slug)),
      );
      const fresh = reviewEntry(
        tool,
        result,
        knownDescriptions(catalog.tools, tool.slug),
      );
      const fields = Object.keys(entry.changes);
      const freshEvidence = fresh.evidence.filter((source) =>
        fields.some((field) =>
          fresh.evidenceByField[field]?.some(
            (item) =>
              item.url === source.url && item.checkedOn === source.checkedOn,
          ),
        ),
      );
      if (
        fields.some(
          (field) =>
            fresh.changes[field as keyof Proposal["changes"]] !==
            entry.changes[field],
        ) ||
        JSON.stringify(freshEvidence) !== JSON.stringify(entry.evidence)
      )
        throw new Error(`Research changed for ${entry.slug}`);
    }
    const next = applyReviewedQuality(
      catalog.tools,
      pending as (Proposal & {
        evidence: { url: string; checkedOn: string }[];
      })[],
      signed.packageDigest,
      {
        ...signed,
        listings: signed.listings
          .filter((row) => pending.some((entry) => entry.slug === row.slug))
          .map(({ slug, includePricing }) => ({ slug, includePricing })),
      },
    );
    for (const entry of pending.filter((item) =>
      Object.hasOwn(item.changes, "description"),
    )) {
      const approved = next.tools.find((tool) => tool.slug === entry.slug)!;
      if (
        knownDescriptions(next.tools, entry.slug).has(
          textKey(approved.description),
        )
      ) {
        throw new Error(`Duplicate approved description for ${entry.slug}`);
      }
    }
    console.table(
      pending.map((entry) => ({
        slug: entry.slug,
        changed: Object.keys(entry.changes).join(", "),
      })),
    );
    if (values["dry-run"]) return;
    const originals = new Map(
      raw.tools.map((tool: Listing) => [tool.slug, tool]),
    );
    const merged = {
      ...raw,
      tools: next.tools.map((tool) =>
        pending.some((entry) => entry.slug === tool.slug)
          ? tool
          : originals.get(tool.slug),
      ),
    };
    const lockPath = "src/data/.atlas-approval.lock";
    const lock = await open(lockPath, "wx");
    try {
      if ((await readFile(catalogPath, "utf8")) !== canonical)
        throw new Error("Catalog changed concurrently");
      const approvedTools = next.tools.filter((tool) =>
        pending.some((entry) => entry.slug === tool.slug),
      );
      await writeCatalogBatches(approvedTools, "out/atlas-import/targeted");
      await atomic(catalogPath, merged);
    } finally {
      await lock.close();
      await unlink(lockPath);
    }
    return;
  }

  if (!values.run && !values.retrieve && !values.budget) {
    const chosen = selected.slice(0, limit);
    const output = budgetConfig({
      ATLAS_AGENT_MAX_OUTPUT_TOKENS: process.env.ATLAS_AGENT_MAX_OUTPUT_TOKENS,
    }).output;
    console.table(
      await Promise.all(
        chosen.map(async ({ tool, score }) => {
          const preflight = (await optionalJson(
            path.join(root, "preflight", tool.slug + ".json"),
          )) as { requested?: string[] } | null;
          return {
            slug: tool.slug,
            score,
            evidence: preflight?.requested?.join(", ") ?? "retrieve first",
          };
        }),
      ),
    );
    console.log(
      "Batch maximum estimated reservation (micro-USD):",
      chosen.length * reservationCost(output, maxRequestBytes),
    );
    console.log("Preview only. No network requests.");
    return;
  }
  const config = budgetConfig();
  if (values.budget) {
    const ledger = openBudget(ledgerPath, config);
    try {
      console.log("Amounts in micro-USD", ledger.report());
    } finally {
      ledger.close();
    }
    return;
  }
  if (values.run && (!config.enabled || !process.env.OPENAI_API_KEY))
    throw new Error("Paid research is disabled or OPENAI_API_KEY is missing");
  if (values.run && config.fallback)
    throw new Error(
      "Paid web search is unavailable without a reliable cost bound",
    );
  if (values.run && limit > config.run)
    throw new Error("Requested limit exceeds run allowance");
  const expiry = Number(process.env.ATLAS_AGENT_CACHE_DAYS ?? 30);
  if (!Number.isInteger(expiry) || expiry < 1 || expiry > 90)
    throw new Error("Invalid ATLAS_AGENT_CACHE_DAYS");
  const age = expiry * 86_400_000;
  const queue: Listing[] = [];
  for (const { tool } of selected) {
    if (!values.slug?.length && !values["retry-incomplete"]) {
      const failure = z
        .object({ at: z.iso.datetime() })
        .safeParse(
          await optionalJson(path.join(root, "failures", tool.slug + ".json")),
        );
      if (
        failure.success &&
        Date.now() - Date.parse(failure.data.at) < 12 * 60 * 60 * 1000
      )
        continue;
    }
    const cached = resultSchema.safeParse(
      await optionalJson(resultFile(tool.slug)),
    );
    const hit =
      cached.success &&
      cached.data.baseDigest === fullDigest(tool) &&
      Date.now() - Date.parse(cached.data.checkedAt) < age;
    if (
      values.run &&
      hit &&
      (!values["retry-incomplete"] ||
        (cached.data.research.description &&
          cached.data.research.pricing.length &&
          !cached.data.research.unresolved.length))
    ) {
      console.log(`${tool.slug}: AI cache hit`);
      continue;
    }
    queue.push(tool);
    if (queue.length === limit) break;
  }

  if (values.run)
    console.log(
      "Batch maximum estimated reservation (micro-USD):",
      queue.length * reservationCost(config.output, maxRequestBytes),
    );
  const retrieve = createRetriever();
  const ledger = values.run ? openBudget(ledgerPath, config) : null;
  const run = randomUUID();
  let stopped = false;
  try {
    async function worker() {
      for (let tool = queue.shift(); tool && !stopped; tool = queue.shift()) {
        const slug = tool.slug;
        try {
          const collected = await researchDocuments(
            tool,
            retrieve,
            age,
            !!values["retry-incomplete"],
          );
          await atomic(path.join(root, "retrieval", slug + ".json"), collected);
          const preflight = assessCoverage(
            tool,
            collected.documents,
            collected.assets,
          );
          await atomic(path.join(root, "preflight", slug + ".json"), {
            slug,
            baseDigest: fullDigest(tool),
            ...preflight,
            failures: collected.failures,
          });
          console.log(
            `${slug}: ${collected.documents.length} evidence pages, ${collected.hits} cache hits, ${collected.assets.length} assets, ${collected.failures.length} retrieval failures`,
          );
          if (!values.run || !ledger) continue;
          if (stopped) continue;
          if (!preflight.requested.length) {
            console.log(
              `${slug}: skipped paid request because no missing field has sufficient evidence`,
            );
            continue;
          }
          const baseline = fullDigest(tool);
          const evidenceDigest = hash(
            JSON.stringify([
              model,
              baseline,
              "v28",
              config.output,
              [...preflight.requested].sort(),
              ...collected.documents.map((doc) => doc.id).sort(),
            ]),
          );
          const research = await analyze(
            tool,
            collected.documents,
            slug + ":" + evidenceDigest,
            run,
            config,
            ledger,
            process.env.OPENAI_API_KEY!,
            fetch,
            preflight.requested,
            (stats) =>
              atomic(path.join(root, "validation", slug + ".json"), {
                at: new Date().toISOString(),
                ...stats,
              }),
          );
          await atomic(
            resultFile(slug),
            resultSchema.parse({
              version: 2,
              slug,
              baseDigest: baseline,
              model,
              checkedAt: new Date().toISOString(),
              method: "direct+ai",
              documents: collected.documents,
              assets: collected.assets,
              research,
            }),
          );
          console.log(`\nRESEARCH COMPLETE: ${slug}`);

          console.table({
            description: research.description ? "Collected" : "Unresolved",

            bestFor: research.best_for ? "Collected" : "Unresolved",

            pricingPlans: research.pricing.length,
            capabilities: research.capabilities.length,
            prerequisites: research.prerequisites.length,
            limitations: research.limitations.length,
            integrations: research.integrations.length,
            deployment: research.deployment.length,

            accessMethods: research.access?.length ?? 0,

            api: research.api ? "Evidence collected" : "Unresolved",

            license: research.license ? "Evidence collected" : "Unresolved",

            setupGuide: research.getting_started ? "Collected" : "Unresolved",

            unresolvedItems: research.unresolved.length,
          });

          console.log("Requested fields:", preflight.requested);

          if (research.unresolved.length) {
            console.log("Unresolved research:", research.unresolved);
          }
        } catch (error) {
          if (error instanceof DuplicateReservation) {
            console.log(`${slug}: identical request already reserved`);
            continue;
          }
          if (
            error instanceof BudgetExhausted ||
            error instanceof ResearchConfigurationError
          )
            stopped = true;
          const reason =
            error instanceof Error ? error.message : "Unknown research error";
          await atomic(path.join(root, "failures", slug + ".json"), {
            at: new Date().toISOString(),
            reason,
          });
          console.error(`${slug}: ${reason}`);
          process.exitCode = 1;
        }
      }
    }
    await Promise.all(Array.from({ length: config.workers }, () => worker()));
    if (ledger) console.log("Budget usage (micro-USD)", ledger.report());
  } finally {
    ledger?.close();
  }
}

if (import.meta.main) await main();
