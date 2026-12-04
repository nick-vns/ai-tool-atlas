do $migration$
declare
  original_definition text;
  updated_definition text;

  old_rule constant text :=
    's.pricing_plan_id = p.id and s.manually_verified and s.verified_at = p.verified_at';

  new_rule constant text :=
    's.pricing_plan_id = p.id
      and s.verification_status = ''verified''
      and s.verified_at = p.verified_at
      and (
        s.manually_verified
        or (
          s.source_type = ''pricing''
          and ''AI source checked'' = any(s.fields)
        )
      )';

begin
  select pg_get_functiondef(
    'atlas_private.write_validated_atlas(jsonb,public.atlas_slug,boolean,boolean,boolean,boolean)'::regprocedure
  )
  into original_definition;

  if strpos(original_definition, old_rule) = 0 then
    raise exception
      'Expected pricing validation rule not found';
  end if;

  updated_definition := replace(
    original_definition,
    old_rule,
    new_rule
  );

  execute updated_definition;
end
$migration$;