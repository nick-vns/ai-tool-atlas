import { expect, it } from "vitest";
import seed from "./fixtures/catalog-quality-baseline.json";
import proposalFile from "../docs/catalog-quality/proposals.json";
import coverage from "../docs/catalog-quality/coverage.json";
import { catalogSchema } from "@/lib/atlas/schema";
import { applyReviewedQuality } from "../scripts/catalog-quality-approval.mts";

it("requires an explicit dated, package-bound approval and preserves reviewed siblings", () => {
  const tools = catalogSchema.parse(seed).tools;
  const slug = "tavily";
  const proposed = {
    ...proposalFile.proposals.find((p) => p.slug === slug)!,
    rates: coverage.rates.tavily,
  };
  const packageDigest = "a".repeat(64);
  const reviewedOn = proposed.rates[0]!.source.checkedOn;
  const manifest = {
    humanReview: false,
    reviewedOn,
    packageDigest,
    listings: [{ slug, includePricing: true }],
  };
  expect(() =>
    applyReviewedQuality(tools, [], packageDigest, manifest),
  ).toThrow();
  const entries = [proposed] as Parameters<typeof applyReviewedQuality>[1];
  expect(() =>
    applyReviewedQuality(tools, entries, "b".repeat(64), {
      ...manifest,
      humanReview: true,
    }),
  ).toThrow(/package/);
  const edited = applyReviewedQuality(tools, entries, packageDigest, {
    ...manifest,
    humanReview: true,
  }).tools;
  expect(edited).toHaveLength(tools.length);
  expect(edited.filter((tool) => tool.slug !== slug)).toEqual(
    tools.filter((tool) => tool.slug !== slug),
  );
  const update = edited.find((tool) => tool.slug === slug)!;
  expect(update.prices.find((price) => price.key === "payg")).toMatchObject({
    usage_rate: 0.008,
    usage_unit: "API credit",
    verified_at: reviewedOn,
  });
  expect(update.guides).toEqual(
    tools.find((tool) => tool.slug === slug)!.guides,
  );
  expect(() =>
    applyReviewedQuality(edited, entries, packageDigest, {
      ...manifest,
      humanReview: true,
    }),
  ).toThrow(/Catalog baseline changed/);
});

it("validates the coverage candidates and requires explicit approval for each new or draft slug", () => {
  const tools = catalogSchema.parse(seed).tools;
  const packageDigest = "c".repeat(64);
  const reviewedOn = coverage.entries[0]!.evidence[0]!.checkedOn;
  const entries = coverage.entries.map((entry) => ({
    ...entry,
    rates: Object.entries(coverage.rates).find(
      ([slug]) => slug === entry.slug,
    )?.[1],
  })) as Parameters<typeof applyReviewedQuality>[1];
  const selected = entries.map((entry) => ({
    slug: entry.slug,
    includePricing: !!entry.rates?.length,
  }));
  const approved = applyReviewedQuality(tools, entries, packageDigest, {
    humanReview: true,
    reviewedOn,
    packageDigest,
    listings: selected,
  }).tools;
  expect(approved.filter((tool) => tool.status === "published")).toHaveLength(
    375,
  );
  expect(new Set(approved.map((tool) => tool.slug)).size).toBe(approved.length);
  expect(tools.find((tool) => tool.slug === "deepseek-chat")?.status).toBe(
    "draft",
  );
  expect(approved.find((tool) => tool.slug === "deepseek-chat")?.status).toBe(
    "published",
  );
  expect(tools.some((tool) => tool.slug === "seedance")).toBe(false);
  expect(
    approved.some(
      (tool) => tool.slug === "seedance" && tool.status === "published",
    ),
  ).toBe(true);
});
