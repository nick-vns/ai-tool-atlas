import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { EditingFact, editingCriteria } from "@/components/EditingFacts";
import { ListingGuides, Pricing, TextList } from "@/components/ListingDetails";
import { getListing, getRelatedListings } from "@/lib/atlas/data";
import { ProductMedia } from "@/components/ProductMedia";
import { SaveTool, RecordToolView } from "@/components/DiscoveryCollections";
import { comparisonHref } from "@/lib/atlas/selection";
import { ToolIcon } from "@/components/ToolIcon";
import { detailDescription, flag } from "@/lib/atlas/display";
import { slug as slugSchema } from "@/lib/atlas/schema";

type Props = { params: Promise<{ slug: string }> };

async function getTool(params: Props["params"]) {
  const { slug } = await params;
  if (!slugSchema.safeParse(slug).success) return null;
  return getListing(slug);
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const tool = await getTool(params);
  return tool
    ? {
        title: tool.name,
        description: tool.summary,
        openGraph: { title: tool.name, description: tool.summary },
      }
    : { title: "Listing unavailable" };
}

export default async function ToolPage({ params }: Props) {
  const tool = await getTool(params);
  if (!tool) notFound();
  const description = detailDescription(
    tool.summary,
    tool.description,
    tool.restrictions,
  );
  const hasGuides = tool.guides.some((guide) => guide.published);
  const automatedSources = tool.sources.filter(
    (source) =>
      !source.manually_verified &&
      source.fields.includes("AI source checked") &&
      source.fields.includes("description"),
  );

  const researchDate = automatedSources
    .flatMap((source) => (source.checked_at ? [source.checked_at] : []))
    .sort()
    .at(-1);
  const related = await getRelatedListings(tool).catch(() => []);
  return (
    <article className="atlas-page">
      <RecordToolView slug={tool.slug} />
      <Link href="/directory/">← Directory</Link>
      <header className="atlas-page-heading detail">
        <div className="atlas-tool-heading atlas-detail-identity">
          <ToolIcon
            slug={tool.slug}
            name={tool.name}
            provider={tool.provider.name}
            size={64}
          />
          <div>
            <p className="atlas-eyebrow">
              {tool.provider.name} · {tool.type}
            </p>
            <h1>{tool.name}</h1>
          </div>
        </div>
        <p>{tool.summary}</p>
        <div className="atlas-link-row">
          <a className="atlas-button" href={tool.official_url}>
            Official site ↗
          </a>
          {tool.docs_url && <a href={tool.docs_url}>Documentation ↗</a>}
          <Link href={`/compare/?tools=${tool.slug}`}>Compare</Link>
          <SaveTool slug={tool.slug} name={tool.name} />
        </div>
      </header>
      <ProductMedia slug={tool.slug} />
      <dl className="atlas-facts">
        <div>
          <dt>Deployment</dt>
          <dd>{tool.deployment_options.join(", ")}</dd>
        </div>
        <div>
          <dt>Access</dt>
          <dd>{tool.access_methods.join(", ") || "Unconfirmed"}</dd>
        </div>
        <div>
          <dt>API available</dt>
          <dd>
            {flag(tool.api_available)}

            {tool.sources.some(
              (source) =>
                source.fields.includes("api_available") &&
                source.fields.includes("AI source checked") &&
                !source.manually_verified,
            ) && (
              <p className="atlas-meta">
                AI-researched · Official source checked
              </p>
            )}
          </dd>
        </div>
        <div>
          <dt>Open source</dt>
          <dd>{flag(tool.open_source)}</dd>
        </div>
        <div>
          <dt>Last manual verification</dt>
          <dd>{tool.verified_at ?? "Not verified"}</dd>
        </div>
      </dl>
      {description && (
        <section className="atlas-content-section">
          <h2>What it does</h2>

          {automatedSources.length > 0 && (
            <p className="atlas-meta">
              AI-researched · Official sources checked
              {researchDate ? ` · ${researchDate}` : ""}
              {" · Not manually verified"}
            </p>
          )}

          <p>{description}</p>

          {automatedSources.length > 0 && (
            <div className="atlas-link-row">
              {[...new Set(automatedSources.map((source) => source.url))].map(
                (url, index) => (
                  <a
                    key={url}
                    href={url}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Official source {index + 1} ↗
                  </a>
                ),
              )}
            </div>
          )}
        </section>
      )}
      <section className="atlas-content-section">
        <h2>Capabilities</h2>
        {tool.best_for && (
          <p>
            <strong>Best for</strong> {tool.best_for}
          </p>
        )}
        <div className="atlas-tags">
          {tool.capabilities.map((capability) => (
            <span key={capability}>{capability}</span>
          ))}
        </div>
      </section>
      {tool.video_editing && (
        <section className="atlas-content-section">
          <h2>Video editing</h2>
          <dl className="atlas-editing-facts">
            {[...editingCriteria, ["free_access", "Free access"] as const].map(
              ([key, label]) => (
                <div key={key}>
                  <dt>{label}</dt>
                  <dd>
                    <EditingFact
                      fact={tool.video_editing?.[key]}
                      showStatus={key !== "export_limits"}
                    />
                  </dd>
                </div>
              ),
            )}
          </dl>
        </section>
      )}
      <section className="atlas-content-section">
        <h2>Pricing</h2>
        <Pricing listing={tool} />
      </section>
      <div className="atlas-three">
        <section className="atlas-panel">
          <h2>Prerequisites</h2>
          <TextList items={tool.prerequisites} />
        </section>
        <section className="atlas-panel">
          <h2>Limitations</h2>
          <TextList items={tool.restrictions} />
        </section>
        {tool.integrations.length > 0 && (
          <section className="atlas-panel">
            <h2>Integrations</h2>
            <TextList items={tool.integrations} />
          </section>
        )}
      </div>
      {hasGuides && (
        <section className="atlas-content-section">
          <h2>Setup guides</h2>
          <ListingGuides listing={tool} />
        </section>
      )}
      <section className="atlas-content-section">
        <h2>Source evidence</h2>
        <ul className="atlas-evidence">
          {tool.sources.map((source, index) => (
            <li key={index}>
              <a href={source.url}>{source.source_type} ↗</a>{" "}
              <span>{source.fields.join(", ")}</span>
              {source.pricing_key && (
                <span>
                  {" "}
                  ·{" "}
                  {
                    tool.prices.find(
                      (price) => price.key === source.pricing_key,
                    )?.name
                  }
                </span>
              )}
              <div className="atlas-meta">
                {source.manually_verified
                  ? `Manually verified ${source.verified_at}`
                  : source.fields.includes("AI source checked")
                    ? "AI-researched · Source checked · Not manually verified"
                    : source.verified_at
                      ? `Verified ${source.verified_at} · Automated`
                      : "Not verified"}
              </div>
            </li>
          ))}
        </ul>
      </section>
      {related.length > 0 && (
        <section
          className="atlas-content-section"
          aria-labelledby="atlas-related-heading"
        >
          <h2 id="atlas-related-heading">Related tools</h2>
          <ul className="atlas-related">
            {related.map((candidate) => (
              <li className="atlas-panel" key={candidate.slug}>
                <div className="atlas-tool-heading">
                  <ToolIcon
                    slug={candidate.slug}
                    name={candidate.name}
                    provider={candidate.provider.name}
                  />
                  <h3>
                    <Link href={`/tools/${candidate.slug}/`}>
                      {candidate.name}
                    </Link>
                  </h3>
                </div>
                <p>{candidate.summary}</p>
                <Link href={comparisonHref([tool.slug, candidate.slug])}>
                  Compare with {tool.name}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </article>
  );
}
