import { ToolIcon } from '@/components/ToolIcon';
import Link from "next/link";
import type { ReactNode } from "react";
import { RemoveComparedTool } from "@/components/CompareSelection";
import { EditingFact, editingCriteria } from "@/components/EditingFacts";
import { ListingGuides, Pricing, TextList } from "@/components/ListingDetails";
import { getListing } from "@/lib/atlas/data";
import { flag } from "@/lib/atlas/display";
import { categories, type Listing } from "@/lib/atlas/schema";
import {
  compareLimit,
  compareMin,
  comparisonSlugs,
} from "@/lib/atlas/selection";

export const metadata = {
  title: "Compare AI tools",
  description:
    "Compare AI tool pricing, deployment, and limitations side by side.",
};

type Criterion = [label: string, cell: (tool: Listing) => ReactNode];

function FreeAccess({ tool }: { tool: Listing }) {
  if (tool.video_editing)
    return <EditingFact fact={tool.video_editing.free_access} />;
  const price = tool.prices.find((plan) => plan.free_tier);
  if (!price) return <EditingFact />;
  const source = tool.sources.find(
    (item) => item.pricing_key === price.key && item.manually_verified,
  );
  return (
    <EditingFact
      fact={{
        status: "yes",
        detail: [price.name, price.limits].filter(Boolean).join(". "),
        source_url: source?.url ?? null,
      }}
    />
  );
}

export default async function ComparePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const slugs = comparisonSlugs(params.tools);
  const category = categories.find((value) => value === params.category);
  const tools = (await Promise.all(slugs.map(getListing))).filter(
    (tool) => tool !== null,
  );
  const hasEditors = tools.some((tool) =>
    tool.categories.includes("Video editing"),
  );
  const directory = category
    ? `/directory/?category=${encodeURIComponent(category)}`
    : "/directory/";
  const rows: Criterion[] = [
    ["Best for", (tool) => tool.best_for ?? tool.summary],
    ["Pricing", (tool) => <Pricing listing={tool} compact />],
    ["Free access", (tool) => <FreeAccess tool={tool} />],
  ];
  if (hasEditors) {
    for (const [key, label] of editingCriteria) {
      rows.push([
        label,
        (tool) => (
          <EditingFact
            fact={tool.video_editing?.[key]}
            showStatus={key !== "export_limits"}
          />
        ),
      ]);
    }
  }
  rows.push(
    ["Product type", (tool) => tool.type],
    ["Access", (tool) => tool.access_methods.join(", ") || "Unconfirmed"],
    ["Capabilities", (tool) => tool.capabilities.join(", ")],
    ["Deployment", (tool) => tool.deployment_options.join(", ")],
    ["API", (tool) => flag(tool.api_available)],
    ["Open source", (tool) => flag(tool.open_source)],
    ["Limitations", (tool) => <TextList items={tool.restrictions} />],
    ["Setup", (tool) => <ListingGuides listing={tool} />],
    ["Last verified", (tool) => tool.verified_at ?? "Unconfirmed"],
  );
  return (
    <section className="atlas-page">
      <header className="atlas-page-heading">
        <h1>Compare tools</h1>
        <p>See pricing, capabilities and setup side by side.</p>
        <Link href={directory}>
          {category ? `Back to ${category}` : "Choose tools in the directory"}
        </Link>
      </header>
      {slugs.length !== tools.length && (
        <p role="status">Some selected tools are no longer available.</p>
      )}
      {tools.length ? (
        <div
          className="atlas-comparison"
          tabIndex={0}
          role="region"
          aria-label="Side-by-side comparison"
        >
          <table>
            <thead>
              <tr>
                <th scope="col">Feature</th>
                {tools.map((tool) => (
                  <th scope="col" key={tool.slug}>
                    <div className="atlas-tool-heading">
                      <ToolIcon slug={tool.slug} name={tool.name} provider={tool.provider.name} size={32} />
                      <Link href={`/tools/${tool.slug}/`}>{tool.name}</Link>
                    </div>
                    {tools.length > compareMin && (
                      <RemoveComparedTool
                        id={tool.slug}
                        name={tool.name}
                        category={category}
                        remaining={tools
                          .filter((item) => item.slug !== tool.slug)
                          .map((item) => item.slug)}
                      />
                    )}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map(([label, cell]) => (
                <tr key={label}>
                  <th scope="row">{label}</th>
                  {tools.map((tool) => (
                    <td key={tool.slug}>{cell(tool)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="atlas-panel">
          <h2>No tools selected</h2>
          <p>
            Choose {compareMin} to {compareLimit} tools from the directory.
          </p>
        </div>
      )}
    </section>
  );
}
