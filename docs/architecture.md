# Architecture

## Request paths

The Next.js App Router renders the directory and details on the server. When Supabase is configured, public requests use its public API key without a user session. Search uses weighted PostgreSQL full-text search over the name, description, taxonomy, provider, integrations, best-use text and access. Search tries all terms first and ranks partial matches when no listing matches the full query. A GIN index covers published tools. Filters intersect through taxonomy and pricing joins, with an eight-item page sorted by rank, name, then slug. The credential-free preview uses bundled JSON and token matching. It shares filters and pagination with the live catalog, and its search ranking may differ from PostgreSQL. The catalog module validates the canonical snapshot on load, selects published records, and sends only the current page of list results across the client boundary.

The comparison URL contains up to five stable tool slugs. The directory preserves the selection for the browser tab across filtering, pagination, and reloads. Detail and guide routes use stable slugs and metadata.

## Database and access

The migration creates the requested normalized providers, tools, categories, capabilities, join tables, prices, sources, and guides. It also adds the following fields and functions.

- Pricing scope, region, credits and a stable per-tool key let the import preserve provider units and attach source evidence predictably. A compound foreign key keeps pricing evidence attached to the correct tool.
- Evidence records identify the fields they support and distinguish checked dates, verification dates, and manual verification. Guide rows store plain-text steps and official references. Tool slugs remain stable across upserts and archive.
- `atlas_listings` uses caller permissions and row policies to assemble a structured listing. RLS hides unpublished tools, child records, and unpublished guides. Anonymous and authenticated roles have read grants and no direct table writes.
- The editor uses Supabase Auth cookie sessions, server-side identity checks, and a private UUID allowlist. The single write RPC checks authorization again in PostgreSQL and invokes a private transactional writer. Supabase Auth handles password sign-in, with a per-instance sign-in limit and a database limit of 20 successful mutation requests per admin per minute. Credential and quota rows live outside Data API schemas.
- Zod validates known enums, safe links, evidence references, field lengths, and file limits. The DB enforces relationships and pricing constraints. The metadata CLI makes a bounded HTTPS request to a fixed provider and refuses redirects. The runtime never fetches URLs editors submit as evidence.

The admin editor uses the same structured JSON schema as the import pipeline. The writer serializes edits and import conflict checks. Batch imports track a hash of the last imported record, reject editor changes and newer review dates, and offer a preview that rolls back the transaction. Existing provider websites are shared and are preserved during batch imports. The catalog is curated by editors, and the metadata CLI only produces drafts. No public signup, checkout, background scraping, or automated price verification runs in the app.
