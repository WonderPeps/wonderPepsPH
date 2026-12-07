begin;

create or replace function public.save_product_option_group(
  p_group jsonb,
  p_choices jsonb,
  p_product_ids jsonb
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_group_id uuid;
  v_choice jsonb;
  v_choice_id uuid;
  v_name text;
  v_count integer;
  v_input_count integer;
  v_unique_count integer;
begin
  if not public.is_admin() then
    raise exception 'Administrator access is required';
  end if;
  if jsonb_typeof(p_group) is distinct from 'object'
     or jsonb_typeof(p_choices) is distinct from 'array'
     or jsonb_typeof(p_product_ids) is distinct from 'array' then
    raise exception 'Invalid option group save payload';
  end if;
  if jsonb_array_length(p_choices) = 0 or jsonb_array_length(p_product_ids) = 0 then
    raise exception 'A group, at least one choice, and at least one product are required';
  end if;

  v_group_id := nullif(p_group->>'id', '')::uuid;
  v_name := trim(coalesce(p_group->>'name', ''));
  if v_group_id is null or length(v_name) not between 1 and 100 then
    raise exception 'A valid group ID and name are required';
  end if;

  if exists (
    select 1 from jsonb_array_elements(p_choices) choice(value)
    where length(trim(coalesce(choice.value->>'name', ''))) not between 1 and 100
       or (nullif(choice.value->>'id', '') is not null
         and choice.value->>'id' !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')
  ) or exists (
    select lower(trim(choice.value->>'name'))
    from jsonb_array_elements(p_choices) choice(value)
    group by lower(trim(choice.value->>'name'))
    having count(*) > 1
  ) or exists (
    select choice.value->>'id'
    from jsonb_array_elements(p_choices) choice(value)
    where nullif(choice.value->>'id', '') is not null
    group by choice.value->>'id'
    having count(*) > 1
  ) then
    raise exception 'Choices must have unique names and valid IDs';
  end if;

  if exists (
    select 1 from jsonb_array_elements(p_product_ids) product(value)
    where jsonb_typeof(product.value) is distinct from 'string'
       or coalesce(product.value #>> '{}', '') = ''
  ) then
    raise exception 'Product assignments must contain valid product IDs';
  end if;
  select count(*), count(distinct product.value #>> '{}')
  into v_input_count, v_unique_count
  from jsonb_array_elements(p_product_ids) product(value);
  if v_input_count <> v_unique_count then
    raise exception 'A product cannot be assigned more than once';
  end if;
  select count(*) into v_count
  from public.products p
  where p.id::text in (
    select product.value #>> '{}'
    from jsonb_array_elements(p_product_ids) product(value)
  );
  if v_count <> v_input_count then
    raise exception 'One or more assigned products do not exist';
  end if;

  if exists (
    select 1
    from jsonb_array_elements(p_choices) choice(value)
    join public.product_option_choices existing
      on existing.id::text = choice.value->>'id'
    where existing.group_id <> v_group_id
  ) then
    raise exception 'A selected choice belongs to another option group';
  end if;

  insert into public.product_option_groups (
    id, name, description, is_required, is_enabled, sort_order, updated_at
  ) values (
    v_group_id,
    v_name,
    nullif(trim(p_group->>'description'), ''),
    coalesce((p_group->>'is_required')::boolean, false),
    coalesce((p_group->>'is_enabled')::boolean, true),
    coalesce((p_group->>'sort_order')::integer, 0),
    now()
  )
  on conflict (id) do update set
    name = excluded.name,
    description = excluded.description,
    is_required = excluded.is_required,
    is_enabled = excluded.is_enabled,
    sort_order = excluded.sort_order,
    updated_at = now();

  delete from public.product_option_choices existing
  where existing.group_id = v_group_id
    and not exists (
      select 1
      from jsonb_array_elements(p_choices) choice(value)
      where nullif(choice.value->>'id', '') = existing.id::text
    );

  for v_choice in select value from jsonb_array_elements(p_choices)
  loop
    v_name := trim(v_choice->>'name');
    if nullif(v_choice->>'id', '') is not null then
      v_choice_id := (v_choice->>'id')::uuid;
      update public.product_option_choices
      set name = v_name,
          is_enabled = true,
          sort_order = coalesce((v_choice->>'sort_order')::integer, 0)
      where id = v_choice_id and group_id = v_group_id;
      if not found then
        raise exception 'A selected option choice no longer exists';
      end if;
    else
      insert into public.product_option_choices (
        group_id, name, is_enabled, sort_order
      ) values (
        v_group_id,
        v_name,
        true,
        coalesce((v_choice->>'sort_order')::integer, 0)
      );
    end if;
  end loop;

  delete from public.product_option_group_products
  where group_id = v_group_id;
  execute $query$
    insert into public.product_option_group_products (group_id, product_id)
    select $1, p.id
    from public.products p
    join jsonb_array_elements_text($2::jsonb) assigned(product_id)
      on p.id::text = assigned.product_id
  $query$ using v_group_id, p_product_ids;

  return v_group_id;
end;
$$;

create or replace function public.save_product_addon(
  p_addon jsonb,
  p_product_ids jsonb
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_addon_id uuid;
  v_name text;
  v_price numeric(12,2);
  v_count integer;
  v_input_count integer;
  v_unique_count integer;
begin
  if not public.is_admin() then
    raise exception 'Administrator access is required';
  end if;
  if jsonb_typeof(p_addon) is distinct from 'object'
     or jsonb_typeof(p_product_ids) is distinct from 'array' then
    raise exception 'Invalid add-on save payload';
  end if;
  if jsonb_array_length(p_product_ids) = 0 then
    raise exception 'An add-on and at least one product are required';
  end if;

  v_addon_id := nullif(p_addon->>'id', '')::uuid;
  v_name := trim(coalesce(p_addon->>'name', ''));
  v_price := coalesce(nullif(p_addon->>'price', '')::numeric, 0);
  if v_addon_id is null or length(v_name) not between 1 and 100
     or v_price < 0 or v_price = 'NaN'::numeric then
    raise exception 'A valid add-on ID, name, and non-negative price are required';
  end if;

  if exists (
    select 1 from jsonb_array_elements(p_product_ids) product(value)
    where jsonb_typeof(product.value) is distinct from 'string'
       or coalesce(product.value #>> '{}', '') = ''
  ) then
    raise exception 'Product assignments must contain valid product IDs';
  end if;
  select count(*), count(distinct product.value #>> '{}')
  into v_input_count, v_unique_count
  from jsonb_array_elements(p_product_ids) product(value);
  if v_input_count <> v_unique_count then
    raise exception 'A product cannot be assigned more than once';
  end if;
  select count(*) into v_count
  from public.products p
  where p.id::text in (
    select product.value #>> '{}'
    from jsonb_array_elements(p_product_ids) product(value)
  );
  if v_count <> v_input_count then
    raise exception 'One or more assigned products do not exist';
  end if;

  insert into public.product_addons (
    id, name, price, is_enabled, sort_order, updated_at
  ) values (
    v_addon_id,
    v_name,
    v_price,
    coalesce((p_addon->>'is_enabled')::boolean, true),
    coalesce((p_addon->>'sort_order')::integer, 0),
    now()
  )
  on conflict (id) do update set
    name = excluded.name,
    price = excluded.price,
    is_enabled = excluded.is_enabled,
    sort_order = excluded.sort_order,
    updated_at = now();

  delete from public.product_addon_products
  where addon_id = v_addon_id;
  execute $query$
    insert into public.product_addon_products (addon_id, product_id)
    select $1, p.id
    from public.products p
    join jsonb_array_elements_text($2::jsonb) assigned(product_id)
      on p.id::text = assigned.product_id
  $query$ using v_addon_id, p_product_ids;

  return v_addon_id;
end;
$$;

revoke all on function public.save_product_option_group(jsonb, jsonb, jsonb) from public;
revoke all on function public.save_product_addon(jsonb, jsonb) from public;
grant execute on function public.save_product_option_group(jsonb, jsonb, jsonb) to authenticated;
grant execute on function public.save_product_addon(jsonb, jsonb) to authenticated;

notify pgrst, 'reload schema';
commit;
