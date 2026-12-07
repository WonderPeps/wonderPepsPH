begin;

do $$
declare
  v_function_definition text;
  v_corrected_definition text;
  v_ambiguous_count integer;
  v_corrected_count integer;
  v_ambiguous_pattern constant text :=
    'select[[:space:]]+id,[[:space:]]*order_ref[[:space:]]+into[[:space:]]+v_existing_order[[:space:]]+from[[:space:]]+public\.orders[[:space:]]+where[[:space:]]+checkout_key[[:space:]]*=[[:space:]]*v_checkout_key[[:space:]]*;';
begin
  select pg_get_functiondef(
    'public.place_storefront_order(jsonb,jsonb)'::regprocedure
  ) into v_function_definition;
  if v_function_definition is null then
    raise exception 'Could not find public.place_storefront_order(jsonb,jsonb)';
  end if;

  select count(*) into v_ambiguous_count
  from regexp_matches(v_function_definition, v_ambiguous_pattern, 'gi');
  if v_ambiguous_count = 2 then
    v_corrected_definition := regexp_replace(
      v_function_definition,
      v_ambiguous_pattern,
      'select existing.id, existing.order_ref into v_existing_order from public.orders as existing where existing.checkout_key = v_checkout_key;',
      'gi'
    );
    execute v_corrected_definition;
  elsif v_ambiguous_count = 0 then
    select count(*) into v_corrected_count
    from regexp_matches(
      v_function_definition,
      'select[[:space:]]+existing\.id,[[:space:]]*existing\.order_ref[[:space:]]+into[[:space:]]+v_existing_order[[:space:]]+from[[:space:]]+public\.orders[[:space:]]+as[[:space:]]+existing[[:space:]]+where[[:space:]]+existing\.checkout_key[[:space:]]*=[[:space:]]*v_checkout_key[[:space:]]*;',
      'gi'
    );
    if v_corrected_count <> 2 then
      raise exception 'Expected two checkout-key lookups; refusing to alter an unexpected RPC definition';
    end if;
  else
    raise exception 'Expected two ambiguous checkout-key lookups, found %; refusing partial correction', v_ambiguous_count;
  end if;
end;
$$;

commit;
