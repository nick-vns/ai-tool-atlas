-- Browser-facing catalog links require a canonical HTTPS authority.
create function atlas_private.valid_catalog_url(value text) returns boolean
language sql immutable strict set search_path = ''
as $$
  select value !~ '[[:cntrl:][:space:]]' and strpos(value, chr(92)) = 0
    and value ~ '^https://([A-Za-z0-9.-]+|\[[0-9A-Fa-f:.]+\])(:[0-9]{1,5})?([/?#]|$)'
    and (substring(value from '^https://(?:[A-Za-z0-9.-]+|\[[0-9A-Fa-f:.]+\]):([0-9]{1,5})')::integer <= 65535) is not false
$$;
revoke all on function atlas_private.valid_catalog_url(text) from public, anon, authenticated;

-- Retain the transactional writer and its lock, but expose it only through
-- the validating private entry point.
alter function atlas_private.write_atlas(jsonb, public.atlas_slug, boolean, boolean, boolean, boolean)
  rename to write_validated_atlas;
revoke all on function atlas_private.write_validated_atlas(jsonb, public.atlas_slug, boolean, boolean, boolean, boolean)
  from public, anon, authenticated;

create function atlas_private.write_atlas(payload jsonb, archive_slug public.atlas_slug default null, create_only boolean default false,
  import_mode boolean default false, replace_edited boolean default false, dry_run boolean default false) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  entry jsonb;
  fact jsonb;
  expected_facts constant text[] := array['captions','transcript_editing','clip_extraction','watermark_free','export_limits','free_access'];
begin
  if not atlas_private.is_admin() then raise insufficient_privilege using message = 'Catalog admin required'; end if;
  if replace_edited is distinct from false or create_only is null or import_mode is null or dry_run is null
    or (archive_slug is not null and (nullif(payload, 'null'::jsonb) is not null or create_only or import_mode or dry_run))
    or (create_only and import_mode) or (dry_run and not import_mode) then
    raise invalid_parameter_value using message = 'Invalid catalog write options';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('atlas catalog writes', 0));
  if archive_slug is null then
    if jsonb_typeof(payload) is distinct from 'array' or octet_length(payload::text) > 480000 then
      raise invalid_parameter_value using message = 'Invalid catalog request';
    end if;
    if jsonb_array_length(payload) not between 1 and 50 then
      raise invalid_parameter_value using message = 'Use 1–50 listings';
    end if;

    -- Provider metadata is shared by listings. Check it under the writer's lock
    -- so a draft cannot update a public provider or pass its private URL to a
    -- newly published import with different submitted metadata.
    if exists (
      select from jsonb_array_elements(payload) as candidate(value)
      join public.providers p on p.name = candidate.value#>>'{provider,name}'
      cross join lateral (
        select exists (select from public.tools t where t.provider_id = p.id and t.status = 'published') as is_public
      ) as visibility
      where p.website_url <> candidate.value#>>'{provider,website_url}'
        and ((not import_mode and coalesce(candidate.value->>'status', 'draft') <> 'published' and visibility.is_public)
          or (import_mode and candidate.value->>'status' = 'published' and not visibility.is_public))
    ) or (not import_mode and exists (
      select from jsonb_array_elements(payload) as candidate(value)
      group by candidate.value#>>'{provider,name}'
      having count(distinct candidate.value#>>'{provider,website_url}') > 1
        and bool_or(candidate.value->>'status' = 'published')
        and bool_or(coalesce(candidate.value->>'status', 'draft') <> 'published')
    )) then raise sqlstate 'PT422' using message = 'Review the shared provider website before saving'; end if;

    for entry in select value from jsonb_array_elements(payload) loop
      if jsonb_typeof(entry) <> 'object'
        or jsonb_typeof(entry->'prices') is distinct from 'array'
        or jsonb_typeof(entry->'sources') is distinct from 'array'
        or jsonb_typeof(entry->'guides') is distinct from 'array' then
        raise invalid_parameter_value using message = 'Invalid listing';
      end if;

      if exists (
        select from (
          select entry->>'official_url' as url union all
          select entry->>'docs_url' union all
          select entry#>>'{provider,website_url}' union all
          select s.value->>'url' from jsonb_array_elements(entry->'sources') as s(value) union all
          select u.url from jsonb_array_elements(entry->'guides') as g(value)
            cross join lateral jsonb_array_elements_text(g.value->'source_urls') as u(url)
        ) as links
        where not atlas_private.valid_catalog_url(links.url)
      ) then raise invalid_parameter_value using message = 'Use canonical HTTPS links without credentials'; end if;

      if exists (
        select from jsonb_array_elements(entry->'sources') as s(value)
        where s.value->>'pricing_key' is not null and not exists (
          select from jsonb_array_elements(entry->'prices') as p(value)
          where p.value->>'key' = s.value->>'pricing_key'
        )
      ) then raise invalid_parameter_value using message = 'Evidence references an unknown price'; end if;

      if entry ? 'video_editing' then
        if jsonb_typeof(entry->'video_editing') <> 'object'
          or not ((entry->'video_editing') ?& expected_facts)
          or (entry->'video_editing') - expected_facts <> '{}'::jsonb then
          raise invalid_parameter_value using message = 'Invalid video editing facts';
        end if;

        for fact in select value from jsonb_each(entry->'video_editing') loop
          if jsonb_typeof(fact) <> 'object' or not (fact ?& array['status','detail','source_url'])
            or fact - array['status','detail','source_url'] <> '{}'::jsonb
            or coalesce(fact->>'status', '') not in ('yes','no','unconfirmed')
            or jsonb_typeof(fact->'detail') is distinct from 'string'
            or length(btrim(fact->>'detail')) not between 1 and 180
            or jsonb_typeof(fact->'source_url') not in ('string','null') then
            raise invalid_parameter_value using message = 'Invalid video editing fact';
          end if;

          if fact->>'source_url' is not null or fact->>'status' <> 'unconfirmed' then
            if not exists (
              select from jsonb_array_elements(entry->'sources') as s(value)
              where s.value->>'url' = (fact->>'source_url')::public.atlas_url
                and s.value->'manually_verified' = 'true'::jsonb
                and s.value->>'verification_status' = 'verified'
            ) then raise invalid_parameter_value using message = 'Video editing facts require reviewed evidence'; end if;
          end if;
        end loop;
      end if;
    end loop;
  end if;

  return atlas_private.write_validated_atlas(payload, archive_slug, create_only, import_mode, false, dry_run);
end
$$;
revoke all on function atlas_private.write_atlas(jsonb, public.atlas_slug, boolean, boolean, boolean, boolean)
  from public, anon, authenticated;
grant execute on function atlas_private.write_atlas(jsonb, public.atlas_slug, boolean, boolean, boolean, boolean)
  to authenticated;

create or replace function public.save_atlas(payload jsonb, archive_slug public.atlas_slug default null, create_only boolean default false,
  import_mode boolean default false, replace_edited boolean default false, dry_run boolean default false) returns jsonb
language sql security invoker set search_path = ''
as $$ select atlas_private.write_atlas(payload, archive_slug, create_only, import_mode, replace_edited, dry_run) $$;
