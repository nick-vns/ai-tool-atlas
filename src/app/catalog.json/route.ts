import { getPublicCatalog } from '@/lib/catalog';

// Legacy workload calculator data, rendered once at build time.
export const dynamic = 'force-static';

export function GET() {
  return Response.json(getPublicCatalog());
}
