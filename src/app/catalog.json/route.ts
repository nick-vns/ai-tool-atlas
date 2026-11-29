import { getPublicCatalog } from '@/lib/catalog';

// Rendered once at build time into out/catalog.json.
export const dynamic = 'force-static';

export function GET() {
  return Response.json(getPublicCatalog());
}
