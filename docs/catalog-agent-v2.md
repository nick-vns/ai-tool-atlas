# Atlas catalog research agent

The Node 26 CLI audits published listings, retrieves official pages, and optionally analyzes short excerpts with the Responses API. The app reads the ordinary bundled catalog or the existing published Supabase view. Public requests never run the agent, read its ledger, or load proposals. The optional development preview is inside the authenticated editor. The database schema and RLS policies are unchanged.

## Local workflow

Run from the repository root. Review the source sites’ terms before retrieval. The crawler uses a named user agent, checks robots.txt, and skips access controls and unvalidated destinations.

```sh
npm run catalog:agent -- --audit
npm run catalog:agent -- --limit=3
npm run catalog:agent -- --budget
npm run catalog:agent -- --slug=crewai --retrieve
npm run catalog:agent -- --report
```

The first, second, third, and fifth commands make no network calls. The fourth performs free HTTP retrieval and records excerpts, candidates, cache hits and failures under ignored `out/catalog-agent/`. V1 pilot results remain available under `results/` for historical review. They cannot be used as V2 evidence because their source list could include pages that were never opened.

V2 pins DNS to validated public IPv4 for each HTTPS request and rechecks redirects against the exact catalog hosts or repository paths. Pages without usable HTML or text are unresolved. Rendering JavaScript, traversing to new subdomains, accessing IPv6-only sites, and signing in are outside the crawler’s scope. The crawler extracts page metadata, short text excerpts, selected structured metadata and targeted links. Asset labels are discovery signals. An Open Graph image is marketing imagery even when a provider uses its logo within it.

## Paid execution and spending controls

The default is disabled. After approving an explicit request and dollar maximum, set a local server-side key and enable the CLI for the selected slug. Example for one request:

```sh
ATLAS_AGENT_ENABLED=1 npm run catalog:agent -- --slug=crewai --limit=1 --run
```

V2 pins GPT-5.4 mini to its 2026-03-17 snapshot. At documented rates of $0.75 input, $0.075 cached input, and $4.50 output per million tokens, the reservation is **$0.31125 per request** with the default 2,500 output-token cap. This uses 400,000 uncached input tokens as a conservative bound. Actual evidence is capped at six short pages and the request body at 75 KB. Three calls reserve up to **$0.93375** before reconciliation. These are application estimates. Billing terms and provider limits apply independently. [Official model rates and supported features](https://developers.openai.com/api/docs/models/gpt-5.4-mini).

The SQLite ledger uses integer micro-dollars, UTC days and months, and a write transaction around account checks and request reservations. Keep the ledger on a local disk, and use the same checkout and ledger for concurrent processes. Do not clear it to reset usage. Missing usage, timeouts, and interrupted requests keep their full reservation. Prior V1 usage is outside the V2 ledger. Check provider usage before authorizing a run across the transition. Paid tool calls are disabled. Enabling the fallback setting blocks paid execution until a reliable upper bound for web-search usage is implemented. No implicit paid retries occur.

The environment variables and defaults are in `.env.example`. Runs have five request allowances, five per UTC day and 20 per UTC month, with estimated limits of $1 and $5. Older local settings that exceed two workers or 2,500 output tokens must be corrected before running or inspecting the budget. Stop new reservations by setting `ATLAS_AGENT_SHUTDOWN=1` before invocation or by creating `out/catalog-agent/STOP` for an existing process. This does not cancel an already transmitted request.

A successful cached result is reused until its catalog baseline or freshness limit changes. Use `--retry-incomplete` to refresh results that lack description, pricing or other reported information. The same product, baseline and evidence set cannot be charged twice within the same UTC day. A later operator invocation can retry when allowances permit.

## Review and publish descriptions

Review `out/catalog-agent/review.json` and the matched exact excerpts in `results-v2/<slug>.json`. A verbatim excerpt proves the source was present. It does not prove that the model's interpretation, currency mapping or product attribution is correct. Numeric observations require the number and original units, and remain private review material.

```sh
npm run catalog:agent -- --prepare --slug=reviewed-listing
# After independent human review, set humanReview to true and reviewedOn to the actual UTC review date.
npm run catalog:agent -- --apply --approval=out/catalog-agent/approval.json --dry-run
npm run catalog:agent -- --apply --approval=out/catalog-agent/approval.json
node scripts/catalog-validate.mts src/data/atlas.json
npm run catalog:batches -- reviewed-listing
```

Use repeated `--slug` options to prepare one approval for up to 40 published records. Apply validates the package digest and full listing baseline, then reuses the existing human editorial approval implementation. It only updates eligible summary, description and best-for fields. Existing manually reviewed listing copy, prices, guides, identity, and publication status are protected. Pricing, capabilities, licensing and other structured observations need separate editorial review using the existing tools. The CLI writes the canonical JSON atomically and can be rerun with the same approval. A configured Supabase instance still needs a reviewed import. For a disposable local stack, seed it if necessary, sign into the catalog editor and use **Import JSON** with the files listed in `out/atlas-import/targeted/manifest.txt`. Resolve import conflicts in the editor. Production import requires a separate explicit decision.

## Stage approved assets

The review report lists source IDs, asset URLs and candidate types. A human reviewer must independently check the product association, permission, original MIME type and license terms, and save a permitted raster file locally. Create a JSON array with `url`, `file`, `kind` (product-logo, screenshot or favicon), `mime`, `permissionUrl`, `permission`, and `reviewedOn` for each reviewed asset.

```sh
npm run catalog:agent -- --slug=reviewed-listing --asset-manifest=out/catalog-agent/asset-approval.json
```

Atlas checks the current catalog baseline and exact candidate. The staging command validates the raster signature, dimensions and MIME type, decodes and re-encodes static PNG, and deduplicates by content hash. It refuses SVGs and never puts files under public paths. To publish a staged file, add it to the existing `public/logos/` and `src/lib/atlas/logos.ts` registry or to `public/product-media/` and `src/components/ProductMedia.tsx`. Retain its permission and source information in the attribution inventory. No remote image is fetched by a public page.

## Verification

```sh
npm run lint
npm run typecheck
npm run test
NEXT_PUBLIC_SUPABASE_URL='' NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY='' NEXT_PUBLIC_SUPABASE_ANON_KEY='' npm run build
NEXT_PUBLIC_SUPABASE_URL='' NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY='' NEXT_PUBLIC_SUPABASE_ANON_KEY='' ATLAS_TEST_ADMIN_EMAIL='' ATLAS_TEST_ADMIN_PASSWORD='' npm run test:e2e
npx supabase start
npm run test:live
```

The unit tests use mock Responses API replies and historical catalog fixtures. The live test runner checks the local Supabase endpoint is loopback and exercises the existing published read and admin flows. A deployed research service will need a shared transactional budget ledger, global scheduling, authorization and provider-side alerts before exposing on-demand execution.

## CrewAI pilot review

The CrewAI pilot pins the official framework concept pages and the separate AMP documentation. Its only eligible change replaces repetitive description text that has no separately reviewed description evidence. Existing summary, best-for copy, prices, and other reviewed fields stay protected. Run `npm run catalog:agent -- --apply --dry-run --slug=crewai` for an unsigned before-and-after preview. This does not apply the approval path or attest human review. For an actual approval, use the signed-manifest steps above.

## V2.2 bulk preflight and review

Retrieve a batch with paid execution disabled and review the saved coverage before authorizing a run:

```sh
ATLAS_AGENT_ENABLED=0 ATLAS_AGENT_CONCURRENCY=2 ATLAS_AGENT_MAX_OUTPUT_TOKENS=2500 \
  npm run catalog:agent -- --limit=10 --retrieve
ATLAS_AGENT_MAX_OUTPUT_TOKENS=2500 npm run catalog:agent -- --limit=10
npm run catalog:agent -- --asset-coverage
npm run catalog:agent -- --report
```

The preflight in `out/catalog-agent/preflight/<slug>.json` records sufficient, partial, missing, and already adequate fields, plus exact failed requests. The classifications rank retrieval and decide eligibility. They are heuristics and do not verify factual claims. The agent prioritizes same-site links relevant to gaps, keeps versioned paths, and deduplicates equivalent excerpts. A run makes no paid request for a listing with no eligible field, and the answer is restricted to eligible fields. The new response schema requires independently cited description sentences. The validator drops bad sentences and reconstructs the remaining description. The saved CrewAI V2.1 result keeps its original evidence format and remains reviewable. Existing useful descriptions are protected, and normalized duplicate descriptions are rejected.

Use repeated `--slug` arguments to prepare a single unsigned approval for multiple listings. Each selection contains a `fields` array. Remove any fields or listings you decline. After independent review, set `humanReview` to true and enter the actual UTC review date. Keep `includePricing` false for this workflow. The package contains current and proposed copy, per-field source links and snippets, prices, logo candidates and unresolved fields. Apply checks the package digest, full per-listing baseline, regenerated evidence and selected fields. It generates targeted batches at `out/atlas-import/targeted/manifest.txt` when it writes the canonical catalog. Pricing observations are available in the consolidated report for the existing pricing review workflow.

### Install a permission-reviewed logo

Use an approved official candidate classified as `product-logo` or `favicon`. Screenshots, diagrams and Open Graph images are excluded. The approval file contains `humanReview: true`, the research result’s `baseDigest`, and an `asset` object in the staging format above. Add the lowercase SHA-256 of the original file as `asset.sha256`. Validate and preview:

```sh
npm run catalog:agent -- --slug=example --asset-manifest=out/catalog-agent/logo-approval.json --install-logo --dry-run
```

After confirming the result, repeat without `--dry-run`. The installer writes a content-addressed PNG and updates the existing logo lookup through `src/data/approved-research-logos.json`, including its source and permission record. It protects existing product assets and reuses identical PNGs. Provider logos remain available as fallback. The dry run only writes private staging files.

### V2.2 request estimates

The existing ledger is retained. V2.2 adds a table for original reservations. Each request reserves one input token per byte of its full serialized JSON plus 4,096 tokens for provider framing. It assumes uncached input, a maximum of 75,000 serialized bytes, the configured output cap, the pinned model rate, and no tools. This is an estimate because provider framing is not contractually bounded. A request with uncertain usage keeps its reservation. If reported cost exceeds the estimate, the ledger records the cost and the agent creates the emergency stop marker. At 2,500 output tokens the maximum estimated reservation is $0.070572 per request or $0.705720 for ten. Identical V2.2 evidence and catalog baselines share a persistent reservation key across days. Retry requires changed evidence or baseline and fresh authorization. The CLI stops dispatching new requests on exhausted budget, emergency stop, or provider authorization or quota failure; a request already reserved may complete.

For an explicitly authorized ten-request run, set run and UTC-day request limits to at least ten and confirm the monthly allowance and remaining dollar budget. Keep paid fallback disabled. No estimate constitutes permission to spend.

## V2.4 local editorial review

Start disposable Supabase and configure the app with its loopback API URL and publishable key. Run `ATLAS_AGENT_PREVIEW=1 npm run dev -- --hostname 127.0.0.1 --port 3000` and sign in at `http://127.0.0.1:3000/admin/?review=1` with an existing local catalog editor. The review action is available only in development with a local configured database and an authenticated editor.

Use **Preview selected changes** to review prices and descriptions across products. Select fields individually and leave unresolved items pending. Confirm independent review before applying. The server checks the catalog and package again, applies the existing quality approval rules and records the selected field rejections in a private receipt. Successful application writes the local canonical catalog and emits `out/atlas-import/targeted/manifest.txt`. Use **Import JSON** in the same local editor and review the database import preview before confirming. The research review action does not perform a database import.

Regenerate the private evidence packet and ranked queue with `node scripts/catalog-editorial.mts`. It consolidates the current agent package and records why historical packages are excluded. Historical matching copy needs no second approval. Before reviewing a changed agent package, regenerate it with `npm run catalog:agent -- --report`. Both report commands are offline. The review page does not require hand editing any manifest.

AIVA’s three plans and Beautiful.ai’s enterprise quote are offered as four separate fields. Existing verified prices remain untouched. The inspected Graphite favicon is shown in the permission queue with its official source. Asset publishing continues to use the existing installer after permission review.
