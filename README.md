# AI Tool Atlas

A public directory that helps freelancers choose AI tools by **task**, **cost**, and **implementation effort**.

Milestone 1 covers a single task, *Track prices on public webpages*, using Firecrawl. It compares three approaches,
plus an optional fourth (Monitor in JSON mode), on credit usage, plan fit, and the work you still own.

The site is a static export: no account, database, runtime vendor calls, paid APIs, or secrets.

## Requirements

- Node.js **26.13.0** (pinned in `.nvmrc`; `nvm use` picks it up)
- npm 11 (ships with Node 26)

No environment variables are required.

## Getting started

```sh
nvm use                      # or install Node 26.13.0 another way
npm ci                       # install exact versions from package-lock.json
npm run dev                  # http://localhost:3000
```

To run the production build locally:

```sh
npm run build                # static export to out/, then verifies the export
npm run preview              # serves out/ at http://127.0.0.1:4173
```

Then open <http://127.0.0.1:4173/compare/?task=track-public-webpage-prices> directly. Direct navigation works for every route.

## Scripts

| Script             | What it does                                                                                       |
| ------------------ | -------------------------------------------------------------------------------------------------- |
| `npm run dev`      | Next.js dev server                                                                                 |
| `npm run lint`     | ESLint (Next core-web-vitals + TypeScript rules)                                                   |
| `npm run typecheck`| `tsc --noEmit`                                                                                     |
| `npm test`         | Vitest unit tests: pricing, catalog validation, search, URL state                                  |
| `npm run build`    | `next build` with `output: 'export'`, then `scripts/verify-export.mjs` checks `out/`               |
| `npm run preview`  | Dependency-free static server for `out/` on port 4173 (`PORT`/`HOST` override)                     |
| `npm run test:e2e` | Playwright against a fresh export. Builds, starts its own preview server, runs desktop and Pixel 7 projects |

First-time browser setup for e2e tests: `npx playwright install chromium`.

## Project layout

```
src/data/catalog.json          Canonical data: sources, tools, plans, operations, tasks
src/lib/catalog.ts             Schema validation (zod), integrity checks, coverage counts, lookups
src/lib/search.ts              Task search with synonyms and light stemming (no zod, for the client bundle)
src/lib/pricing.ts             Pure usage, limit, and plan-qualification logic
src/lib/compareState.ts        Shareable URL state; tolerant parsing of query parameters
src/app/page.tsx               Home: coverage count and task search
src/app/compare/page.tsx       Comparison page shell (client component inside Suspense)
src/app/catalog.json/route.ts  Static GET that emits out/catalog.json from the validated catalog
src/components/                TaskSearch and Comparison client components
scripts/preview.mjs            Static server used by `preview` and e2e tests
scripts/verify-export.mjs      Post-build export checks
tests/                         Unit tests (*.test.ts), browser tests (*.spec.ts), dated fixtures
```

## Editing the data

All prices live in **`src/data/catalog.json`**. It is the only source of truth. The UI, the calculator, and
`/catalog.json` all read the same validated object. Every import of `src/lib/catalog.ts` validates the data, so
invalid data fails `npm test`, `npm run typecheck`, and `npm run build`.

Record types:

- **sources**: one per vendor page. `url` must be `https://`. `review.type` is one of:
  - `documentation`: rates read from the vendor's published pages on `review.reviewedOn`
  - `live-workflow-test`: the workflow was actually run and the billing observed
  - `illustrative`: placeholder values. They never count toward reviewed coverage.
- **tools**: vendor-level data: `pricingSourceId` and `billingNotes` (assumptions about billing interval, retries,
  other usage, taxes, add-ons). `status: "reviewed"` counts toward coverage only if *every* source the tool's
  plans, rates, limits, and notes cite is non-illustrative with a review date.
- **plans**: monthly price and annual price per year (USD, excluding tax), `creditsPerMonth` (`null` = custom),
  pay-as-you-go terms, and the operations each plan offers.
- **operations**: one billable vendor operation (a tool can have several). `rateComponents` add up to credits per
  page check; set `credits: null` when no rate is published and the UI will show "Unknown" instead of guessing.
  `limits` encode published constraints (`maxChecksPerDay`, `maxPagesPerUnit`).
- **tasks**: user-facing jobs with `synonyms` for search and `approaches` (the selectable options). Each approach
  points at an operation and lists the steps the user owns.

Validation rejects duplicate IDs (across all record types), dangling references, non-HTTPS links, impossible
dates, reviewed sources without a date, duplicate synonyms, negative or fractional credits, and unknown fields.

### Evidence rules

1. Every rate component, limit, plan, and billing note cites a source by ID, with a short `evidence` quote.
2. Update `review.reviewedOn` only when you actually re-read the page. Use `live-workflow-test` only for a real run.
3. Credits and subscription dollars are kept separate. The site never converts credits to dollars with a
   flat rate. A dollar figure appears only as a published plan subscription price.
4. If a source becomes unavailable, mark it `illustrative` with `reviewedOn: null`. Coverage drops to zero for that
   tool, and the home page says the figures are illustrative.
5. If the vendor changes prices, update the catalog and keep historical expectations in a dated fixture under
   `tests/fixtures/`.

## How the estimate works

- **Billable checks** = pages × checks per day × days.
- **Credits per check** = sum of the operation's rate components. Total credits = billable checks × credits per check.
- **Plan fit** compares the most credits that can fall into one monthly billing period with each plan's monthly
  allowance: credits per day × min(days, 31). Firecrawl credits reset monthly even on annual billing, so this
  check is valid for both billing intervals. It assumes usage is spread evenly over the days. For scenarios longer
  than 31 days, the total is shown as usage only, and plan prices are per period, not a scenario total.
- Operation limits (Monitor: at most 288 checks per day at the 5-minute minimum interval; 50 targets per monitor)
  are checked. A blocked workload never qualifies a plan.

## Source review status (Milestone 1)

Documentation reviewed **2026-11-29** from:

- https://www.firecrawl.dev/pricing
- https://docs.firecrawl.dev/billing
- https://docs.firecrawl.dev/features/scrape
- https://docs.firecrawl.dev/features/llm-extract
- https://docs.firecrawl.dev/features/change-tracking
- https://docs.firecrawl.dev/features/monitoring

No live workflow test has been run, and no Firecrawl API was called.

### Reference rates in the brief vs. current documentation

The Milestone 1 brief expected 1,500 / 7,500 / 10,500 credits for 50 pages × 1 check/day × 30 days, which
implies 1 / 5 / 7 credits per check. Firecrawl's documentation, as reviewed, gives:

| Approach                                  | Documented credits per check            | 50 × 1 × 30 |
| ----------------------------------------- | --------------------------------------- | ----------- |
| Basic scrape + custom comparison          | 1 (scrape)                              | 1,500       |
| JSON extraction + custom comparison       | 1 + 4 (JSON format)                     | 7,500       |
| Monitor (git-diff) + deterministic parser | 1 per URL per check, git-diff +0        | 1,500       |
| Monitor (JSON mode), optional             | 1 + 4                                   | 7,500       |

The brief's values are kept as a dated illustrative fixture (`tests/fixtures/brief-reference-catalog.ts`), and a
unit test still reproduces 1,500 / 7,500 / 10,500 from them.

### Known limitations

- Monitor AI judging (+1 credit per changed page the judge validates) depends on how often pages change, so it is
  excluded and listed as an add-on.
- Pay-as-you-go top-ups and the "overage allowance" are described but not converted to dollars. The docs do not
  fully specify how they interact.
- Scale-plan rollover is described inconsistently (pricing page vs. billing docs) and is ignored in plan fit.
- Taxes are excluded. Firecrawl calculates local tax at checkout.
- The comparison page needs JavaScript (the workload comes from the URL on a static host).

## Deploying (static hosting)

`npm run build` writes a complete static site to `out/`. Any static host works:

- **Build command:** `npm ci && npm run build`
- **Output directory:** `out`
- **Node version:** from `.nvmrc` (26.13.0)
- **Environment variables:** none
- `trailingSlash: true` emits `compare/index.html`, so `/compare/` works without rewrites. Serve `404.html` for
  unknown paths, and serve `catalog.json` as `application/json`.

Next.js collects anonymous build telemetry by default. Set `NEXT_TELEMETRY_DISABLED=1` to opt out.
