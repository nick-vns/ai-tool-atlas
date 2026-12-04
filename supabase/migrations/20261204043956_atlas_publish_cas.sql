-- Add after atlas_automated_pricing. This wrapper does not grant new table access.
-- Use the existing catalog admin, writer, import conflict checks and transaction lock.
create function public.publish_atlas_research(expected jsonb, payload jsonb, dry_run boolean default true)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare result jsonb;
begin
  if public.atlas_admin() is distinct from true then
    raise insufficient_privilege using message = 'Catalog admin required';
  end if;
  if jsonb_typeof(expected) is distinct from 'array'
     or jsonb_typeof(payload) is distinct from 'array' or dry_run is null then
    raise invalid_parameter_value using message = 'Invalid publication request';
  end if;
  if jsonb_array_length(expected) not between 1 and 50
     or jsonb_array_length(expected) <> jsonb_array_length(payload)
     or octet_length(expected::text) > 480000
     or octet_length(payload::text) > 480000 then
    raise invalid_parameter_value using message = 'Invalid publication batch size';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('atlas catalog writes', 0));
  if (select count(distinct e.value->>'slug') from jsonb_array_elements(expected) e) <> jsonb_array_length(expected)
     or (select count(distinct p.value->>'slug') from jsonb_array_elements(payload) p) <> jsonb_array_length(payload)
     or exists (
       select 1 from jsonb_array_elements(expected) e
       left join public.atlas_listings l on l.slug = e.value->>'slug'
       where l.slug is null or l.status <> 'published' or l.listing is distinct from e.value
          or not exists (select 1 from jsonb_array_elements(payload) p
             where p.value->>'slug' = e.value->>'slug' and p.value->>'status' = 'published')
     ) then
    raise sqlstate 'PT409' using message = 'Catalog baseline changed or listing missing';
  end if;
  result := public.save_atlas(payload => payload, import_mode => true, dry_run => dry_run);
  if (result->>'created')::integer is distinct from 0 or coalesce(jsonb_array_length(result->'conflicts'), 0) > 0 then
    raise sqlstate 'PT409' using message = 'Publication would create a listing or overwrite an import conflict';
  end if;
  return result;
end $$;
revoke all on function public.publish_atlas_research(jsonb,jsonb,boolean) from public, anon, authenticated;
grant execute on function public.publish_atlas_research(jsonb,jsonb,boolean) to authenticated;

-- Explicit recovery of already-published seed records missing from the selected database.
-- Never revive an archived/draft record or replace an existing slug.
create function public.publish_atlas_missing(payload jsonb, dry_run boolean default true)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare result jsonb;
begin
  if public.atlas_admin() is distinct from true then
    raise insufficient_privilege using message = 'Catalog admin required';
  end if;
  if jsonb_typeof(payload) is distinct from 'array' or dry_run is null then
    raise invalid_parameter_value using message = 'Invalid seed request';
  end if;
  if jsonb_array_length(payload) not between 1 and 50
     or octet_length(payload::text) > 480000
     or (select count(distinct p.value->>'slug') from jsonb_array_elements(payload) p) <> jsonb_array_length(payload)
     or exists (select 1 from jsonb_array_elements(payload) p where p.value->>'status' is distinct from 'published' or p.value->>'verified_at' is null) then
    raise invalid_parameter_value using message = 'Invalid published seed batch';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('atlas catalog writes', 0));
  if exists (select 1 from jsonb_array_elements(payload) p join public.atlas_listings l on l.slug=p.value->>'slug') then
    raise sqlstate 'PT409' using message = 'Seed listing already exists';
  end if;
  result := public.save_atlas(payload => payload, import_mode => true, dry_run => dry_run);
  if (result->>'created')::integer is distinct from jsonb_array_length(payload)
     or coalesce(jsonb_array_length(result->'conflicts'),0)>0 then
    raise sqlstate 'PT409' using message = 'Seed would not create exactly the requested new listings';
  end if;
  return result;
end $$;
revoke all on function public.publish_atlas_missing(jsonb,boolean) from public, anon, authenticated;
grant execute on function public.publish_atlas_missing(jsonb,boolean) to authenticated;
