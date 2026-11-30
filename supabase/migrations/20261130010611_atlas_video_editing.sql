insert into public.categories(slug, name) values ('video-editing', 'Video editing')
on conflict do nothing;
insert into public.capabilities(slug, name) values ('video-editing', 'Video editing')
on conflict do nothing;

alter table public.tools add column video_editing jsonb
  check (video_editing is null or (jsonb_typeof(video_editing) = 'object' and octet_length(video_editing::text) <= 16384));

-- Omit the optional field from legacy records to preserve existing import hashes.
create or replace view public.atlas_listings with (security_invoker = true) as
select t.id, t.slug, t.name, t.summary, t.type, t.status, t.verified_at,
  t.api_available, t.open_source, t.deployment_options,
  to_jsonb(t) - array['id','provider_id','search_vector','search_terms','created_at','updated_at','import_hash'] -
    (case when t.video_editing is null then 'video_editing' else '' end) ||
  jsonb_build_object(
    'provider', jsonb_build_object('name', p.name, 'website_url', p.website_url),
    'categories', array(select c.name from public.categories c join public.tool_categories x on x.category_id = c.id where x.tool_id = t.id order by c.id),
    'capabilities', array(select c.name from public.capabilities c join public.tool_capabilities x on x.capability_id = c.id where x.tool_id = t.id order by c.id),
    'prices', coalesce((select jsonb_agg(to_jsonb(pr) - array['id','tool_id','position'] order by pr.position) from public.pricing_plans pr where pr.tool_id = t.id), '[]'),
    'sources', coalesce((select jsonb_agg((to_jsonb(s) - array['id','tool_id','pricing_plan_id','position']) || jsonb_build_object('pricing_key', pr.key) order by s.position)
      from public.sources s left join public.pricing_plans pr on pr.id = s.pricing_plan_id where s.tool_id = t.id), '[]'),
    'guides', coalesce((select jsonb_agg(to_jsonb(g) - array['id','tool_id','updated_at'] order by g.slug) from public.guides g where g.tool_id = t.id), '[]')
  ) as listing
from public.tools t join public.providers p on p.id = t.provider_id;
revoke all on public.atlas_listings from public, anon, authenticated;
grant select on public.atlas_listings to anon, authenticated;

-- Keep the existing transactional import and conflict checks. Include the optional
-- editing facts in each upsert before computing the canonical listing hash.
create or replace function atlas_private.write_atlas(payload jsonb, archive_slug public.atlas_slug default null, create_only boolean default false,
  import_mode boolean default false, replace_edited boolean default false, dry_run boolean default false) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  provider uuid;
  tool uuid;
  existing record;
  entry jsonb;
  quota integer;
  before_hash text;
  after_hash text;
  created integer := 0;
  updated integer := 0;
  unchanged integer := 0;
  conflicts text[] := '{}';
  result jsonb;
begin
  if not atlas_private.is_admin() then raise insufficient_privilege using message = 'Catalog admin required'; end if;
  insert into atlas_private.write_quota as w values (actor, date_trunc('minute', now()), 1)
  on conflict (user_id) do update set
    window_start = excluded.window_start,
    calls = case when w.window_start = excluded.window_start then w.calls + 1 else 1 end
  where w.window_start <> excluded.window_start or w.calls < 20
  returning calls into quota;
  if quota is null then raise sqlstate 'PT429' using message = 'Retry in the next minute'; end if;

  -- Serialize catalog writes so the conflict check sees prior editor and import commits.
  perform pg_advisory_xact_lock(hashtextextended('atlas catalog writes', 0));

  if archive_slug is not null then
    update public.tools set status = 'archived', import_hash = null, updated_at = now() where slug = archive_slug;
    if not found then raise no_data_found using message = 'Listing not found'; end if;
    return jsonb_build_object('archived', 1);
  end if;
  if payload is null or jsonb_typeof(payload) <> 'array' or octet_length(payload::text) > 480000 then
    raise invalid_parameter_value using message = 'Invalid catalog request';
  end if;
  if jsonb_array_length(payload) not between 1 and 50 then raise invalid_parameter_value using message = 'Use 1–50 listings'; end if;
  if (select count(distinct value->>'slug') from jsonb_array_elements(payload)) <> jsonb_array_length(payload) then
    raise invalid_parameter_value using message = 'Duplicate tool slugs';
  end if;

  -- Detect conflicts before writing anything.
  if import_mode and not replace_edited then
    select coalesce(array_agg(t.slug order by t.slug), '{}') into conflicts
    from public.tools t join jsonb_array_elements(payload) e(value) on e.value->>'slug' = t.slug
    where t.import_hash is null or t.import_hash <> atlas_private.listing_hash(t.id)
      or t.verified_at > coalesce((e.value->>'verified_at')::date, '-infinity'::date)
      or exists (
        select from public.pricing_plans pr
        join lateral jsonb_array_elements(e.value->'prices') incoming on incoming->>'key' = pr.key
        where pr.tool_id = t.id and pr.verified_at > coalesce((incoming->>'verified_at')::date, '-infinity'::date)
      );
    if cardinality(conflicts) > 0 and not dry_run then
      raise sqlstate 'PT409' using message = 'Existing or newer listing requires review: ' || array_to_string(conflicts[1:12], ', ')
        || case when cardinality(conflicts) > 12 then format(' and %s more', cardinality(conflicts) - 12) else '' end;
    end if;
  end if;

  begin
    for entry in select value from jsonb_array_elements(payload) loop
      if coalesce(jsonb_array_length(entry->'sources'), 0) not between 1 and 30
        or coalesce(jsonb_array_length(entry->'prices'), 0) not between 1 and 20
        or coalesce(jsonb_array_length(entry->'guides'), 0) > 10
        or coalesce(jsonb_array_length(entry->'access_methods'), 0) > 7 then
        raise invalid_parameter_value using message = 'Listing exceeds catalog limits';
      end if;
      if entry->>'slug' = any(conflicts) then continue; end if;

      select t.id, t.updated_at into existing from public.tools t where t.slug = entry->>'slug';
      before_hash := case when existing.id is null then null else atlas_private.listing_hash(existing.id) end;

      insert into public.providers as p(name, website_url)
      values (entry#>>'{provider,name}', entry#>>'{provider,website_url}')
      on conflict (name) do update
        set website_url = case when import_mode then p.website_url else excluded.website_url end,
        updated_at = case when not import_mode and p.website_url <> excluded.website_url then now() else p.updated_at end
      returning id into provider;

      insert into public.tools(provider_id, slug, name, summary, description, best_for, type, official_url, docs_url,
        api_available, open_source, deployment_options, access_methods, integrations, prerequisites, restrictions, status, verified_at, video_editing, search_terms)
      values (provider, entry->>'slug', entry->>'name', entry->>'summary', entry->>'description', entry->>'best_for',
        (entry->>'type')::public.atlas_type, entry->>'official_url', entry->>'docs_url',
        (entry->>'api_available')::boolean, (entry->>'open_source')::boolean,
        array(select jsonb_array_elements_text(entry->'deployment_options'))::public.atlas_deployment[],
        array(select jsonb_array_elements_text(coalesce(entry->'access_methods', '[]')))::public.atlas_access[],
        array(select jsonb_array_elements_text(entry->'integrations')), array(select jsonb_array_elements_text(entry->'prerequisites')),
        array(select jsonb_array_elements_text(entry->'restrictions')), (entry->>'status')::public.atlas_status,
        (entry->>'verified_at')::date, entry->'video_editing', concat_ws(' ', entry->>'type', entry#>>'{provider,name}', entry->>'categories', entry->>'capabilities',
          entry->>'integrations', entry->>'best_for', entry->>'access_methods'))
      on conflict (slug) do update set
        provider_id = excluded.provider_id, name = excluded.name, summary = excluded.summary, description = excluded.description,
        best_for = excluded.best_for, type = excluded.type, official_url = excluded.official_url, docs_url = excluded.docs_url,
        api_available = excluded.api_available, open_source = excluded.open_source, deployment_options = excluded.deployment_options,
        access_methods = excluded.access_methods, integrations = excluded.integrations,
        prerequisites = excluded.prerequisites, restrictions = excluded.restrictions, status = excluded.status,
        verified_at = excluded.verified_at, video_editing = excluded.video_editing,
        search_terms = excluded.search_terms, updated_at = now()
      where not create_only
      returning id into tool;
      if not found then raise unique_violation using message = 'Tool slug already exists'; end if;

      delete from public.tool_categories where tool_id = tool;
      insert into public.tool_categories select tool, id from public.categories where (entry->'categories') ? name;
      if not found then raise invalid_parameter_value using message = 'Category required'; end if;
      delete from public.tool_capabilities where tool_id = tool;
      insert into public.tool_capabilities select tool, id from public.capabilities where (entry->'capabilities') ? name;
      if not found then raise invalid_parameter_value using message = 'Capability required'; end if;
      delete from public.sources where tool_id = tool;
      delete from public.pricing_plans where tool_id = tool;

      insert into public.pricing_plans(tool_id, key, name, pricing_type, scope, currency, region, amount, billing_interval,
        usage_unit, usage_rate, free_tier, credits, limits, notes, verified_at, position)
      select tool, item->>'key', item->>'name', (item->>'pricing_type')::public.atlas_price_type, item->>'scope',
        item->>'currency', item->>'region', (item->>'amount')::numeric, item->>'billing_interval', item->>'usage_unit',
        (item->>'usage_rate')::numeric, (item->>'free_tier')::boolean, (item->>'credits')::integer, item->>'limits',
        item->>'notes', (item->>'verified_at')::date, ord
      from jsonb_array_elements(entry->'prices') with ordinality as p(item, ord);

      insert into public.sources(tool_id, pricing_plan_id, url, source_type, fields, checked_at, verified_at, verification_status, manually_verified, position)
      select tool, p.id, item->>'url', item->>'source_type', array(select jsonb_array_elements_text(item->'fields')),
        (item->>'checked_at')::date, (item->>'verified_at')::date, item->>'verification_status',
        (item->>'manually_verified')::boolean, ord
      from jsonb_array_elements(entry->'sources') with ordinality as s(item, ord)
      left join public.pricing_plans p on p.tool_id = tool and p.key = item->>'pricing_key'
      where item->>'pricing_key' is null or p.id is not null;

      if not found or exists (
        select from public.pricing_plans p where p.tool_id = tool and p.verified_at is not null and not exists (
          select from public.sources s where s.pricing_plan_id = p.id and s.manually_verified and s.verified_at = p.verified_at
        )
      ) or ((entry->>'verified_at') is not null and not exists (
        select from public.sources s where s.tool_id = tool and s.pricing_plan_id is null and s.manually_verified
          and s.verified_at = (entry->>'verified_at')::date
      )) then raise invalid_parameter_value using message = 'Verified claims require matching evidence'; end if;

      if exists (
        select from jsonb_array_elements(entry->'guides') g(item)
        cross join lateral jsonb_array_elements_text(g.item->'source_urls') u(url)
        where (g.item->>'published')::boolean and not exists (
          select from public.sources s where s.tool_id = tool and s.url = u.url and s.manually_verified
        )
      ) then raise invalid_parameter_value using message = 'Published guides require matching evidence'; end if;

      delete from public.guides where tool_id = tool and not exists (
        select from jsonb_array_elements(entry->'guides') g(item) where item->>'slug' = guides.slug
      );
      insert into public.guides(tool_id, slug, title, content, prerequisites, steps, source_urls, published)
      select tool, item->>'slug', item->>'title', item->>'content',
        array(select jsonb_array_elements_text(item->'prerequisites')), array(select jsonb_array_elements_text(item->'steps')),
        array(select jsonb_array_elements_text(item->'source_urls'))::public.atlas_url[], (item->>'published')::boolean
      from jsonb_array_elements(entry->'guides') as g(item)
      on conflict (tool_id, slug) do update set title = excluded.title, content = excluded.content,
        prerequisites = excluded.prerequisites, steps = excluded.steps, source_urls = excluded.source_urls,
        published = excluded.published, updated_at = now();

      after_hash := atlas_private.listing_hash(tool);
      if existing.id is null then created := created + 1;
      elsif after_hash = before_hash then
        unchanged := unchanged + 1;
        update public.tools set updated_at = existing.updated_at where id = tool;
      else updated := updated + 1;
      end if;
      update public.tools set import_hash = case when import_mode then after_hash end where id = tool;
    end loop;

    result := jsonb_build_object('created', created, 'updated', updated, 'unchanged', unchanged,
      'conflicts', to_jsonb(conflicts), 'dry_run', dry_run);
    if dry_run then raise sqlstate 'PT299' using message = result::text; end if;
  exception when sqlstate 'PT299' then
    -- Dry run: every write in this block is rolled back; report what would happen.
    return result;
  end;
  return result;
end $$;
