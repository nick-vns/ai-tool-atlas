# AI Atlas

AI Atlas is a public research directory for comparing AI products by task, cost, capabilities, and setup. Visitors can filter by access type or category, compare up to five listings, and follow links to official documentation and pricing. Authorized editors manage listings through Supabase Auth.

## Start locally

Use Node.js **26.13.0** from `.nvmrc` and the locked npm dependencies.

```bash
npm ci
npm run dev
```

Open http://localhost:3000. With the Supabase settings unset, the app serves a read-only bundled snapshot of **91 published listings**. The canonical catalog also holds **294 editor-review drafts** for **385 total records**. Public routes filter out drafts. With Supabase configured, public reads go to PostgreSQL and database outages show an error. Next.js requires a server for the directory, comparison, and editor.

### Enable PostgreSQL and the editor

1. Start Docker and run `npx supabase start` from this checkout. The CLI applies the migrations in [supabase/migrations](supabase/migrations). Use `npx supabase migration list` to inspect the local history and `npx supabase migration up` to apply pending migrations.
2. Copy `.env.example` to `.env.local`. Fill in the local Project URL and publishable key printed by Supabase. Restart Next.js to load the settings.
3. In Supabase Studio under **Authentication → Users**, create an account, confirm the email, and record the Auth user UUID. In Studio's SQL editor, substitute that UUID in the following statement.

   ```sql
   insert into atlas_private.admins (user_id)
   values ('00000000-0000-4000-8000-000000000000')
   on conflict do nothing;
   ```

4. Sign into `/admin/`. Generate the import files with `npm run catalog:batches`. Upload the files in the order below using **Import JSON → Preview import → Import catalog**. A fresh database should show **91 tools** at `/directory/`.

| Environment variable                                                       | Purpose                                                              |
| -------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| `NEXT_PUBLIC_SUPABASE_URL`                                                 | The Supabase project URL.                                            |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`                                     | Public Data API and Auth key.                                        |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY`                                            | Legacy alternative to the publishable key.                           |
| `ATLAS_TEST_ADMIN_EMAIL`, `ATLAS_TEST_ADMIN_PASSWORD`, `ATLAS_TEST_RUN_ID` | Disposable credentials and run ID set by the local live test runner. |

The app uses only the public project settings and the editor's authenticated session. The live runner reads the local service-role key in memory to provision and remove a disposable test user.

## Edit and import catalog data

[src/data/atlas.json](src/data/atlas.json) is the canonical version 2 catalog. Use `summary` for the directory introduction, `description` for inputs and outputs, `best_for` for the task and audience, and `restrictions` for limitations. `access_methods` describes how visitors use the product, and `deployment_options` describes where it runs. Use `prerequisites`, `docs_url`, and `guides` for setup.

- Keep each slug permanent. Reuse the full listing when updating a price, source, or guide. Imported child collections replace the previous collections for that slug.
- Use separate `prices` rows for different scopes or units. Keep the provider's currency, billing interval, usage unit and limits. Flag annual commitments and distinguish trial allowances from continuing free tiers. An unknown amount is null and displays **Pricing unconfirmed**.
- Connect pricing evidence in `sources` through `pricing_key`. List the fields supported by each official source. Record the review date only after opening and checking the relevant material. Publish guides only after adding verified official references. Keep listings with unsupported material claims in draft.
- Run `npm run catalog:review` to print the bundled prices that are unknown, undated, or older than 90 days, along with their links. For hosted edits, use the pricing-specific audit query below in the project SQL editor. **Stale listings** in the app tracks listing-level reviews.

```sql
select t.slug, p.key, p.verified_at
from public.pricing_plans p
join public.tools t on t.id = p.tool_id
where t.status = 'published'
  and (p.pricing_type = 'unknown' or p.verified_at is null
    or p.verified_at < current_date - 90)
order by p.verified_at nulls first, t.slug, p.key;
```

Generate and validate import batches.

```bash
node scripts/catalog-validate.mts src/data/atlas.json
npm run catalog:batches
```

Upload in this order:

1. `out/atlas-import/atlas-001.json` (50 listings)
2. `out/atlas-import/atlas-002.json` (41 listings)

`out/atlas-import/manifest.txt` lists the files from the current run. Each file holds 1–50 listings and at most 450,000 bytes. The generator includes only published records, validates each batch, and preserves catalog order. Use `npm run catalog:batches -- --since <git-ref>` for published-only changes since a reviewed baseline. An empty targeted manifest means there is nothing to import. Batches are generated build artifacts. To add the next batch, edit the canonical file, run validation and generation, and use the new manifest. To generate files for specific published slugs, run `npm run catalog:batches -- slug-one slug-two`. These files and their manifest go under `out/atlas-import/targeted/`.

The importer commits each file as one transaction. Preview lists counts and conflicts. Imports protect listings predating import tracking, listings edited or archived outside a batch, and listings with newer matching evidence dates. Existing provider websites are retained because provider metadata is shared across listings. Rerunning an unchanged import preserves counts and slugs. For a conflict, compare the hosted record with the full intended listing and merge it in the editor, or generate a batch without that slug. Keep any reviewed hosted changes in the canonical JSON when they should ship in the bundled snapshot.

### Review the expansion catalog

Use the [batch approval and local import instructions](docs/catalog-publication.md) to review and publish explicitly selected drafts. Start with the [review backlog](docs/catalog-review-backlog.md) and [research and publication workflow](docs/catalog-expansion.md). Open the provider evidence before setting verification dates, and confirm pricing units and plans before entering numeric prices or free-tier flags. The expanded research records are drafts. The current targeted manifest against the milestone baseline is empty.

### Add Video editing to an already seeded project

After the forward migration `20261130010611_atlas_video_editing.sql` is applied, generate the five-listing update.

```bash
npm run catalog:batches -- descript veed kapwing opusclip adobe-premiere-pro
node scripts/catalog-validate.mts out/atlas-import/targeted/atlas-001.json
```

Preview and import only `out/atlas-import/targeted/atlas-001.json`. The five editors are also filed under **Media tools**. The optional `video_editing` field holds comparison facts with explicit verification status and links to dated listing evidence.

### Optional model draft

```bash
npm run --silent catalog:model -- Qwen/Qwen2.5-7B-Instruct > qwen-draft.json
```

The Hugging Face metadata importer produces one version 2 draft. Review its checkpoint, license, deployment instructions and pricing before publishing. It stops on provider rate limits and downloads no model weights. [Hugging Face Hub API](https://huggingface.co/docs/hub/api)

### Firecrawl workload calculator

The earlier calculator is at `/workflows/`. Its estimates use the separately versioned snapshot at `/catalog.json`. The methodology covers credit components, monitoring limits, and qualifying plans by the maximum volume that can land in one monthly reset period. [Calculator methodology](docs/workload-calculator.md)

## Run tests

```bash
npm run lint
npm run typecheck
npm test
npx playwright install chromium
npm run build
npm run test:e2e
```

Vitest includes migration and role checks in embedded PostgreSQL. Playwright exercises the production server on desktop and mobile Chromium.

For the real PostgreSQL and Auth test, use a **disposable local stack** with the current migrations applied and no unrelated records. Run `npm run test:live` after `npx supabase start`. The runner gets its endpoint from the local CLI, checks it is loopback, imports the published catalog twice, verifies anonymous write denial, and runs the browser tests including draft creation and publication. It cleans up its temporary account and browser fixtures.

## Roll out to the existing hosted Atlas project

Use the project reference `ivnhovoqplizvaqcfflt` and review migration history and the dry run before applying changes:

```bash
npm ci
npx supabase login
npx supabase link --project-ref ivnhovoqplizvaqcfflt
npx supabase migration list --remote
npx supabase db push --remote --dry-run --skip-vault
npx supabase db push --remote --skip-vault
npm run catalog:batches
```

Deploy the repository with the Next.js preset and Node.js 26.x. Set `NEXT_PUBLIC_SUPABASE_URL=https://ivnhovoqplizvaqcfflt.supabase.co` and the project's `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` in the deployment environment. Ensure the Data API exposes `public` and that the editor account is on the project allowlist.

Sign into the deployed `/admin/`, preview the manifest files in order, and import conflict-free batches. On a database already seeded with the original listings, preview can flag those slugs for review. Merge them individually where appropriate, and regenerate the remaining batch by passing its conflict-free slugs to `catalog:batches`. Check the new manifest before uploading.

In a fresh anonymous session, open `/directory/`, then `/tools/elicit/` and `/compare/?tools=n8n,groqcloud,replicate`. Confirm the catalog loads and the comparison shows annual subscription, token, and output-image units. From a shell with the deployment URL and public Supabase settings exported, check public reads directly:

```bash
curl --fail-with-body --silent --show-error \
  "$NEXT_PUBLIC_SUPABASE_URL/rest/v1/rpc/search_atlas" \
  -H "apikey: $NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY" \
  -H 'Content-Type: application/json' \
  --data '{"filters":{"q":"Elicit","category":"Research tools","access":"Web"}}' |
  jq -e '.tools | any(.slug == "elicit" and .status == "published")'
```

See the [architecture notes](docs/architecture.md) for the data model and deployment boundaries.

The [catalog research agent guide](docs/catalog-agent-v2.md) covers direct retrieval, spending controls, editorial review, and local catalog imports.
