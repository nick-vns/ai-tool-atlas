import Link from 'next/link';
import { ToolIcon } from '@/components/ToolIcon';
import { getPopularListings } from '@/lib/atlas/data';
import { formatPrice } from '@/lib/atlas/display';

export async function PopularTools() {
  const tools = await getPopularListings().catch(() => null);
  return <section className="atlas-home-section" aria-labelledby="popular-heading">
    <div className="atlas-section-heading">
      <h2 id="popular-heading">Popular AI Tools</h2>
      <Link href="/directory/">View all tools <span aria-hidden="true">↗</span></Link>
    </div>
    <p className="atlas-popular-intro">Explore widely used AI applications, models and creative tools.</p>
    {tools?.length ? <ul className="atlas-popular-grid">
      {tools.map(tool => {
        const price = tool.prices.find(plan => plan.verified_at && formatPrice(plan) !== 'Pricing unconfirmed');
        return <li key={tool.slug}>
          <Link className="atlas-category atlas-popular-card" href={`/tools/${tool.slug}/`}>
            <div className="atlas-tool-heading">
              <ToolIcon slug={tool.slug} name={tool.name} provider={tool.provider.name} />
              <div><h3>{tool.name}</h3><p>{tool.provider.name}</p></div>
            </div>
            <p>{tool.summary}</p>
            <div className="atlas-popular-meta">
              <span>{tool.categories[0]}</span>
              {price && <span>{formatPrice(price)}</span>}
            </div>
          </Link>
        </li>;
      })}
    </ul> : <p>{tools ? 'Popular listings will appear here as they are published.' : 'Popular listings are temporarily unavailable.'}</p>}
    {!!tools?.length && <Link href="/directory/?collection=popular">Browse the Popular collection</Link>}
  </section>;
}
