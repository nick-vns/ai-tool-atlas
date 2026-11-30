import { describe, expect, it } from "vitest";
import seed from "./fixtures/catalog-quality-baseline.json";
import proposals from "../docs/catalog-quality/proposals.json";
import {
  auditCatalog,
  previewCorrection,
} from "../scripts/catalog-quality.mts";
import { catalogSchema, listingSchema } from "@/lib/atlas/schema";
import { formatPrice } from "@/lib/atlas/display";

const catalog = catalogSchema.parse(seed);

describe("published catalog correction previews", () => {
  it("retain the listing identity and approved evidence, prices and guides", () => {
    const audit = auditCatalog(catalog.tools);
    expect(audit.missingDescription).toEqual([]);
    for (const proposal of proposals.proposals) {
      const original = catalog.tools.find(
        (tool) => tool.slug === proposal.slug,
      )!;
      const corrected = previewCorrection(original, proposal);
      expect(corrected).toMatchObject({
        slug: original.slug,
        provider: original.provider,
        status: original.status,
        prices: original.prices,
        sources: original.sources,
        guides: original.guides,
        verified_at: original.verified_at,
      });
      expect(corrected.description).not.toBe(original.description);
      expect(() =>
        previewCorrection(
          { ...original, summary: "A changed edition" },
          proposal,
        ),
      ).toThrow(/baseline differs/);
    }
  });

  it("keeps unreviewed numbers and free access out of the published record", () => {
    const tool = catalog.tools.find((tool) => tool.slug === "tavily")!;
    const unknown = tool.prices[0]!;
    expect(formatPrice(unknown)).toBe("Pricing unconfirmed");
    const rate = {
      ...unknown,
      pricing_type: "usage-based",
      currency: "USD",
      usage_unit: "API credit",
      usage_rate: 0.008,
    };
    expect(listingSchema.safeParse({ ...tool, prices: [rate] }).success).toBe(
      false,
    );
    expect(
      listingSchema.safeParse({
        ...tool,
        prices: [{ ...unknown, pricing_type: "free", free_tier: true }],
      }).success,
    ).toBe(false);
  });

  it("distinguishes annual commitments, monthly plans and metered units", () => {
    const base = catalog.tools.find((tool) => tool.slug === "deepgram")!
      .prices[0]!;
    expect(
      formatPrice({
        ...base,
        pricing_type: "subscription",
        currency: "USD",
        amount: 30,
        billing_interval: "month",
      }),
    ).toBe("USD 30 / month");
    expect(
      formatPrice({
        ...base,
        pricing_type: "subscription",
        currency: "USD",
        amount: 4000,
        billing_interval: "year (prepaid)",
      }),
    ).toBe("USD 4000 / year (prepaid)");
    expect(
      formatPrice({
        ...base,
        pricing_type: "usage-based",
        currency: "USD",
        usage_unit: "audio minute",
        usage_rate: 0.0048,
      }),
    ).toBe("USD 0.0048 / audio minute");
  });
});
