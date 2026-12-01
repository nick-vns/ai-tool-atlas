import { readFile } from 'node:fs/promises';
import { z } from 'zod';
import { slug, type Listing } from '@/lib/atlas/schema';

const claim = z.object({ text: z.string().max(1600) });
const preview = z.object({
  version: z.literal(2), slug, checkedAt: z.iso.datetime(),
  documents: z.array(z.object({ url: z.url({ protocol: /^https$/ }), title: z.string().max(200) })).max(9),
  research: z.object({
    summary: claim.nullable(), description: claim.nullable(), best_for: claim.nullable(),
    capabilities: z.array(claim).max(8),
    pricing: z.array(z.object({
      plan: z.string(), type: z.string(), scope: z.string(), amount: z.number().nullable(),
      usageRate: z.number().nullable(), currency: z.string().nullable(), billingInterval: z.string().nullable(),
      usageUnit: z.string().nullable(),
    })).max(20),
    unresolved: z.array(z.string().max(220)).max(21),
  }),
});

// Only the authenticated catalog editor calls this component.
export async function AgentResearch({ tool }: { tool: Listing }) {
  if (process.env.NODE_ENV !== 'development' || process.env.ATLAS_AGENT_PREVIEW !== '1' ||
      tool.status !== 'published' || !slug.safeParse(tool.slug).success) return null;
  let data: z.infer<typeof preview>;
  try {
    const file = await readFile(`out/catalog-agent/results-v2/${tool.slug}.json`, 'utf8');
    data = preview.parse(JSON.parse(file));
  } catch {
    return null;
  }
  if (data.slug !== tool.slug) return null;
  const { research } = data;
  return <section className="atlas-content-section">
    <h3>AI research preview</h3>
    <p>AI-researched from official sources · Editorial review pending · {data.checkedAt.slice(0, 10)}</p>
    <dl className="atlas-facts">
      <div><dt>Summary observation</dt><dd>{research.summary?.text ?? 'Unresolved'}</dd></div>
      <div><dt>Best-for observation</dt><dd>{research.best_for?.text ?? 'Unresolved'}</dd></div>
    </dl>
    <h4>Proposed detail</h4>
    <p>{research.description?.text ?? 'Description unresolved.'}</p>
    {research.capabilities.length > 0 && <>
      <h4>Capability observations</h4>
      <ul>{research.capabilities.map(({ text }) => <li key={text}>{text}</li>)}</ul>
    </>}
    <h4>Pricing observations</h4>
    {research.pricing.length ? <ul>{research.pricing.map((price, index) => {
      const amount = price.amount ?? price.usageRate;
      return <li key={index}>{price.plan} · {price.scope} · {price.type}
        {amount !== null && ` · ${price.currency} ${amount} / ${price.usageUnit ?? price.billingInterval ?? 'unconfirmed unit'}`}</li>;
    })}</ul> : <p>No pricing observations from this run.</p>}
    {data.documents.length > 0 && <>
      <h4>Retrieved sources</h4>
      <ul className="atlas-evidence">{data.documents.map(doc => <li key={doc.url}>
        <a href={doc.url}>{doc.title || new URL(doc.url).pathname}</a>
      </li>)}</ul>
    </>}
    <p className="atlas-meta">Review the matched excerpts and catalog baseline in the CLI report.</p>
  </section>;
}
