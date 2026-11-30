# Catalog verification proposal

Status: pending approval. This proposal has no runtime or database effect.

## Why the public pages are sparse

The bundled and Supabase modes feed the same detail components. The bundled loader reads the canonical JSON. The database loader reads the published `atlas_listings.listing` projection, which includes the description, prices, sources and guides. For listings such as Ollama, Jupyter AI, Gemini, Perplexity and Claude, check the canonical record and the active source separately when investigating a missing field. A private proposal never enters either read path. A deployed database can also be behind the canonical JSON if approved changes have yet to be imported. Compare the existing database record and expected import fingerprint before replacing it.

Today a numeric price or free tier requires a verification date and matching manually verified price evidence. A dated listing verification, a sourced video-editing comparison fact and a published guide also have manual-source requirements. The validator and authorized database writers enforce these rules.

## Proposed policy

| Public label | What it means | Required record |
| --- | --- | --- |
| Unconfirmed | The claim lacks sufficient evidence | No numeric price or free-tier claim |
| Checked against official sources | An editor or research process inspected an official primary source | Official URL, precise supported claim, actual check date and provenance identifying automated or human source checking |
| Independently reviewed by an editor | A human editor independently reviewed the claim and evidence | Explicit review attestation and actual review date |

For prices, evidence must support the exact product and plan, currency, charge, billing interval or usage unit, and any material commitment. For enterprise quotes, cite the official quote requirement. Keep unknown prices unknown. A homepage alone is insufficient evidence for a price or technical claim. Source checking and independent review are recorded separately.

## Proposed compatibility and rollout

1. Introduce an opt-in version of the import envelope and additive nullable source-check metadata. Proposed fields are `source_checked_at` (date), `source_check_method` (automated or human), and `source_has_direct_official_evidence` (boolean). An official source means a provider-controlled document, pricing page, release announcement, repository or model card for the product. A single boolean attestation never substitutes for the linked URL, date, claim and validation of its price units.
2. Keep existing manual verification fields and their dates. Require an explicit human attestation before setting manual verification on an update. Legacy payloads and existing verification history retain their meaning. Use the same invariants in application validation and the transactional database authorizer.
3. Keep published views and RLS unchanged in scope. Extend the versioned projection with source-check metadata only for sources already eligible for public reading. Preserve import size limits, conflicts, provider-sharing rules and atomicity. Keep manual review for guides and video-editing comparisons unless a later proposal explicitly changes those requirements.
4. Verify round trips and permissions against a disposable database before any rollout. Test unsupported dates, missing price sources, invalid units, manual-review misrepresentation, stale writes and anonymous access to drafts. Expose separate display labels and support disabling new source-checked publications while retaining their provenance and audit history.

Approval is needed for this policy and versioning strategy before writing an executable migration or changing publication behavior. The current proposal package in `docs/catalog-quality/proposals.json` remains private.

## Product artwork

The optional registry lives in `src/components/ProductMedia.tsx`. The JupyterLab launcher preview is from the official [Jupyter AI agent chat guide](https://jupyter-ai.readthedocs.io/en/latest/users/chat/index.html#create-a-chat). Atlas stores a reduced WebP and redistributes the project’s BSD 3-Clause notice alongside it. The image and [upstream license](https://github.com/jupyterlab/jupyter-ai/blob/main/LICENSE) were checked on 2026-11-30.

The Firecrawl product icon uses the orange flame from the [official Firecrawl press kit](https://www.firecrawl.dev/press-brand#brand). The locally resized PNG preserves the original mark and colors. Reviewed 2026-11-30.

## Current review queue

The existing [correction proposals](catalog-quality/proposals.json) and [coverage package](catalog-quality/coverage.json) contain 83 distinct slugs. Keep the published revisions separate from new or already-draft candidates during approval. The public catalog has 366 published entries, of which seven render additional detail beyond their summary and restrictions. Of the 366, 287 have only unknown pricing and 25 have at least one verified numeric charge.

On 2026-11-30 I reopened the official pricing and capability sources below as priority follow-up references. These checks carry no editorial attestation and did not change the canonical catalog.

- DeepSeek API. Check each listed model’s input, caching and output units independently and keep API rates separate from chat-app pricing. [Official pricing](https://api-docs.deepseek.com/quick_start/pricing/).
- Suno. Compare continuing free access and subscription terms, then cross-check the commercial-use terms before approving changes. [Official pricing](https://suno.com/pricing).
- Nano Banana. Keep the image-model family separate from the Gemini application. Confirm identifiers against the linked model pages when reviewing the pending entry. [Google image-generation documentation](https://aistudio.google.com/docs/image-generation).

Recently Added was omitted because the canonical catalog has no addition dates and the public database view excludes insertion timestamps. The timestamp of a bulk import would also be misleading as an editorial addition date.
