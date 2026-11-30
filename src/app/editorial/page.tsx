import Link from 'next/link';

export const metadata = { title: 'Editorial policy', description: 'How AI Atlas checks catalog information, prices, and sources.' };

export default function EditorialPage() {
  return <article className="atlas-page atlas-reading">
    <header className="atlas-page-heading"><h1>Editorial policy</h1><p>How we document claims, pricing, and coverage.</p></header>
    <section className="atlas-content-section"><h2>Evidence and review</h2>
      <p>Listings cite official product documentation, pricing pages, licenses, and model cards. Each record shows which claims its sources support, when the link was checked, and whether a person verified the claim. A documentation review records what the provider publishes. Setup guides describe documented steps and cite their references.</p>
    </section>
    <section className="atlas-content-section"><h2>Pricing and availability</h2>
      <p>Prices retain the provider’s currency, billing interval, and usage unit. Application plans, API charges, and hosting costs have separate scopes. A free tier has explicit provider evidence. Self-hosting requires compute and can incur model or infrastructure charges. Unknown and unverified values appear explicitly.</p>
    </section>
    <section className="atlas-content-section"><h2>Coverage and updates</h2>
      <p>AI Atlas covers a curated selection of tools and specific products. The editor flags old reviews for follow-up. Source and verification dates appear on each listing so you can assess whether a price applies to your usage and region.</p>
      <Link href="/directory/">Browse the catalog</Link>
    </section>
    <section className="atlas-content-section"><h2>Brand marks</h2>
      <p>Product and provider marks identify their respective listings. Vercel, the Vercel design, Next.js and related marks, designs and logos are trademarks or registered trademarks of Vercel, Inc. or its affiliates in the US and other countries.</p>
    </section>
  </article>;
}
