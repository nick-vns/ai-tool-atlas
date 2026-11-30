# Catalog publication

The official-source pass covered all 294 drafts. The [review register](catalog-publication-review.json) records a disposition, case notes and a content fingerprint for each listing. The report generator joins that register with the canonical record so editors see its proposed description, evidence, price, categories, access, API status and limitations together.

The register has 275 candidates ready for human approval, 18 needing more research, and one discontinued product. No duplicate or insufficient-evidence dispositions remain after follow-up. The bundled directory still exposes 91 published records.

A ready disposition means there is sufficient accessible first-party material to start editorial review. Confirm the actual product and claims before approving each slug. The source pass covered official landing pages, documentation, repositories and model cards, plus 61 pricing URLs, of which 58 returned readable content. A reachable page can leave individual plan terms, API entitlements or runtime limits unresolved. The source pass did not include account creation or live product testing. Confirm current availability and setup for your intended region. Keep pricing unconfirmed until official terms support complete price details. The [pricing backlog](catalog-review-backlog.md) retains proposed figures for a separate pricing review.

## Review and publish a batch

From the repository root, generate the report. It contains eight batches with up to 40 listings each.

```sh
mkdir -p out/catalog-approval
node scripts/catalog-approve.mts report > out/catalog-approval/review.md
```

Open the report and the official evidence for each product you can approve. Check identity, function, access, prerequisites and limitations. Leave an uncertain listing out of the manifest. Choose 1–40 approved slugs from the report. Substitute those slugs for the examples below.

```sh
node scripts/catalog-approve.mts prepare make botpress > out/catalog-approval/batch-01.json
```

The file starts with an unsigned attestation. Set `humanReview` to `true` only after reviewing every included listing and set `reviewedOn` to the actual date in `YYYY-MM-DD` format. Each row must include its primary evidence URL. You can add other checked non-pricing evidence URLs you personally reviewed. The digest binds approval to the listing content you saw, including prices and source references.

```sh
node scripts/catalog-approve.mts approve out/catalog-approval/batch-01.json --dry-run
node scripts/catalog-approve.mts approve out/catalog-approval/batch-01.json --apply
node scripts/catalog-validate.mts src/data/atlas.json
npm run catalog:batches -- make botpress
cat out/atlas-import/targeted/manifest.txt
```

Use the same slugs for targeted import generation. A second application of the same approval leaves the catalog unchanged. Each run validates the entire selection before writing. Newly changed records or unresolved dispositions require another source and editorial pass. For an updated record, reconcile its claims, set a supported disposition and refresh that row’s fingerprint using `materialDigest` with the schema-parsed record. The report marks drift immediately. Keep pricing evidence separate and follow [catalog expansion guidance](catalog-expansion.md) when confirming amounts, tiers or billing terms.

## Import into disposable local Supabase

Start Docker and run `npx supabase start`. Set the loopback project URL and local publishable key using the [local setup instructions](../README.md#enable-postgresql-and-the-editor). Start the app with `npm run dev` and sign in at `/admin/` as an allowlisted editor. If the database is empty, seed the existing published catalog first with the full manifest from `npm run catalog:batches`.

For an already seeded database, use only the files listed in `out/atlas-import/targeted/manifest.txt`. For each file, choose **Import JSON**, then **Preview import**. Reconcile any conflict against the current database record. After a conflict-free preview, select **Import catalog**. Run the same file again to confirm all rows are unchanged. In a signed-out browser, check the public count, search for approved products, open their detail pages, and compare them against an existing tool. Also check that an omitted draft stays hidden.

Use `npm run test:live` for the disposable Auth and PostgreSQL regression suite. The live runner enforces a loopback project URL.
