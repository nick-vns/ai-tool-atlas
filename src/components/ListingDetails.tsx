import Link from "next/link";
import { formatPrice, priceLabels } from "@/lib/atlas/display";
import type { Listing } from "@/lib/atlas/schema";

export function TextList({
  items,
  empty = "Not verified",
}: {
  items: string[];
  empty?: string;
}) {
  return items.length ? (
    <ul>
      {items.map((item, index) => (
        <li key={index}>{item}</li>
      ))}
    </ul>
  ) : (
    <p>{empty}</p>
  );
}

export function Pricing({
  listing,
  compact = false,
}: {
  listing: Pick<Listing, "prices" | "sources">;
  compact?: boolean;
}) {
  return (
    <div className={compact ? "atlas-prices compact" : "atlas-prices"}>
      {listing.prices.map((price) => {
        const sources = listing.sources.filter(
          (source) => source.pricing_key === price.key,
        );
        const manuallyVerified = sources.some(
          (source) =>
            source.manually_verified &&
            source.verified_at === price.verified_at,
        );

        const automaticallyChecked = sources.some(
          (source) =>
            !source.manually_verified &&
            source.verification_status === "verified" &&
            source.verified_at === price.verified_at &&
            source.fields.includes("AI source checked"),
        );
        return (
          <article key={price.key} className="atlas-price">
            <h3>{price.name}</h3>
            <p className="atlas-eyebrow">
              {price.scope} · {priceLabels[price.pricing_type]}
            </p>
            <p className="atlas-figure">{formatPrice(price)}</p>
            {(price.region || (!compact && price.currency)) && (
              <p>{price.region ?? "Regional applicability not verified"}</p>
            )}
            {price.credits !== null && (
              <p>
                {price.credits.toLocaleString("en-US")} credits
                {price.billing_interval ? ` per ${price.billing_interval}` : ""}
              </p>
            )}
            {price.limits && <p>{price.limits}</p>}
            {price.notes && <p>{price.notes}</p>}
            {!compact && (
              <p className="atlas-meta">
                {manuallyVerified
                  ? `Manually verified ${price.verified_at}`
                  : automaticallyChecked
                    ? `AI-researched · Source checked ${price.verified_at}`
                    : "Pricing not verified"}
              </p>
            )}
            {sources.map((source, index) => (
              <a key={index} href={source.url}>
                Provider {source.source_type}
              </a>
            ))}
          </article>
        );
      })}
    </div>
  );
}

export function ListingGuides({ listing }: { listing: Listing }) {
  const guides = listing.guides.filter((guide) => guide.published);
  return guides.length ? (
    <ul>
      {guides.map((guide) => (
        <li key={guide.slug}>
          <Link href={`/guides/${listing.slug}/${guide.slug}/`}>
            {guide.title}
          </Link>
        </li>
      ))}
    </ul>
  ) : (
    <p>
      No published guide.{" "}
      {listing.docs_url && (
        <a href={listing.docs_url}>Open official documentation</a>
      )}
    </p>
  );
}
