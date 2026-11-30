# Atlas catalog quality review

The starting catalog at `fa66a21` has **385 records, 366 published and 19 drafts**. The live catalog file is unchanged. The proposed corrections are kept under `docs/catalog-quality/`, outside public assets and app imports.

## Baseline and proposed changes

| Metric | Published baseline | Private correction preview |
| --- | ---: | ---: |
| Published products | 366 | 366 |
| Missing description | 0 | 0 |
| Description starts by repeating the summary | 360 | 303 |
| Description passes the non-repetition check | 6 | 63 |
| Generic setup placeholder or missing specific prerequisite | 148 | 131 |
| Missing published implementation guide | 289 | 289 |
| Missing limitations, documentation URL or access method | 0 | 0 |
| Limitations flagged for specificity review | 167 | 176 |
| Only the broad Inference capability is assigned | 141 | 141 |
| Verified numeric pricing | 25 | 25 |
| Verified free access | 23 | 23 |
| Verified enterprise quote pricing | 3 | 3 |
| Only unknown pricing | 287 | 287 |
| Application rows with only unknown pricing | 169 | 169 |
| API service rows with only unknown pricing | 44 | 44 |
| API availability marked yes | 85 | 85 |
| API availability unknown | 281 | 281 |
| Open-source status unknown | 326 | 326 |
| Reviewed licensing evidence and open-source flag | 5 | 5 |
| No license evidence record | 361 | 361 |

See [baseline issue slugs](catalog-quality/baseline.json) and [preview metrics](catalog-quality/preview-metrics.json). These checks are screening rules. A non-repeating description can still need work. The limitation rule looks for qualifiers and review verbs; precise qualifications such as a platform-dependent rule can trigger it. Unknown application pricing gives a queue for subscription and free-tier research. It does not indicate that the products sell subscriptions. The license metric applies across all published rows, including proprietary products where an open-source license may be inapplicable.

The dated [progress register](catalog-quality/progress.json) covers all 366 published listings. One primary product or documentation URL was opened for each; Weaviate's initial documentation root timed out, and its database documentation loaded on retry. The register records 69 resolved redirects. Redirects identify links to review for continued product scope. The pass also opened 83 distinct first pricing references assigned to 86 listings. Of those pages, 82 were readable, covering 85 listings. Tabnine's first linked pricing page was unavailable on this pass. Reachable pages do not prove that the advertised plan applies to a catalog record.

## Research completed and pending

- **58** listings have structured, schema-validated proposals in [two review batches](catalog-quality/proposals.json). Batch 1 has 36 records and batch 2 has 22. Each proposal binds to the public record it was researched against and includes a dated primary source. Examples include distinct use cases and authentication for API products, separate scope for Hugging Face’s shared inference and dedicated endpoints, and setup details for document processing and transcription.
- **21 selected pricing observations across 9 listings** are recorded with the plan or model, original units, billing terms, source and date. Examples include Tavily's monthly allocation and per-credit metering, model-specific Claude cache charges, and Deepgram's annual commitment and introductory credit. The observation records stay private pending review. Introductory credits are not mapped to the existing free-tier flag. [Tavily pricing](https://docs.tavily.com/documentation/api-credits) · [Claude pricing](https://platform.claude.com/docs/en/about-claude/pricing) · [Deepgram pricing](https://deepgram.com/pricing)
- **Five** repository licenses were opened and recorded for pgvector, Qdrant, Docling, SGLang and LiveKit Agents. The review notes distinguish library or server code from model and managed-service terms.
- **308** listings have an initial source pass and still need structured corrections. All 366 still need some deeper verification. **Zero** have completed the full pricing, licensing, capability, and access audit. **Zero** proposals were approved or publicly updated. The 58 previews improve copy and setup without altering any published pricing or reviewed evidence.


| Listing | Original gap | Proposed improvement |
| --- | --- | --- |
| Tavily | General search and extraction description with a generic billing caveat | Separates Search from Extract and specifies API-key setup, basic and advanced credit costs, and the recurring allocation in the private pricing notes |
| Claude API | Broad model call description without setup detail | Explains the Messages and tool-request flow, API-key prerequisite, and standard input, output, and cache meters for a named model |
| Docling | Short description of structured text and layout | Describes a document-to-structured-output workflow, distinguishes scanned inputs, and links the code license separately from model terms |
| ResearchRabbit | Brief mention of related papers and a citation graph | Explains how to seed a collection, what recommendations return, and why a graph alone cannot establish search completeness |

Continue from rows marked `initial-source-pass`. Prioritize unknown prices joined to readable linked pricing pages, then select an official pricing source for each row without one. Record the difference between unavailable, quote-based, and ambiguous plans before approving a change. Recheck regional access and account prerequisites against product-specific docs. A schema-approved capability or existing boolean flag can still be wrong; the source pass did not resolve those cases across the catalog.

**Proposed taxonomy for later review.** The current Inference label also covers vector retrieval, document conversion, observability and evaluation. Agent frameworks often use Orchestration for both pipelines and conversation workflows. Review those functions separately before considering new filter values. No taxonomy or database change was made.

## Review, approve and prepare targeted imports

Inspect only the records you intend to sign off on. The preview command prints their current and proposed fields together with source notes and pricing observations.

```sh
node scripts/catalog-quality.mts audit
node scripts/catalog-quality.mts validate
node scripts/catalog-quality.mts show tavily quizlet
```

The existing `catalog-approve.mts approve` command is for publishing reviewed drafts and deliberately refuses to replace a published record's different approval. For one-off published corrections, the existing editor offers **Edit listing → Save listing** on disposable local Supabase. For a batch, prepare full reviewed records in the canonical file and use the import workflow below. Review each correction against its source first. Start with the full current listing; copy the reviewed fields from the preview into it, keep the published status and original slug, and retain existing prices, evidence and guides unless your approval explicitly replaces them. Add dated evidence for the new claims. Enter numeric rates or a free plan only with a distinct price key and matching manually verified pricing evidence dated on the actual review day. Keep the existing sources and their dates. The editor's JSON form and database validate the complete record. Keep newer editorial changes and resolve any mismatch against the existing record before saving.

To prepare a repeatable targeted batch, apply the explicitly approved edits to the canonical records, then run the generator with the exact approved slugs. The following example assumes both records were independently approved and their canonical edits have already been made.

```sh
node scripts/catalog-validate.mts src/data/atlas.json
npm run catalog:review
npm run catalog:batches -- tavily quizlet
cat out/atlas-import/targeted/manifest.txt
```

Preview the files listed in the manifest in **Admin → Import JSON** on the disposable local stack. Check that intended existing rows show as updates. Import only after the preview shows no unresolved conflicts. Reimport and confirm unchanged rows. Check the signed-out directory, detail, pricing filters, and comparisons and confirm the public count stays at 366. Only approved changes should appear. There are no approved corrections in this milestone and no import files were generated for these proposals. The proposal data has no app route or import generator entry point.

## Checks

The automated checks cover preserved slugs and reviewed evidence, unchanged prices and guides in previews, rejection of unverified numeric and free pricing, explicit billing intervals and API meters, draft privacy, and an update of an existing published row without duplicating it. Catalog validation, proposal validation, catalog review, ESLint, TypeScript and 25 Vitest checks passed. Both production builds passed. Playwright passed 34 checks against disposable local Supabase and 32 in bundled mode, with four database-only checks skipped in bundled mode. The local Supabase runner confirmed 366 published records, anonymous and non-editor restrictions, repeat import behavior, and an updated synthetic listing with no change in public count across the update. No real correction was applied.
