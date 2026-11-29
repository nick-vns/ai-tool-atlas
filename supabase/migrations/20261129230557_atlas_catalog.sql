create schema atlas_private;
revoke all on schema atlas_private from public;
grant usage on schema atlas_private to anon, authenticated;

create table atlas_private.admins (
  user_id uuid primary key references auth.users(id) on delete cascade
);
create function atlas_private.is_admin() returns boolean
language sql stable security definer set search_path = ''
as $$ select exists(select from atlas_private.admins where user_id = (select auth.uid())) $$;
revoke all on function atlas_private.is_admin() from public;
grant execute on function atlas_private.is_admin() to authenticated;

create domain public.atlas_slug as text check (length(value) <= 80 and value ~ '^[a-z0-9]+(-[a-z0-9]+)*$');
create domain public.atlas_url as text check (length(value) <= 2048 and value ~ '^https://[^/@[:space:]]+([/?#]|$)');
create type public.atlas_status as enum ('draft', 'published', 'archived');
create type public.atlas_type as enum ('Agent framework', 'Model', 'Application', 'Coding assistant', 'API service', 'Inference runtime');
create type public.atlas_price_type as enum ('free', 'subscription', 'usage-based', 'open-source/self-hosted', 'enterprise quote', 'unknown');
create type public.atlas_deployment as enum ('Cloud', 'Local', 'Self-hosted');

create table public.providers (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (length(name) between 1 and 180),
  website_url public.atlas_url not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table public.tools (
  id uuid primary key default gen_random_uuid(),
  provider_id uuid not null references public.providers(id),
  slug public.atlas_slug not null unique,
  name text not null check (length(name) between 1 and 180),
  summary text not null check (length(summary) between 1 and 350),
  description text not null check (length(description) between 1 and 4000),
  type public.atlas_type not null,
  official_url public.atlas_url not null,
  docs_url public.atlas_url,
  api_available boolean,
  open_source boolean,
  deployment_options public.atlas_deployment[] not null check (cardinality(deployment_options) between 1 and 3),
  integrations text[] not null default '{}',
  prerequisites text[] not null default '{}',
  restrictions text[] not null default '{}',
  status public.atlas_status not null default 'draft',
  verified_at date,
  search_terms text not null default '',
  search_vector tsvector generated always as (
    setweight(to_tsvector('english', name), 'A') ||
    setweight(to_tsvector('english', summary || ' ' || search_terms), 'B') ||
    setweight(to_tsvector('english', description), 'C')
  ) stored,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table public.categories (
  id integer generated always as identity primary key,
  slug public.atlas_slug not null unique,
  name text not null unique
);
insert into public.categories(slug, name) values
 ('agents','AI agents'),('models','AI models'),('apps','AI apps'),('coding','AI coding tools'),
 ('media','Media tools'),('research','Research tools'),('infrastructure','Developer infrastructure');
create table public.capabilities (
  id integer generated always as identity primary key,
  slug public.atlas_slug not null unique,
  name text not null unique
);
insert into public.capabilities(slug, name) values
 ('chat','Chat'),('code-editing','Code editing'),('image-generation','Image generation'),
 ('inference','Inference'),('orchestration','Orchestration'),('reranking','Reranking'),
 ('transcription','Transcription'),('web-extraction','Web extraction');
create table public.tool_categories (
  tool_id uuid references public.tools(id) on delete cascade,
  category_id integer references public.categories(id),
  primary key (tool_id, category_id)
);
create table public.tool_capabilities (
  tool_id uuid references public.tools(id) on delete cascade,
  capability_id integer references public.capabilities(id),
  primary key (tool_id, capability_id)
);
create table public.pricing_plans (
  id uuid primary key default gen_random_uuid(),
  tool_id uuid not null references public.tools(id) on delete cascade,
  key public.atlas_slug not null,
  name text not null,
  pricing_type public.atlas_price_type not null,
  scope text not null check (scope in ('Application','API','Infrastructure','Software','Model')),
  currency text check (currency ~ '^[A-Z]{3}$'),
  region text,
  amount numeric check (amount between 0 and 1000000000),
  billing_interval text,
  usage_unit text,
  usage_rate numeric check (usage_rate between 0 and 1000000000),
  free_tier boolean not null default false,
  credits integer check (credits between 0 and 1000000000),
  limits text,
  notes text,
  verified_at date,
  position integer not null,
  unique (tool_id, key),
  unique (tool_id, id),
  check ((amount is null and usage_rate is null) or (currency is not null and verified_at is not null)),
  check (usage_rate is null or usage_unit is not null),
  check (pricing_type <> 'subscription' or amount is null or billing_interval is not null),
  check (pricing_type not in ('unknown','enterprise quote','open-source/self-hosted') or (amount is null and usage_rate is null and not free_tier)),
  check (pricing_type <> 'free' or (free_tier and verified_at is not null and coalesce(amount, 0) = 0 and coalesce(usage_rate, 0) = 0))
);
create table public.sources (
  id uuid primary key default gen_random_uuid(),
  tool_id uuid not null references public.tools(id) on delete cascade,
  pricing_plan_id uuid,
  url public.atlas_url not null,
  source_type text not null check (source_type in ('documentation','pricing','license','model card','api metadata')),
  fields text[] not null check (cardinality(fields) between 1 and 16),
  checked_at date,
  verified_at date,
  verification_status text not null,
  manually_verified boolean not null default false,
  position integer not null,
  foreign key (tool_id, pricing_plan_id) references public.pricing_plans(tool_id, id) on delete cascade,
  check ((verification_status = 'verified' and verified_at is not null and checked_at is not null and checked_at >= verified_at)
    or (verification_status = 'unverified' and verified_at is null and not manually_verified))
);
create table public.guides (
  id uuid primary key default gen_random_uuid(),
  tool_id uuid not null references public.tools(id) on delete cascade,
  slug public.atlas_slug not null,
  title text not null,
  content text not null,
  prerequisites text[] not null,
  steps text[] not null check (cardinality(steps) between 1 and 16),
  source_urls public.atlas_url[] not null check (cardinality(source_urls) between 1 and 12),
  published boolean not null default false,
  updated_at timestamptz not null default now(),
  unique (tool_id, slug)
);

create index tools_search_idx on public.tools using gin(search_vector) where status = 'published';
create index tools_published_name_idx on public.tools(name, slug) where status = 'published';
create index tools_provider_idx on public.tools(provider_id);
create index tool_categories_category_idx on public.tool_categories(category_id, tool_id);
create index tool_capabilities_capability_idx on public.tool_capabilities(capability_id, tool_id);
create index prices_type_idx on public.pricing_plans(pricing_type, tool_id);
create index sources_tool_idx on public.sources(tool_id, pricing_plan_id);

do $$
declare
  table_name text;
  public_predicate text;
begin
  foreach table_name in array array['providers','tools','categories','capabilities','tool_categories','tool_capabilities','pricing_plans','sources','guides'] loop
    execute format('alter table public.%I enable row level security', table_name);
    execute format('revoke all on public.%I from public, anon, authenticated', table_name);
    execute format('grant select on public.%I to anon, authenticated', table_name);
    if table_name in ('categories', 'capabilities') then
      execute format('create policy taxonomy_read on public.%I for select to anon, authenticated using (true)', table_name);
      continue;
    end if;
    public_predicate := case table_name
      when 'tools' then 'status = ''published'''
      when 'providers' then 'exists (select from public.tools t where t.provider_id = providers.id and t.status = ''published'')'
      else (case when table_name = 'guides' then 'published and ' else '' end)
        || 'exists (select from public.tools t where t.id = tool_id and t.status = ''published'')'
    end;
    execute format('create policy public_read on public.%I for select to anon using (%s)', table_name, public_predicate);
    execute format('create policy authenticated_read on public.%I for select to authenticated using ((select atlas_private.is_admin()) or (%s))',
      table_name, public_predicate);
  end loop;
end $$;

create view public.atlas_listings with (security_invoker = true) as
select t.id, t.slug, t.name, t.summary, t.type, t.status, t.verified_at,
  t.api_available, t.open_source, t.deployment_options,
  to_jsonb(t) - array['id','provider_id','search_vector','search_terms','created_at','updated_at'] ||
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

create function public.search_atlas(filters jsonb) returns jsonb
language sql stable security invoker set search_path = ''
as $$
  with request as (
    select websearch_to_tsquery('english', left(coalesce(filters->>'q',''), 120)) as query,
      case when filters->>'page' ~ '^[0-9]{1,4}$' then greatest(1, least(1000, (filters->>'page')::integer)) else 1 end as page
  ), matches as materialized (
    select t.id, ts_rank_cd(t.search_vector, r.query) as rank, t.name, t.slug
    from public.tools t cross join request r
    where t.status = 'published'
      and (numnode(r.query) = 0 or t.search_vector @@ r.query)
      and (filters->>'type' is null or t.type::text = filters->>'type')
      and (filters->>'deployment' is null or filters->>'deployment' = any(t.deployment_options::text[]))
      and (filters->>'api' is null or filters->>'api' = case t.api_available when true then 'yes' when false then 'no' else 'unknown' end)
      and (filters->>'open' is null or filters->>'open' = case t.open_source when true then 'yes' when false then 'no' else 'unknown' end)
      and (filters->>'category' is null or exists (
        select from public.tool_categories x join public.categories c on c.id = x.category_id where x.tool_id = t.id and c.name = filters->>'category'))
      and (filters->>'capability' is null or exists (
        select from public.tool_capabilities x join public.capabilities c on c.id = x.capability_id where x.tool_id = t.id and c.name = filters->>'capability'))
      and (filters->>'pricing' is null or exists (
        select from public.pricing_plans p where p.tool_id = t.id and p.pricing_type::text = filters->>'pricing'))
  ), results as (
    select m.*, a.listing from (
      select * from matches order by rank desc, name, slug limit 8 offset ((select page from request) - 1) * 8
    ) m join public.atlas_listings a on a.id = m.id
  )
  select jsonb_build_object('total', (select count(*) from matches), 'tools',
    coalesce((select jsonb_agg(listing order by rank desc, name, slug) from results), '[]'))
$$;
revoke all on function public.search_atlas(jsonb) from public, anon, authenticated;
grant execute on function public.search_atlas(jsonb) to anon, authenticated;

create table atlas_private.write_quota (
  user_id uuid primary key references auth.users(id) on delete cascade,
  window_start timestamptz not null,
  calls integer not null
);

create function atlas_private.write_atlas(payload jsonb, archive_slug public.atlas_slug default null, create_only boolean default false) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  provider uuid;
  tool uuid;
  entry jsonb;
  quota integer;
begin
  if not atlas_private.is_admin() then raise insufficient_privilege using message = 'Catalog admin required'; end if;
  insert into atlas_private.write_quota as w values (actor, date_trunc('minute', now()), 1)
  on conflict (user_id) do update set
    window_start = excluded.window_start,
    calls = case when w.window_start = excluded.window_start then w.calls + 1 else 1 end
  where w.window_start <> excluded.window_start or w.calls < 20
  returning calls into quota;
  if quota is null then raise sqlstate 'PT429' using message = 'Retry in the next minute'; end if;

  if archive_slug is not null then
    update public.tools set status = 'archived', updated_at = now() where slug = archive_slug;
    if not found then raise no_data_found using message = 'Listing not found'; end if;
    return;
  end if;
  if payload is null or jsonb_typeof(payload) <> 'array' or octet_length(payload::text) > 480000 then
    raise invalid_parameter_value using message = 'Invalid catalog request';
  end if;
  if jsonb_array_length(payload) not between 1 and 50 then raise invalid_parameter_value using message = 'Use 1–50 listings'; end if;

  for entry in select value from jsonb_array_elements(payload) loop
    if coalesce(jsonb_array_length(entry->'sources'), 0) not between 1 and 30
      or coalesce(jsonb_array_length(entry->'prices'), 0) not between 1 and 20
      or coalesce(jsonb_array_length(entry->'guides'), 0) > 10 then
      raise invalid_parameter_value using message = 'Listing exceeds catalog limits';
    end if;

    insert into public.providers as p(name, website_url)
    values (entry#>>'{provider,name}', entry#>>'{provider,website_url}')
    on conflict (name) do update set website_url = excluded.website_url,
      updated_at = case when p.website_url <> excluded.website_url then now() else p.updated_at end
    returning id into provider;

    insert into public.tools(provider_id, slug, name, summary, description, type, official_url, docs_url,
      api_available, open_source, deployment_options, integrations, prerequisites, restrictions, status, verified_at, search_terms)
    values (provider, entry->>'slug', entry->>'name', entry->>'summary', entry->>'description',
      (entry->>'type')::public.atlas_type, entry->>'official_url', entry->>'docs_url',
      (entry->>'api_available')::boolean, (entry->>'open_source')::boolean,
      array(select jsonb_array_elements_text(entry->'deployment_options'))::public.atlas_deployment[],
      array(select jsonb_array_elements_text(entry->'integrations')), array(select jsonb_array_elements_text(entry->'prerequisites')),
      array(select jsonb_array_elements_text(entry->'restrictions')), (entry->>'status')::public.atlas_status,
      (entry->>'verified_at')::date, concat_ws(' ', entry->>'type', entry#>>'{provider,name}', entry->>'categories', entry->>'capabilities', entry->>'integrations'))
    on conflict (slug) do update set
      provider_id = excluded.provider_id, name = excluded.name, summary = excluded.summary, description = excluded.description,
      type = excluded.type, official_url = excluded.official_url, docs_url = excluded.docs_url, api_available = excluded.api_available,
      open_source = excluded.open_source, deployment_options = excluded.deployment_options, integrations = excluded.integrations,
      prerequisites = excluded.prerequisites, restrictions = excluded.restrictions, status = excluded.status,
      verified_at = excluded.verified_at, search_terms = excluded.search_terms, updated_at = now()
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
  end loop;
end $$;
revoke all on function atlas_private.write_atlas(jsonb, public.atlas_slug, boolean) from public, anon, authenticated;
grant execute on function atlas_private.write_atlas(jsonb, public.atlas_slug, boolean) to authenticated;

create function public.save_atlas(payload jsonb, archive_slug public.atlas_slug default null, create_only boolean default false) returns void
language sql security invoker set search_path = ''
as $$ select atlas_private.write_atlas(payload, archive_slug, create_only) $$;
revoke all on function public.save_atlas(jsonb, public.atlas_slug, boolean) from public, anon, authenticated;
grant execute on function public.save_atlas(jsonb, public.atlas_slug, boolean) to authenticated;

create function public.atlas_admin() returns boolean
language sql stable security invoker set search_path = ''
as $$ select atlas_private.is_admin() $$;
revoke all on function public.atlas_admin() from public, anon, authenticated;
grant execute on function public.atlas_admin() to authenticated;
