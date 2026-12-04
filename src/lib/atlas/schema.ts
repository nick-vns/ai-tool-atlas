import { z } from "zod";

export const categories = [
  "AI agents",
  "AI models",
  "AI apps",
  "AI coding tools",
  "Media tools",
  "Research tools",
  "Developer infrastructure",
  "Video editing",
] as const;
export const types = [
  "Agent framework",
  "Model",
  "Application",
  "Coding assistant",
  "API service",
  "Inference runtime",
] as const;
export const pricingTypes = [
  "free",
  "subscription",
  "usage-based",
  "open-source/self-hosted",
  "enterprise quote",
  "unknown",
] as const;
export const deployments = ["Cloud", "Local", "Self-hosted"] as const;
export const capabilities = [
  "Chat",
  "Code editing",
  "Image generation",
  "Inference",
  "Orchestration",
  "Reranking",
  "Transcription",
  "Web extraction",
  "Image editing",
  "Video generation",
  "Speech synthesis",
  "Literature search",
  "Web search",
  "Workflow automation",
  "Video editing",
] as const;
// How a visitor reaches the product. Deployment says where it runs; access says which surface they use.
export const accessMethods = [
  "Web",
  "Mobile",
  "Desktop",
  "IDE",
  "CLI",
  "API",
  "Self-hosted",
] as const;
export const maxSlugLength = 80;
export const slug = z
  .string()
  .max(maxSlugLength)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
const short = z.string().trim().min(1).max(180);
const prose = z.string().trim().min(1).max(4000);
const url = z
  .url({ protocol: /^https$/ })
  .max(2048)
  .refine((value) => {
    const parsed = new URL(value);
    return (
      /^https:\/\/(?:[A-Za-z0-9.-]+|\[[0-9A-Fa-f:.]+\])(?::[0-9]{1,5})?(?:[/?#]|$)/.test(
        value,
      ) &&
      !/[\s\p{Cc}]/u.test(value) &&
      !value.includes("\\") &&
      !parsed.username &&
      !parsed.password
    );
  }, "Use HTTPS links without credentials");
const date = z.iso
  .date()
  .refine(
    (value) => value <= new Date().toISOString().slice(0, 10),
    "Date must not be in the future",
  );
const claims = z.array(short).max(16);
export const priceSchema = z
  .strictObject({
    key: slug,
    name: short,
    pricing_type: z.enum(pricingTypes),
    scope: z.enum([
      "Application",
      "API",
      "Infrastructure",
      "Software",
      "Model",
    ]),
    currency: z
      .string()
      .regex(/^[A-Z]{3}$/)
      .nullable(),
    region: short.nullable(),
    amount: z.number().finite().nonnegative().max(1e9).nullable(),
    billing_interval: short.nullable(),
    usage_unit: short.nullable(),
    usage_rate: z.number().finite().nonnegative().max(1e9).nullable(),
    free_tier: z.boolean(),
    credits: z.number().int().nonnegative().max(1e9).nullable(),
    limits: prose.nullable(),
    notes: prose.nullable(),
    verified_at: date.nullable(),
  })
  .superRefine((price, ctx) => {
    if ((price.amount !== null || price.usage_rate !== null) && !price.currency)
      ctx.addIssue({
        code: "custom",
        path: ["currency"],
        message: "Numeric prices require a currency",
      });
    if (price.usage_rate !== null && !price.usage_unit)
      ctx.addIssue({
        code: "custom",
        path: ["usage_unit"],
        message: "A usage rate requires its original unit",
      });
    if (
      price.pricing_type === "subscription" &&
      price.amount !== null &&
      !price.billing_interval
    )
      ctx.addIssue({
        code: "custom",
        path: ["billing_interval"],
        message: "Subscription amounts require an interval",
      });
    if (
      ["unknown", "enterprise quote", "open-source/self-hosted"].includes(
        price.pricing_type,
      ) &&
      (price.amount !== null || price.usage_rate !== null || price.free_tier)
    )
      ctx.addIssue({
        code: "custom",
        message: "Use a separate record for a priced or free tier",
      });
    if (
      price.pricing_type === "free" &&
      (!price.free_tier ||
        price.amount ||
        price.usage_rate ||
        !price.verified_at)
    )
      ctx.addIssue({
        code: "custom",
        message:
          "Free tiers require dated evidence and cannot include a charge",
      });
  });
const sourceSchema = z
  .strictObject({
    url,
    source_type: z.enum([
      "documentation",
      "pricing",
      "license",
      "model card",
      "api metadata",
    ]),
    fields: z.array(short).min(1).max(16),
    pricing_key: slug.nullable(),
    checked_at: date.nullable(),
    verified_at: date.nullable(),
    verification_status: z.enum(["verified", "unverified"]),
    manually_verified: z.boolean(),
  })
  .refine(
    (source) =>
      source.verification_status === "verified"
        ? !!source.verified_at &&
          !!source.checked_at &&
          source.checked_at >= source.verified_at
        : !source.verified_at && !source.manually_verified,
    "Verification status and dates must agree",
  );

const guideSchema = z.strictObject({
  slug,
  title: short,
  content: prose,
  prerequisites: claims,
  steps: z.array(prose).min(1).max(16),
  source_urls: z.array(url).min(1).max(12),
  published: z.boolean(),
});

const editingFact = z
  .strictObject({
    status: z.enum(["yes", "no", "unconfirmed"]),
    detail: short,
    source_url: url.nullable(),
  })
  .refine(
    (fact) => fact.status === "unconfirmed" || !!fact.source_url,
    "Verified editing facts need an official source",
  );

const videoEditingSchema = z.strictObject({
  captions: editingFact,
  transcript_editing: editingFact,
  clip_extraction: editingFact,
  watermark_free: editingFact,
  export_limits: editingFact,
  free_access: editingFact,
});

export const listingSchema = z
  .strictObject({
    slug,
    name: short,
    summary: z.string().trim().min(1).max(350),
    description: prose,
    // Optional so earlier version 2 files still import. New published entries set both (see tests/catalog-data.test.ts).
    best_for: z.string().trim().min(1).max(350).nullable().default(null),
    access_methods: z
      .array(z.enum(accessMethods))
      .max(accessMethods.length)
      .default([]),
    provider: z.strictObject({ name: short, website_url: url }),
    type: z.enum(types),
    official_url: url,
    docs_url: url.nullable(),
    api_available: z.boolean().nullable(),
    open_source: z.boolean().nullable(),
    deployment_options: z.array(z.enum(deployments)).min(1).max(3),
    status: z.enum(["draft", "published", "archived"]),
    verified_at: date.nullable(),
    categories: z.array(z.enum(categories)).min(1).max(categories.length),
    capabilities: z.array(z.enum(capabilities)).min(1).max(8),
    integrations: claims,
    prerequisites: claims,
    restrictions: claims,
    video_editing: videoEditingSchema.optional(),
    prices: z.array(priceSchema).min(1).max(20),
    sources: z.array(sourceSchema).min(1).max(30),
    guides: z.array(guideSchema).max(10),
  })
  .superRefine((tool, ctx) => {
    const issue = (path: string, message: string) =>
      ctx.addIssue({ code: "custom", path: [path], message });
    for (const [key, values] of Object.entries({
      categories: tool.categories,
      capabilities: tool.capabilities,
      deployment_options: tool.deployment_options,
      access_methods: tool.access_methods,
      prices: tool.prices.map((price) => price.key),
      guides: tool.guides.map((guide) => guide.slug),
    })) {
      if (new Set(values).size !== values.length)
        issue(key, "Duplicate values");
    }
    if (
      tool.verified_at &&
      !tool.sources.some(
        (source) =>
          !source.pricing_key &&
          source.manually_verified &&
          source.verified_at === tool.verified_at,
      )
    )
      issue(
        "verified_at",
        "Link manually verified listing evidence for this date",
      );
    for (const source of tool.sources) {
      if (
        source.pricing_key &&
        !tool.prices.some((price) => price.key === source.pricing_key)
      )
        issue("sources", "Evidence references an unknown price key");
    }
    for (const price of tool.prices) {
      if (
        (price.amount !== null ||
          price.usage_rate !== null ||
          price.free_tier) &&
        !price.verified_at
      )
        issue(
          "prices",
          "Published figures and free tiers require verification",
        );
      if (
        price.verified_at &&
        !tool.sources.some(
          (source) =>
            source.pricing_key === price.key &&
            source.verification_status === "verified" &&
            source.verified_at === price.verified_at &&
            (source.manually_verified ||
              (source.source_type === "pricing" &&
                source.fields.includes("AI source checked"))),
        )
      )
        issue("prices", "Link dated manual or automated pricing evidence");
    }
    for (const [key, fact] of Object.entries(tool.video_editing ?? {})) {
      if (
        fact.source_url &&
        !tool.sources.some(
          (source) =>
            source.url === fact.source_url && source.manually_verified,
        )
      ) {
        ctx.addIssue({
          code: "custom",
          path: ["video_editing", key],
          message: "Link the reviewed source on the listing",
        });
      }
    }
    for (const guide of tool.guides) {
      if (
        guide.published &&
        !guide.source_urls.every((url) =>
          tool.sources.some(
            (source) =>
              source.url === url &&
              (guide.slug === "ai-getting-started"
                ? source.pricing_key === null &&
                  source.source_type === "documentation" &&
                  !!source.checked_at &&
                  !source.manually_verified &&
                  source.fields.includes("AI source checked") &&
                  source.fields.includes(`guide:${guide.slug}`)
                : source.manually_verified),
          ),
        )
      ) {
        issue("guides", "Published guides require matching source evidence");
      }
    }
  });

const uniqueSlugs = (catalog: { tools: { slug: string }[] }) =>
  new Set(catalog.tools.map((tool) => tool.slug)).size === catalog.tools.length;
export const importLimits = { maxListings: 50, maxBytes: 450000 } as const;
// One import file or admin upload.
export const atlasSchema = z
  .strictObject({
    schemaVersion: z.literal(2),
    tools: z.array(listingSchema).min(1).max(importLimits.maxListings),
  })
  .refine(uniqueSlugs, "Duplicate tool slugs");
// The full bundled catalog, split into import batches by scripts/catalog-batches.mts.
export const catalogSchema = z
  .strictObject({
    schemaVersion: z.literal(2),
    tools: z.array(listingSchema).min(1).max(1000),
  })
  .refine(uniqueSlugs, "Duplicate tool slugs");

export type Listing = z.infer<typeof listingSchema>;
export type Price = z.infer<typeof priceSchema>;
export const pageSize = 8;
const filterValue = z
  .enum(["yes", "no", "unknown"])
  .optional()
  .catch(undefined);
export const filtersSchema = z.object({
  q: z.string().trim().max(120).catch("").default(""),
  collection: z.literal("popular").optional().catch(undefined),
  category: z.enum(categories).optional().catch(undefined),
  type: z.enum(types).optional().catch(undefined),
  capability: z.enum(capabilities).optional().catch(undefined),
  pricing: z.enum(pricingTypes).optional().catch(undefined),
  api: filterValue,
  open: filterValue,
  deployment: z.enum(deployments).optional().catch(undefined),
  access: z.enum(accessMethods).optional().catch(undefined),
  page: z.coerce.number().int().min(1).max(1000).catch(1).default(1),
});
export type Filters = z.infer<typeof filtersSchema>;
