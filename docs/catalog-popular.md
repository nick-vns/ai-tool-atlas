# Popular AI Tools

The homepage shows up to 16 editorial selections below search. Both the homepage and the directory's **Collection → Popular** filter use the [same slug list](../src/lib/atlas/popular.ts). Published rows come from the configured source. In Supabase mode, permissions and the existing published-row predicate still apply. The editorial order is used only for an empty query inside the selection. Search terms are ranked within that bounded collection and the other directory filters still apply. The usual unfiltered search path and database schema are unchanged.

The browser tests check both modes, including category filtering after a Popular query, result order across two pages, mobile and desktop geometry, and image fallbacks. The local screenshots are in `out/catalog-popular/`.

## Marks and availability

The [asset inventory](catalog-quality/logos.json) records the 36 local drawing sources and applicable guidelines. The expanded set uses pinned Simple Icons art with per-icon metadata checked for license exceptions. The collection's CC0 dedication covers its artwork and does not grant trademark rights. Where owner terms require authorization or suitable art wasn't found, Atlas uses initials. Microsoft and OpenAI's published requirements were among the restrictions reviewed. The compact marks identify the listings and providers. ElevenLabs gets the clearance specified by its guidelines. The icons are local SVG files reconstructed using one validated numeric drawing path, and a failed product mark falls through to an available provider mark before using initials. [Collection license](https://github.com/simple-icons/simple-icons/blob/16.0.0/LICENSE.md) · [Collection disclaimer](https://github.com/simple-icons/simple-icons/blob/16.0.0/DISCLAIMER.md) · [Microsoft trademarks](https://www.microsoft.com/en-us/legal/intellectualproperty/trademarks) · [OpenAI brand guidelines](https://openai.com/brand/) · [ElevenLabs brand guidelines](https://elevenlabs.io/brand)

The 366 published listings cover 290 recorded provider identities. The registry currently resolves 17 listing-specific marks and 37 provider-mark placements. That is 54 placements, or 14.8% coverage. The other 312 listings use initials. The 80% target has not been reached.

The featured set can pick up published Nano Banana, Seedance, Veo, Kling or DeepSeek Chat if their slugs become public. Sora is excluded because its app and API were discontinued. Atlas now resolves Nano Banana aliases only to the proposed dedicated family slug and Windsurf to the proposed Devin Desktop slug. Neither aliases a different published offering. Cognition documents the Windsurf rename and continued JetBrains offering. Its hosted Devin agent stays a separate existing product. [Nano Banana documentation](https://aistudio.google.com/docs/image-generation) · [Devin Desktop FAQ](https://devin.ai/desktop) · [Sora discontinuation](https://help.openai.com/en/articles/20001152-what-to-know-about-the-sora-discontinuation)

## Editorial batch and local import

[Review the consolidated packet](../out/catalog-approval/quality-review.md) and [priority manifest](../out/catalog-approval/quality-popular-01.unsigned.json). It contains proposed fields for all 16 currently featured listings, plus major coverage additions. The combined package has 74 corrections to existing published listings, one draft revision, eight new candidates and 36 structured pricing records. Suno's recurring free allocation is recorded separately from its paid monthly and annual plans. ElevenLabs annual and monthly offers use regular rates without introductory discounts. Earlier verified plans stay in place. [Suno pricing](https://suno.com/pricing) · [ElevenLabs pricing](https://elevenlabs.io/pricing)

To prepare any subsequent batch, run `node scripts/catalog-quality-approval.mts prepare <selected-slugs>` with up to 40 explicitly selected slugs. The supplied priority manifest already identifies its records and binds them to the current package. Sign it only after checking the linked evidence. To sign, save a copy at `out/catalog-approval/quality-popular-01.json`, keep the approved rows, set `humanReview: true` and enter the actual review date as `reviewedOn`. Set `includePricing: true` only when you approve all structured prices in that row.

```sh
node scripts/catalog-quality-approval.mts apply out/catalog-approval/quality-popular-01.json
node scripts/catalog-quality-approval.mts apply out/catalog-approval/quality-popular-01.json --write
node scripts/catalog-validate.mts src/data/atlas.json
node -e 'const m=require("./out/catalog-approval/quality-popular-01.json"); require("node:child_process").execFileSync("npm",["run","catalog:batches","--",...m.listings.map(x=>x.slug)],{stdio:"inherit"})'
cat out/atlas-import/targeted/manifest.txt
```

In the disposable local editor, preview only the files in the generated manifest and resolve any reported conflicts before import. Verify the resulting records, counts and pricing signed out. Existing slugs should update in place. The public catalog is unchanged at 366 published and 19 drafts. No factual correction was applied in this milestone.
