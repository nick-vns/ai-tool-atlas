import { execFileSync } from "node:child_process";
import { isDeepStrictEqual } from "node:util";
import { parseArgs } from "node:util";
import { createClient } from "@supabase/supabase-js";

import {
  catalogSchema,
  listingSchema,
  type Listing,
} from "../src/lib/atlas/schema.ts";

import { readCatalog, splitCatalog } from "./catalog-batches.mts";

const { values } = parseArgs({
  options: {
    apply: { type: "boolean", default: false },
    hosted: { type: "boolean", default: false },
    baseline: {
      type: "string",
      default: "38ca600",
    },
  },
});

const baseline = catalogSchema.parse(
  JSON.parse(
    execFileSync(
      "git",
      ["show", "--end-of-options", `${values.baseline}:src/data/atlas.json`],
      { encoding: "utf8" },
    ),
  ),
);

const catalog = await readCatalog();

const original = new Map(baseline.tools.map((tool) => [tool.slug, tool]));

function normalized(tool: Listing) {
  return {
    ...tool,
    categories: [...tool.categories].sort(),
    capabilities: [...tool.capabilities].sort(),
    guides: [...tool.guides].sort((a, b) => a.slug.localeCompare(b.slug)),
  };
}

function same(a: Listing, b: Listing) {
  return isDeepStrictEqual(normalized(a), normalized(b));
}

const candidates: Listing[] = [];

for (const tool of catalog.tools) {
  const before = original.get(tool.slug);

  if (
    !before ||
    before.status !== "published" ||
    tool.status !== "published" ||
    before.description === tool.description
  ) {
    continue;
  }

  const added = tool.sources.slice(before.sources.length);

  if (
    !added.length ||
    !added.every(
      (source) =>
        !source.manually_verified &&
        source.verification_status === "unverified" &&
        source.verified_at === null &&
        source.checked_at &&
        source.fields.includes("AI source checked") &&
        source.fields.includes("description"),
    )
  ) {
    continue;
  }

  // Preserve every original evidence record.
  if (
    !isDeepStrictEqual(
      tool.sources.slice(0, before.sources.length),
      before.sources,
    )
  ) {
    console.warn("Source conflict:", tool.slug);
    continue;
  }

  // Only synchronize description and added evidence.
  if (
    !same(
      {
        ...tool,
        description: before.description,
        sources: before.sources,
      },
      before,
    )
  ) {
    console.warn("Unrelated changes:", tool.slug);
    continue;
  }

  candidates.push(tool);
}

console.log("Local candidates:", candidates.length);

if (!candidates.length) {
  console.log("Nothing eligible to synchronize.");
  process.exit(0);
}

let url: string;
let key: string;

if (values.hosted) {
  url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";

  key =
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    "";

  if (url.replace(/\/$/, "") !== "https://ivnhovoqplizvaqcfflt.supabase.co") {
    throw new Error("Unexpected hosted database.");
  }
} else {
  const status = JSON.parse(
    execFileSync("npx", ["supabase", "status", "-o", "json"], {
      encoding: "utf8",
    }),
  );

  url = status.API_URL;
  key = status.PUBLISHABLE_KEY || status.ANON_KEY;

  if (!/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(url)) {
    throw new Error("Expected local Supabase.");
  }
}

if (!key) throw new Error("Missing publishable key.");

console.log("Database:", values.hosted ? "HOSTED" : "LOCAL");

console.log("Mode:", values.apply ? "APPLY" : "PREVIEW");

const email = process.env.ATLAS_SYNC_EMAIL;
const password = process.env.ATLAS_SYNC_PASSWORD;

if (!email || !password) {
  throw new Error("Supply catalog editor credentials.");
}

const options = {
  auth: {
    persistSession: false,
    autoRefreshToken: false,
    detectSessionInUrl: false,
  },
};

const admin = createClient(url, key, options);
const visitor = createClient(url, key, options);

const login = await admin.auth.signInWithPassword({
  email,
  password,
});

if (login.error) {
  throw new Error("Catalog editor sign-in failed.");
}

try {
  const permission = await admin.rpc("atlas_admin");

  if (permission.error || permission.data !== true) {
    throw new Error("Catalog editor access required.");
  }

  async function lookup(slug: string) {
    const { data, error } = await admin
      .from("atlas_listings")
      .select("id, listing")
      .eq("slug", slug)
      .eq("status", "published")
      .maybeSingle();

    if (error) {
      throw new Error(`Database lookup failed: ${slug}`);
    }

    return data
      ? {
          id: data.id,
          listing: listingSchema.parse(data.listing),
        }
      : null;
  }

  const pending: Listing[] = [];
  const ids = new Map<string, string>();

  for (const tool of candidates) {
    const remote = await lookup(tool.slug);

    if (!remote) {
      console.warn("Missing database listing:", tool.slug);
      continue;
    }

    if (same(remote.listing, tool)) {
      console.log("Already synchronized:", tool.slug);
      continue;
    }

    const before = original.get(tool.slug)!;

    if (!same(remote.listing, before)) {
      console.warn("Database differs from baseline:", tool.slug);
      continue;
    }

    ids.set(tool.slug, remote.id);
    pending.push(tool);
  }

  console.table(
    pending.map((tool) => ({
      slug: tool.slug,
      action: "Update description and sources",
    })),
  );

  const batches = splitCatalog(pending);

  for (const batch of batches) {
    const preview = await admin.rpc("save_atlas", {
      payload: batch,
      import_mode: true,
      dry_run: true,
    });

    if (preview.error) {
      throw new Error(`Import preview failed: ${preview.error.code}`);
    }

    if (
      !preview.data ||
      preview.data.created !== 0 ||
      preview.data.conflicts?.length
    ) {
      throw new Error("Unsafe import preview.");
    }

    console.log("Database preview:", preview.data);
  }

  if (!values.apply) {
    console.log("Preview complete. No database writes.");
  } else {
    for (const batch of batches) {
      const result = await admin.rpc("save_atlas", {
        payload: batch,
        import_mode: true,
        dry_run: false,
      });

      if (result.error || !result.data || result.data.created !== 0) {
        throw new Error("Database import failed.");
      }

      console.log("Import result:", result.data);

      for (const tool of batch) {
        const remote = await lookup(tool.slug);

        if (
          !remote ||
          remote.id !== ids.get(tool.slug) ||
          !same(remote.listing, tool)
        ) {
          throw new Error(`Post-import verification failed: ${tool.slug}`);
        }

        const publicRead = await visitor
          .from("atlas_listings")
          .select("listing")
          .eq("slug", tool.slug)
          .eq("status", "published")
          .single();

        if (publicRead.error) {
          throw new Error(`Public listing unavailable: ${tool.slug}`);
        }

        const published = listingSchema.parse(publicRead.data.listing);

        if (
          published.description !== tool.description ||
          !published.sources.some(
            (source) =>
              source.fields.includes("AI source checked") &&
              source.fields.includes("description"),
          )
        ) {
          throw new Error(`Public verification failed: ${tool.slug}`);
        }

        console.log("Verified publicly:", tool.slug);
      }
    }

    console.log("Database synchronization completed.");
  }
} finally {
  await admin.auth.signOut({ scope: "local" });
}
