import { z } from 'zod';
import { getListing, publishedBySlugs, suggestListings } from '@/lib/atlas/data';
import { previewDetails, toolSummary } from '@/lib/atlas/discovery';
import { slug } from '@/lib/atlas/schema';

const query = z.union([
  z.strictObject({ q: z.string().trim().min(2).max(120) }),
  z.strictObject({ slug }),
  z.strictObject({ saved: z.string().max(3000).transform(value => value.split(',')).pipe(z.array(slug).min(1).max(36)) }),
]);

export async function GET(request: Request) {
  const params = query.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (!params.success) return Response.json({ error: 'Invalid discovery request' }, { status: 400 });
  try {
    const input = params.data;
    if ('slug' in input) {
      const tool = await getListing(input.slug);
      return tool?.status === 'published' ? Response.json(previewDetails(tool)) : Response.json(null, { status: 404 });
    }
    if ('saved' in input) {
      const tools = await publishedBySlugs([...new Set(input.saved)]);
      return Response.json(tools.map(toolSummary));
    }
    return Response.json((await suggestListings(input.q)).map(toolSummary));
  } catch {
    return Response.json({ error: 'Catalog unavailable' }, { status: 503 });
  }
}
