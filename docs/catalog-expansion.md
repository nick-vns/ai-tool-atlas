# Catalog expansion

## Scope and counts

The milestone started at 91 published records on commit `6b2712d`. The canonical version 2 file now holds **385 records** with **91 published, 294 drafts, and zero archived**. The new records are structured research drafts. See the [batch publication workflow](catalog-publication.md) for current dispositions and approval instructions. All 91 original records are preserved. There are 115 more records to reach the 500-record target and 615 to reach the current 1,000-record cap.

The [review backlog](catalog-review-backlog.md) lists the drafts and a further 36 discovery dispositions. Those dispositions include alias consolidation, product overlap, limited source access, and leads needing fuller research. Category counts overlap when a product belongs in several categories.

| Category | Published | Draft |
| --- | ---: | ---: |
| AI agents | 17 | 37 |
| AI models | 18 | 35 |
| AI apps | 5 | 78 |
| AI coding tools | 11 | 22 |
| Media tools | 22 | 53 |
| Research tools | 7 | 50 |
| Developer infrastructure | 17 | 86 |
| Video editing | 5 | 2 |

## Research and identity checks

Discovery covered product sites, provider documentation, pricing pages, publisher-controlled GitHub repositories, and publisher-controlled Hugging Face model cards. Research was grouped by workflow, with small source requests and 40-record validation batches. Opened sources are dated in the canonical drafts. Each draft describes its inputs, output, fit, access, and at least one limitation using original wording. Evidence from an opened page remains unverified until an editor reviews it. A blocked page, minimal site shell, redirect to a different product, or ambiguous lifecycle can leave a product in the discovery portion of the backlog.

The canonical catalog checks stable slugs. This milestone also checked normalized product names, exact official URLs, owners, former names, and feature scope. Windsurf’s current Devin Desktop identity is covered within the Devin draft. The successor Microsoft Agent Framework has a draft, with AutoGen and Semantic Kernel linked as migration leads. A second GPT4All entry, a separate MusicGen entry overlapping AudioCraft, and the FinChat alias were also excluded. The combined Microsoft 365 Copilot draft covers the Copilot Chat discovery lead. The hosted Ollama offering needs scope review alongside the existing Ollama listing before splitting it.

Developer APIs and consumer apps can have separate records when they have different access, authentication, billing and use cases. Base, instruction, and distilled models warrant separate records when the distinction matters. Integrated features and minor checkpoints usually belong on the existing record. Check GitHub archival notices, project successors, release activity, and licensing before promoting source-based drafts.

## Evidence and publication rules

- A discovery lead has an official URL and review reason. A structured draft can also have a `checked_at` date and proposed fields. Keep `manually_verified` false and `verified_at` null when no editor has verified the claim.
- The pricing backlog holds provisional observations. The canonical draft stores unknown pricing until an editor reviews each paid, free, trial, or quote claim. Keep credits and usage units in their original terms. Check regional and annual-billing restrictions. A downloadable model still has hardware and operating costs.
- Confirm API access, authentication and integration prerequisites from official sources for the specific product and tier. The 49 drafts with a proposed API flag need explicit review. The other 245 carry an unconfirmed flag. Confirm commercial rights, data handling, and consent where applicable.
- Confirm an official setup path before adding a guide. Add the guide’s sources to reviewed listing evidence before publishing it. Record live testing only when someone performed an actual product run.
- Maintain the existing video editing comparison facts and their evidence. A drafted video editor can omit the optional structure while the editor checks captions, transcript editing, clip extraction, watermark, export, and free-access terms.
- Public bundled and Supabase reads return published records. Compare and guide routes use the same visibility rules. The editor exposes private records after authentication and allowlist checks.

The discovery backlog includes 45 direct pricing references. See the batch publication report for the follow-up source pass and additional pricing links. Review and confirm every proposed price. The remaining drafts need a current commercial terms or license source. The separate `npm run catalog:review` output identifies existing published pricing for review.

## Review and publish

1. Open the backlog row and locate its slug in [the canonical catalog](../src/data/atlas.json). Confirm identity, availability, claims and prerequisites. Keep a candidate in draft while material details are unclear.
2. Record the reviewer’s actual date in `checked_at` and `verified_at` on each approved source. Set its `manually_verified` flag to true and `verification_status` to `verified`. Set listing-level `verified_at` to the date of the matching reviewed listing evidence. Link approved pricing evidence by `pricing_key` and match each price’s review date.
3. Preserve the whole record, including pricing, evidence and guides. Set `status` to `published` only when the approved content is ready for visitors. Validate the canonical file and generate a targeted manifest against the catalog version already installed in the destination database.

   ```bash
   node scripts/catalog-validate.mts src/data/atlas.json
   npm run catalog:review
   npm run catalog:batches -- --since 6b2712d
   ```

   If the destination has a later reviewed baseline, substitute its Git ref. You can also pass explicit approved slugs to the generator. For this milestone the targeted manifest is empty. Old numbered files can remain in the generated directory after a smaller export. Use only the paths listed in the current manifest.

4. On disposable local Supabase, run `npx supabase start` and use a local editor account as documented in the [README](../README.md). In `/admin/`, open **Import JSON**, preview each manifest file, and import conflict-free batches in manifest order. On a blank database, use `npm run catalog:batches` first to generate the full published seed. The default generator is published-only. The catalog is capped at 1,000 records, each file is capped at 50 listings and 450,000 bytes, and public search pages have eight results.
5. After explicit hosted approval, repeat the preview and import from the hosted editor with the manifest generated for that destination. Check counts and conflicts before writing. Resolve conflicts against the actual hosted editorial state through a reviewed merge of the complete record.
6. In an anonymous window, verify the expected published record in search, direct detail, and comparison. Check a draft slug on the same routes. Verify pricing units, evidence and setup links. Sign in separately to confirm editor-only visibility.
7. To create the milestone commit after review, inspect the diff, run the checks, stage only the files from this milestone, and make one commit from the repository root.

   ```bash
   git diff --check
   git status --short
   git add README.md docs/architecture.md docs/catalog-expansion.md docs/catalog-review-backlog.md src/data/atlas.json scripts/catalog-batches.mts scripts/test-live.mts tests/atlas.test.ts tests/database.test.ts
   git diff --cached --stat
   git commit -m "Expand Atlas catalog research and review workflow"
   ```

## Maintenance and scaling

Keep discovery leads outside published data. Expand by gaps in actual tasks, then validate and review the new records in batches. Audit unknown or expired public pricing with `npm run catalog:review`. Recheck provider links, redirects, and lifecycle announcements before reusing old evidence. The backlog retains provisional rates until a human verifies them.

The guide index currently caps its hosted query at 100 guide rows. Review pagination for that view before publishing enough guides to reach the cap. Public search ranking differs between bundled token matching and PostgreSQL text search. There is no benchmark here for 500–1,000 published records or concurrent traffic.

The current taxonomy uses **Inference** for several distinct workflows that deserve clearer filters. Consider separate capabilities for music generation, embeddings and vector retrieval, evaluation and observability, document processing, and on-device vision. Confirm demand and database compatibility before adding enum values.

### Measurements

These are single-process or loopback observations from the development machine, without concurrent traffic.

- Canonical JSON at 385 records is 1,017,759 bytes. In one Node process, parse plus Zod validation took 18.53 ms on the first run and 7.26 ms median after warm-up.
- Embedded PostgreSQL held all 385 records, including the private drafts. Its median search call was 3.31 ms over 15 queries. The local Supabase search RPC median was 10.1 ms over 15 loopback queries with 91 published records and a temporary draft. The first RPC page was 21,714 bytes of JSON.
- Published search pages contain up to eight records regardless of how many drafts are stored. The guide-index cap and tests with large numbers of published records remain the next scaling questions.
- The normal Turbopack production build completed in 6.2 seconds wall time. The local Supabase browser run used the Webpack production build.
- The bundled directory measured 5.2 ms median over nine loopback responses spanning the first page, a video-editing search, and the last page. The first page produced 25,469 bytes of decoded HTML and 173,304 browser-reported encoded script bytes. It rendered eight listings. A sampled draft was absent from the payload and its direct route returned 404.
