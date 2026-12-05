import type { Listing } from "../src/lib/atlas/schema.ts";
import { detailDescription } from "../src/lib/atlas/display.ts";
import { logoFor } from "../src/lib/atlas/logos.ts";
import type { Asset, Evidence } from "./catalog-agent-research.mts";

const signals = {
  summary: /introduc|overview|what is|about|features|readme/i,
  description:
    /quick.?start|getting.started|concept|features|readme|documentation|guide/i,
  best_for: /use.case|workflow|examples|quick.?start/i,
  capabilities: /features|capabilit|concept|guide/i,
  prerequisites:
    /install|requirements|setup|prerequisit|quick.?start|compatib|hardware|memory|gpu|dependencies|macos|windows|linux/i,
  deployment: /deploy|hosting|self.host|on.prem/i,
  api: /api.reference|rest.api|api.endpoints|sdk/i,
  license: /licen[cs]e|spdx|terms.of.use/i,
  pricing: /pricing|subscription|billing|per.month|per.token/i,
  limitations: /limitations|constraints|rate.limit|restrictions/i,
  assets: /brand|press|media|logo|screenshots/i,
  getting_started:
    /quick.?start|getting.started|install|setup|tutorial|first.request/i,
  access:
    /desktop|mobile|browser|command.line|cli|self.host|api.reference|installation/i,
};
export type ResearchField = keyof typeof signals;
export const copyFields = ["summary", "description", "best_for"] as const;
export const textKey = (value: string) =>
  value
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
export function usefulDescription(
  tool: Listing,
  description = tool.description,
) {
  const detail = detailDescription(
    tool.summary,
    description,
    tool.restrictions,
  );
  return (
    textKey(detail).length >= 100 &&
    !/^(?:an? )?(?:innovative|powerful) ai|^check (?:account|the official)|^replace with/i.test(
      detail,
    )
  );
}
export function linkPriority(url: URL, fields: readonly ResearchField[]) {
  return fields.reduce(
    (score, field) =>
      score +
      Number(signals[field].test(url.pathname)) *
        ([
          "pricing",
          "license",
          "prerequisites",
          "api",
          "getting_started",
        ].includes(field)
          ? 4
          : 1),
    0,
  );
}
export function assessCoverage(
  tool: Listing,
  documents: Evidence[],
  assets: Asset[] = [],
) {
  const reviewed = (field: RegExp) =>
    tool.sources.some(
      (source) =>
        source.manually_verified &&
        source.fields.some((label) => field.test(label)),
    );
  const sourceChecked = (field: string) =>
    tool.sources.some(
      (source) =>
        !source.pricing_key &&
        source.fields.includes(field) &&
        (source.manually_verified ||
          (source.fields.includes("AI source checked") && !!source.checked_at)),
    );
  const adequate: Record<ResearchField, boolean> = {
    summary: reviewed(/^summary$/i),
    description:
      usefulDescription(tool) &&
      (reviewed(/description|listing changes/i) || !!tool.verified_at),
    best_for:
      !!tool.best_for &&
      tool.best_for.trim().length >= 60 &&
      reviewed(/best.for/i),
    capabilities: tool.capabilities.length > 0 && reviewed(/capabilities/i),
    prerequisites:
      tool.prerequisites.some((value) => !/^check account/i.test(value)) &&
      reviewed(/prerequisites/i),
    deployment: reviewed(/deployment/i),
    api:
      tool.api_available !== null &&
      (reviewed(/api availability/i) || sourceChecked("api_available")),
    license: tool.sources.some(
      (source) => source.source_type === "license" && source.manually_verified,
    ),
    pricing: tool.prices.some(
      (price) => price.verified_at && price.pricing_type !== "unknown",
    ),
    limitations:
      tool.restrictions.length > 0 && reviewed(/restrictions|limitations/i),
    assets: !!logoFor(tool.slug, tool.provider.name),
    getting_started: tool.guides.some((guide) => guide.published),
    access: tool.access_methods.length > 0 && sourceChecked("access_methods"),
  };
  // The preflight is a retrieval heuristic. Claim validation and human review follow.
  const named = documents.filter((doc) =>
    (" " + textKey(doc.title + " " + doc.excerpt) + " ").includes(
      " " + textKey(tool.name) + " ",
    ),
  );
  const fields = Object.fromEntries(
    (Object.keys(signals) as ResearchField[]).map((field) => {
      const matches = named.filter((doc) =>
        signals[field].test(doc.url + " " + doc.title + " " + doc.excerpt),
      );
      const sufficient =
        field === "assets"
          ? false
          : matches.some((doc) => doc.excerpt.length >= 250) ||
            (field === "summary" &&
              named.some((doc) => doc.excerpt.length >= 500));
      const status = adequate[field]
        ? "adequate"
        : sufficient
          ? "sufficient"
          : matches.length || (field === "assets" && assets.length)
            ? "partial"
            : "none";
      return [field, { status, sources: matches.map((doc) => doc.id) }];
    }),
  ) as Record<
    ResearchField,
    {
      status: "adequate" | "sufficient" | "partial" | "none";
      sources: string[];
    }
  >;
  return {
    fields,
    requested: (Object.keys(fields) as ResearchField[]).filter(
      (field) => field !== "assets" && fields[field].status === "sufficient",
    ),
  };
}
