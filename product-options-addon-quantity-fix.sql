begin;

do $migration$
declare
  v_function_definition text;
  v_updated_definition text;
  v_old_declaration constant text := $old_decl$  v_addon_json jsonb;$old_decl$;
  v_new_declaration constant text := $new_decl$  v_addon_json jsonb;
  v_addon_quantity integer;$new_decl$;
  v_old_addon_block constant text := $old_block$    for v_addon_json in
      select value from jsonb_array_elements(coalesce(v_item_json->'addon_selections', '[]'::jsonb))
    loop
      select a.id, a.name, a.price into v_addon
      from public.product_addons a
      join public.product_addon_products ap on ap.addon_id = a.id
      where a.id::text = v_addon_json->>'addon_id'
        and ap.product_id = v_product.id and a.is_enabled = true;
      if not found then
        raise exception 'A selected add-on is no longer available for this product';
      end if;
      v_addons_unit_total := v_addons_unit_total + v_addon.price;
      v_addon_snapshot := v_addon_snapshot || jsonb_build_array(jsonb_build_object(
        'addon_id', v_addon.id,
        'name', v_addon.name,
        'unit_price', v_addon.price
      ));
    end loop;$old_block$;
  v_new_addon_block constant text := $new_block$    for v_addon_json in
      select value from jsonb_array_elements(coalesce(v_item_json->'addon_selections', '[]'::jsonb))
    loop
      if jsonb_typeof(v_addon_json) is distinct from 'object' then
        raise exception 'Each add-on selection must be an object';
      end if;
      if v_addon_json ? 'quantity'
         and jsonb_typeof(v_addon_json->'quantity') is distinct from 'number' then
        raise exception 'Add-on quantities must be integers from 0 to 99';
      end if;
      if coalesce(v_addon_json->>'quantity', '1') !~ '^(0|[1-9][0-9]?)$' then
        raise exception 'Add-on quantities must be integers from 0 to 99';
      end if;
      v_addon_quantity := coalesce(v_addon_json->>'quantity', '1')::integer;
      if v_addon_quantity > 99 then
        raise exception 'Add-on quantities must be integers from 0 to 99';
      end if;
      select a.id, a.name, a.price into v_addon
      from public.product_addons a
      join public.product_addon_products ap on ap.addon_id = a.id
      where a.id::text = v_addon_json->>'addon_id'
        and ap.product_id = v_product.id and a.is_enabled = true;
      if not found then
        raise exception 'A selected add-on is no longer available for this product';
      end if;
      if v_addon_quantity > 0 then
        v_addons_unit_total := v_addons_unit_total + v_addon.price * v_addon_quantity;
        v_addon_snapshot := v_addon_snapshot || jsonb_build_array(jsonb_build_object(
          'addon_id', v_addon.id,
          'name', v_addon.name,
          'unit_price', v_addon.price,
          'quantity', v_addon_quantity
        ));
      end if;
    end loop;$new_block$;
  v_old_count integer;
begin
  select pg_get_functiondef(
    'public.place_storefront_order(jsonb,jsonb)'::regprocedure
  ) into v_function_definition;
  if v_function_definition is null then
    raise exception 'Could not find public.place_storefront_order(jsonb,jsonb)';
  end if;

  if position(v_new_declaration in v_function_definition) > 0
     and position(v_new_addon_block in v_function_definition) > 0 then
    return;
  end if;

  v_old_count := (length(v_function_definition) -
    length(replace(v_function_definition, v_old_declaration, ''))) /
    length(v_old_declaration);
  if v_old_count <> 1 then
    raise exception 'Expected one original add-on variable declaration; refusing to alter an unexpected RPC';
  end if;
  v_old_count := (length(v_function_definition) -
    length(replace(v_function_definition, v_old_addon_block, ''))) /
    length(v_old_addon_block);
  if v_old_count <> 1 then
    raise exception 'Expected one original add-on pricing block; refusing to alter an unexpected RPC';
  end if;

  v_updated_definition := replace(v_function_definition, v_old_declaration, v_new_declaration);
  v_updated_definition := replace(v_updated_definition, v_old_addon_block, v_new_addon_block);
  execute v_updated_definition;
end;
$migration$;

commit;
