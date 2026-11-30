# Public catalog presentation and coverage

The [Popular milestone](catalog-popular.md) supersedes the earlier icon counts, alias behavior and package totals below.

Atlas serves 366 published listings and 19 drafts. This change improves the public presentation and search without changing the verified catalog. The prepared factual changes are separate from the app.

## Product page and search

The trace covers Gemini, DeepSeek API, Tavily, Pinecone and Ollama. The bundled path parses the version 2 record. The Supabase path reads the same `listing` shape from the existing security-invoker view and explicitly requires published status. The browser regression checks the canonical overview and the distinct detail on all five public routes. There is no description truncation in the detail page. The page now presents the stored overview once and puts any additional copy under **What it does**. Pages with no published setup guide retain their official documentation link.

Both catalog modes resolve the priority product aliases through the same ordered slug list, then apply the normal filters. Database mode still reads these records from PostgreSQL. Family searches omit unavailable records, including drafts. **Nano Banana** searches surface the existing Gemini surfaces until the dedicated family listing is approved. **Windsurf** resolves to the existing Devin listing after Cognition's documented rename. Exact Seedance queries return an empty result until a published listing exists. This work does not change the SQL search function. General Supabase queries continue to use its existing full-text ranking. [Google image generation](https://aistudio.google.com/docs/image-generation) · [Devin Desktop FAQ](https://devin.ai/desktop)

## Icons

The [registry](../src/lib/atlas/logos.ts) looks up the product first, then the provider, then renders initials. Each glyph has a reserved footprint. The visible product name provides the accessible label and the duplicate icon is decorative. A failed image also falls back to initials. Icons are used in the directory, detail page, comparison headings and admin listings/editor. Homepage search navigates to the directory results.

| Local asset | Identification | Source |
| --- | --- | --- |
| `public/logos/ollama.svg` | Ollama | [Pinned Simple Icons asset](https://github.com/simple-icons/simple-icons/blob/16.0.0/icons/ollama.svg) |
| `public/logos/n8n.svg` | n8n | [Pinned Simple Icons asset](https://github.com/simple-icons/simple-icons/blob/16.0.0/icons/n8n.svg) |
| `public/logos/perplexity.svg` | Perplexity | [Pinned Simple Icons asset](https://github.com/simple-icons/simple-icons/blob/16.0.0/icons/perplexity.svg) |
| `public/logos/huggingface.svg` | Hugging Face provider | [Pinned Simple Icons asset](https://github.com/simple-icons/simple-icons/blob/16.0.0/icons/huggingface.svg) · [Provider brand assets](https://huggingface.co/brand) |
| `public/logos/vercel.svg` | Vercel provider | [Pinned Simple Icons asset](https://github.com/simple-icons/simple-icons/blob/16.0.0/icons/vercel.svg) · [Vercel brand guidelines](https://vercel.com/geist/brands) |

The five symbols use the pinned collection artwork, which is distributed under CC0 subject to exceptions and separate trademark restrictions. The marks are used for product identification and Vercel attribution is on the editorial page. The repository copies contain only a fixed SVG viewport and a validated numeric drawing path. [Collection license](https://github.com/simple-icons/simple-icons/blob/16.0.0/LICENSE.md) · [Collection disclaimer](https://github.com/simple-icons/simple-icons/blob/16.0.0/DISCLAIMER.md)

Current usage is 3 product-mark listings, 13 provider-mark listings, and 350 initials fallbacks. Provider assets are reused by reference. The website does not hotlink logo files.

## Editorial batch

Read the [single review packet](../out/catalog-approval/quality-review.md). It joins the [original 58 corrections](catalog-quality/proposals.json) with the [coverage and structured pricing additions](catalog-quality/coverage.json). There are 60 existing published corrections, one existing private draft revision, and seven proposed new records. Each correction is associated with a baseline digest. The approval manifest is associated with the digest of the full package. Prices are optional per row and remain unchanged unless explicitly included in the signed approval. The previous 21 free-text observations remain reference material and are not included as importable prices. The new package has 24 structured price rows for DeepSeek API, Nano Banana, Tavily and Workers AI.

The findings do not support a new Sora listing as an available product, and the provider records separate shutdown dates for the app and API. Tab-based or blocked provider pages are not a reason to invent a price. Kling's official site denied crawler access and Meta AI's consumer page returned 403. Qwen models are distinct from a standalone Qwen consumer app. Existing Luma, Hailuo and Udio drafts remain pending further scope or access confirmation. [OpenAI Sora discontinuation](https://help.openai.com/en/articles/20001152-what-to-know-about-the-sora-discontinuation) · [ByteDance Seed models](https://seed.bytedance.com/en/models) · [DeepSeek API pricing](https://api-docs.deepseek.com/quick_start/pricing/)

To prepare the first unsigned approval file:

```sh
mkdir -p out/catalog-approval
node scripts/catalog-quality-approval.mts prepare gemini gemini-api deepseek-chat deepseek-api nano-banana seedance seedream gpt-image tavily cloudflare-workers-ai veo microsoft-copilot higgsfield > out/catalog-approval/quality-01.unsigned.json
```

After an editor explicitly approves the selected listings and opens the linked sources, copy the manifest to `out/catalog-approval/quality-01.json`, keep only approved rows, and set `humanReview: true` and the actual `reviewedOn` date. Set `includePricing: true` only when every structured price in that row is approved. The same prepare command accepts any 1–40 distinct package slugs for later batches.

```sh
node scripts/catalog-quality-approval.mts apply out/catalog-approval/quality-01.json
node scripts/catalog-quality-approval.mts apply out/catalog-approval/quality-01.json --write
node scripts/catalog-validate.mts src/data/atlas.json
node -e 'const m=require("./out/catalog-approval/quality-01.json"); require("node:child_process").execFileSync("npm",["run","catalog:batches","--",...m.listings.map(x=>x.slug)],{stdio:"inherit"})'
cat out/atlas-import/targeted/manifest.txt
```

Only use the paths listed in the current manifest. Follow the [local Supabase setup](../README.md#enable-postgresql-and-the-editor), then use **Admin → Import JSON → Preview import** against that disposable database. Reconcile conflicts in the editor before importing. Verify the approved prices, dates and links on signed-out detail and comparison pages. Existing-slug updates must leave the count stable. Each newly published slug adds exactly one. Re-run publication research for any source or draft that changes during review.

## Evidence and verification status

The source pass reopened all 58 prior proposal primary links and 48 current catalog links for the major-product review. Link access alone does not validate every field or price. The review package records machine-assisted source checks separately from human approval. Existing publication policy and pricing evidence validation remain in effect.

There are 79 published records with at least one dated pricing record, including 25 with a reviewed numeric price. Another 287 contain only unknown prices. The old catalog has six descriptions that pass the non-repetition audit, and the presentation shows distinct additional detail on seven pages after removing duplicate copy. The deduplication changes what visitors see on 360 pages without changing the source records. Real content improvements and seven new slugs remain in the pending package.

Catalog validation and review, ESLint, TypeScript, and 27 Vitest checks passed. The production build and Playwright passed in both modes (40 local Supabase checks and 38 bundled checks, with four database-only bundled skips). Disposable local Supabase confirmed repeat-import behavior, authorization, and stable public count for a same-slug update. Screenshots are available in `out/catalog-presentation/`.
