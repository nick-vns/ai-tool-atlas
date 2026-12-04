do $migration$
declare
  original_definition text;
  updated_definition text;

  old_rule constant text :=
    's.tool_id = tool and s.url = u.url and s.manually_verified';

  new_rule constant text :=
    's.tool_id = tool
      and s.url = u.url
      and (
        (
          g.item->>''slug'' <> ''ai-getting-started''
          and s.manually_verified
        )
        or (
          g.item->>''slug'' = ''ai-getting-started''
          and s.pricing_plan_id is null
          and s.source_type = ''documentation''
          and s.checked_at is not null
          and s.checked_at <= current_date
          and not s.manually_verified
          and ''AI source checked'' = any(s.fields)
          and (
            ''guide:'' || (g.item->>''slug'')
          ) = any(s.fields)
        )
      )';

begin
  select pg_get_functiondef(
    'atlas_private.write_validated_atlas(jsonb,public.atlas_slug,boolean,boolean,boolean,boolean)'::regprocedure
  )
  into original_definition;

  if strpos(original_definition, old_rule) = 0 then
    raise exception
      'Expected guide validation rule not found';
  end if;

  updated_definition := replace(
    original_definition,
    old_rule,
    new_rule
  );

  execute updated_definition;
end
$migration$;