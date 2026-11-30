# Firecrawl workload calculator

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
- The comparison page needs JavaScript to update estimates interactively.

## Maintain calculator evidence

Use source IDs and short excerpts for rate components, operational limits, plans, and billing terms. Update `review.reviewedOn` after reopening the source. Use `live-workflow-test` only for an actual run. When a source becomes unavailable, set the affected evidence to `illustrative` with a null review date. Keep prior expectations in dated test fixtures when vendor terms change. The calculator keeps credits and published subscription amounts in their original units.
