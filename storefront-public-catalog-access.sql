-- Replace unsafe catalog/shipping policies with guest visibility and admin-only management.
-- Customer profiles, orders, expenses, payment-method policies, and data remain untouched.
begin;

do $preflight$
declare
  v_table text;
  v_has_rls boolean;
begin
  if to_regprocedure('public.is_admin()') is null then
    raise exception 'public.is_admin() is required to protect catalog and shipping management';
  end if;

  if not has_function_privilege('authenticated', 'public.is_admin()', 'EXECUTE') then
    raise exception 'authenticated must be able to evaluate public.is_admin()';
  end if;

  if pg_has_role('authenticated', 'anon', 'USAGE') then
    raise exception 'authenticated must not inherit the anonymous role';
  end if;

  if exists (
    select 1
    from pg_roles r
    where r.rolbypassrls
      and pg_has_role('authenticated', r.oid, 'USAGE')
  ) then
    raise exception 'authenticated or an inherited role must not bypass RLS';
  end if;

  if exists (
    select 1
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relname = any(array[
        'products', 'product_variants', 'menu_items',
        'discount_campaigns', 'shipping_methods'
      ])
      and pg_has_role('authenticated', c.relowner, 'USAGE')
  ) then
    raise exception 'authenticated must not own catalog or shipping tables or inherit table ownership';
  end if;

  foreach v_table in array array[
    'products',
    'product_variants',
    'menu_items',
    'discount_campaigns',
    'shipping_methods'
  ]
  loop
    select c.relrowsecurity
    into v_has_rls
    from pg_class c
    where c.oid = to_regclass(format('public.%I', v_table));

    if not found or v_has_rls is distinct from true then
      raise exception 'RLS must already be enabled on public.%; refusing to change catalog access', v_table;
    end if;
  end loop;
end;
$preflight$;

do $replace_policies$
declare
  v_table text;
  v_policy record;
begin
  foreach v_table in array array[
    'products',
    'product_variants',
    'menu_items',
    'discount_campaigns'
  ]
  loop
    for v_policy in
      select policyname
      from pg_policies
      where schemaname = 'public' and tablename = v_table
    loop
      execute format('drop policy %I on public.%I', v_policy.policyname, v_table);
    end loop;
  end loop;
end;
$replace_policies$;

do $replace_shipping_policies$
declare
  v_policy record;
begin
  for v_policy in
    select policyname, permissive, cmd, roles
    from pg_policies
    where schemaname = 'public' and tablename = 'shipping_methods'
  loop
    if (
      v_policy.permissive = 'RESTRICTIVE'
      and v_policy.cmd in ('SELECT', 'ALL')
      and (
        v_policy.roles @> array['public']::name[]
        or v_policy.roles @> array['anon']::name[]
        or v_policy.roles @> array['authenticated']::name[]
      )
    ) or (
      v_policy.permissive = 'PERMISSIVE'
      and v_policy.cmd in ('INSERT', 'UPDATE', 'DELETE', 'ALL')
      and (
        v_policy.roles @> array['public']::name[]
        or v_policy.roles @> array['anon']::name[]
        or v_policy.roles @> array['authenticated']::name[]
      )
    ) then
      execute format('drop policy %I on public.shipping_methods', v_policy.policyname);
    end if;
  end loop;
end;
$replace_shipping_policies$;

create policy products_guest_visible_select
  on public.products as permissive for select to anon
  using (is_visible is true);
create policy products_admin_all
  on public.products as permissive for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

create policy variants_guest_visible_select
  on public.product_variants as permissive for select to anon
  using (
    is_active is true
    and exists (
      select 1 from public.products p
      where p.id = product_variants.product_id and p.is_visible is true
    )
  );
create policy variants_admin_all
  on public.product_variants as permissive for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

create policy menu_items_guest_visible_select
  on public.menu_items as permissive for select to anon
  using (is_visible is true);
create policy menu_items_admin_all
  on public.menu_items as permissive for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

create policy discounts_guest_applicable_select
  on public.discount_campaigns as permissive for select to anon
  using (
    is_active is true
    and (starts_at is null or starts_at <= now())
    and (ends_at is null or ends_at >= now())
    and exists (
      select 1 from public.products p
      where p.id = discount_campaigns.product_id and p.is_visible is true
    )
    and (
      variant_id is null
      or exists (
        select 1 from public.product_variants v
        where v.id = discount_campaigns.variant_id
          and v.product_id = discount_campaigns.product_id
          and v.is_active is true
      )
    )
  );
create policy discounts_admin_all
  on public.discount_campaigns as permissive for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

create policy shipping_methods_active_select
  on public.shipping_methods as permissive for select to anon, authenticated
  using (is_active is true);
create policy shipping_methods_anon_active_guard
  on public.shipping_methods as restrictive for select to anon
  using (is_active is true);
create policy shipping_methods_authenticated_active_guard
  on public.shipping_methods as restrictive for select to authenticated
  using (is_active is true or public.is_admin());
create policy shipping_methods_admin_all
  on public.shipping_methods as permissive for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

revoke select on table public.products, public.product_variants,
  public.discount_campaigns, public.menu_items from public, anon;
revoke insert, update, delete on table public.products, public.product_variants,
  public.menu_items, public.discount_campaigns, public.shipping_methods
  from public, anon;

do $column_grants$
declare
  v_table regclass;
  v_column record;
begin
  foreach v_table in array array[
    'public.products'::regclass,
    'public.product_variants'::regclass,
    'public.menu_items'::regclass,
    'public.discount_campaigns'::regclass,
    'public.shipping_methods'::regclass
  ]
  loop
    for v_column in
      select a.attname
      from pg_attribute a
      where a.attrelid = v_table and a.attnum > 0 and not a.attisdropped
    loop
      if v_table = any(array[
        'public.products'::regclass,
        'public.product_variants'::regclass,
        'public.menu_items'::regclass,
        'public.discount_campaigns'::regclass
      ]) then
        execute format(
          'revoke select (%1$I), insert (%1$I), update (%1$I), references (%1$I) on table %2$s from public, anon, authenticated',
          v_column.attname, v_table
        );
      else
        execute format(
          'revoke select (%1$I), insert (%1$I), update (%1$I), references (%1$I) on table %2$s from public, anon',
          v_column.attname, v_table
        );
      end if;
    end loop;
  end loop;
end;
$column_grants$;

grant select (id, name, price, stock, cod_fee, category, badge, image_url,
  description, is_visible, created_at) on table public.products to anon;
grant select (id, product_id, name, price, stock, cod_fee, badge, image_url,
  sku, is_active, is_default, sort_order) on table public.product_variants to anon;
grant select (id, name, product_id, variant_id, discount_type, discount_value,
  starts_at, ends_at, is_active, created_at) on table public.discount_campaigns to anon;

grant select on table public.menu_items to anon;
grant select on table public.shipping_methods to anon, authenticated;
grant select, insert, update, delete on table public.products,
  public.product_variants, public.menu_items, public.discount_campaigns,
  public.shipping_methods to authenticated;

do $anonymous_acl_check$
declare
  v_table text;
  v_relation regclass;
  v_allowed_columns text[];
  v_column record;
begin
  foreach v_table in array array[
    'products',
    'product_variants',
    'menu_items',
    'discount_campaigns',
    'shipping_methods'
  ]
  loop
    v_relation := to_regclass(format('public.%I', v_table));
    if has_table_privilege('anon', v_relation, 'INSERT')
       or has_table_privilege('anon', v_relation, 'UPDATE')
       or has_table_privilege('anon', v_relation, 'DELETE') then
      raise exception 'Anonymous write privileges remain on public.%; review inherited grants', v_table;
    end if;

    for v_column in
      select a.attnum, a.attname
      from pg_attribute a
      where a.attrelid = v_relation and a.attnum > 0 and not a.attisdropped
    loop
      if has_column_privilege('anon', v_relation, v_column.attnum, 'INSERT')
         or has_column_privilege('anon', v_relation, v_column.attnum, 'UPDATE') then
        raise exception 'Anonymous column write privilege remains on public.%.%; review inherited grants', v_table, v_column.attname;
      end if;
    end loop;
  end loop;

  foreach v_table in array array[
    'products',
    'product_variants',
    'discount_campaigns'
  ]
  loop
    v_relation := to_regclass(format('public.%I', v_table));
    v_allowed_columns := case v_table
      when 'products' then array[
        'id', 'name', 'price', 'stock', 'cod_fee', 'category', 'badge',
        'image_url', 'description', 'is_visible', 'created_at'
      ]
      when 'product_variants' then array[
        'id', 'product_id', 'name', 'price', 'stock', 'cod_fee', 'badge',
        'image_url', 'sku', 'is_active', 'is_default', 'sort_order'
      ]
      else array[
        'id', 'name', 'product_id', 'variant_id', 'discount_type',
        'discount_value', 'starts_at', 'ends_at', 'is_active', 'created_at'
      ]
    end;

    for v_column in
      select a.attnum, a.attname
      from pg_attribute a
      where a.attrelid = v_relation and a.attnum > 0 and not a.attisdropped
    loop
      if not (v_column.attname = any(v_allowed_columns))
         and has_column_privilege('anon', v_relation, v_column.attnum, 'SELECT') then
        raise exception 'Anonymous SELECT remains on non-public column public.%.%', v_table, v_column.attname;
      end if;
    end loop;
  end loop;
end;
$anonymous_acl_check$;

create or replace function public.place_storefront_order(
  p_order jsonb,
  p_items jsonb
)
returns table(order_id text, order_ref text)
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_order_id public.orders.id%type;
  v_order_ref public.orders.order_ref%type;
  v_checkout_key uuid;
  v_existing_order record;
  v_item_json jsonb;
  v_option_json jsonb;
  v_addon_json jsonb;
  v_addon_quantity integer;
  v_validated_items jsonb := '[]'::jsonb;
  v_option_snapshot jsonb;
  v_addon_snapshot jsonb;
  v_product public.products%rowtype;
  v_variant public.product_variants%rowtype;
  v_item public.order_items%rowtype;
  v_group record;
  v_choice_name text;
  v_addon record;
  v_variant_id public.product_variants.id%type;
  v_quantity integer;
  v_requested_total bigint;
  v_base_price numeric(12,2);
  v_discount record;
  v_discount_amount numeric(12,2);
  v_original_unit_price numeric(12,2);
  v_discount_name text;
  v_addons_unit_total numeric(12,2);
  v_line_total numeric(12,2);
  v_unit_cod_fee numeric(12,2);
  v_cod_items_total numeric(12,2) := 0;
  v_has_product_cod_fee boolean := false;
  v_subtotal numeric(12,2) := 0;
  v_shipping_fee numeric(12,2);
  v_payment_fee numeric(12,2);
  v_shipping_method record;
  v_shipping_fee_record record;
  v_payment_method record;
  v_is_cod boolean;
  v_pay_on_delivery boolean;
  v_amount_paid numeric(12,2);
  v_matching_count integer;
begin
  if coalesce(trim(p_order->>'order_ref'), '') = '' then
    raise exception 'Order reference is required';
  end if;
  v_checkout_key := nullif(p_order->>'checkout_key', '')::uuid;
  if jsonb_typeof(p_items) is distinct from 'array'
     or jsonb_array_length(p_items) = 0 then
    raise exception 'At least one order item is required';
  end if;

  if v_checkout_key is not null then
    select existing.id, existing.order_ref into v_existing_order
    from public.orders as existing
    where existing.checkout_key = v_checkout_key;
    if found then
      return query select v_existing_order.id::text, v_existing_order.order_ref::text;
      return;
    end if;
  end if;

  for v_item_json in
    select value from jsonb_array_elements(p_items) as entry(value)
    order by value->>'product_id', coalesce(value->>'variant_id', '')
  loop
    v_quantity := coalesce((v_item_json->>'quantity')::integer, 0);
    if v_quantity <= 0 then
      raise exception 'Every order item must have a positive quantity';
    end if;

    select * into v_product
    from public.products
    where id::text = v_item_json->>'product_id' and is_visible = true
    for update;
    if not found then
      raise exception 'A product in this order is unavailable';
    end if;

    v_variant_id := null;
    v_base_price := v_product.price;
    if nullif(v_item_json->>'variant_id', '') is not null then
      select * into v_variant
      from public.product_variants
      where id::text = v_item_json->>'variant_id'
        and product_id = v_product.id and is_active = true
      for update;
      if not found then
        raise exception 'A selected product variant is unavailable';
      end if;
      v_variant_id := v_variant.id;
      v_base_price := v_variant.price;
    end if;
    select coalesce(sum((entry.value->>'quantity')::bigint), 0)
    into v_requested_total
    from jsonb_array_elements(p_items) as entry(value)
    where entry.value->>'product_id' = v_product.id::text
      and coalesce(entry.value->>'variant_id', '') = coalesce(v_item_json->>'variant_id', '');
    if v_variant_id is not null and v_requested_total > v_variant.stock then
      raise exception 'Requested quantity exceeds available variant stock';
    elsif v_variant_id is null and v_requested_total > v_product.stock then
      raise exception 'Requested quantity exceeds available product stock';
    end if;
    v_unit_cod_fee := case
      when v_variant_id is not null and v_variant.cod_fee is not null then v_variant.cod_fee
      else coalesce(v_product.cod_fee, 0)
    end;
    if v_unit_cod_fee > 0 then
      v_has_product_cod_fee := true;
      v_cod_items_total := v_cod_items_total + v_unit_cod_fee * v_quantity;
    end if;

    v_original_unit_price := round(greatest(0, v_base_price), 2);
    v_discount_amount := 0;
    v_discount_name := null;
    select discount_type, discount_value, name into v_discount
    from public.discount_campaigns
    where product_id = v_product.id and is_active = true
      and (starts_at is null or starts_at <= now())
      and (ends_at is null or ends_at >= now())
      and (variant_id = v_variant_id or variant_id is null)
    order by (variant_id is not null) desc, created_at desc
    limit 1;
    if found then
      v_discount_amount := case
        when v_discount.discount_type = 'percent'
          then v_base_price * v_discount.discount_value / 100
        else v_discount.discount_value
      end;
      v_discount_amount := round(least(v_original_unit_price, greatest(0, v_discount_amount)), 2);
      v_discount_name := v_discount.name;
      v_base_price := round(greatest(0, v_base_price - v_discount_amount), 2);
    else
      v_base_price := round(greatest(0, v_base_price), 2);
    end if;

    if jsonb_typeof(coalesce(v_item_json->'option_selections', '[]'::jsonb)) is distinct from 'array'
       or jsonb_typeof(coalesce(v_item_json->'addon_selections', '[]'::jsonb)) is distinct from 'array' then
      raise exception 'Product selections must be arrays';
    end if;

    for v_group in
      select g.id, g.name, g.is_required
      from public.product_option_groups g
      join public.product_option_group_products gp on gp.group_id = g.id
      where gp.product_id = v_product.id and g.is_enabled = true
    loop
      if v_group.is_required and not exists (
        select 1
        from jsonb_array_elements(coalesce(v_item_json->'option_selections', '[]'::jsonb)) as selected(value)
        where selected.value->>'group_id' = v_group.id::text
      ) then
        raise exception 'Please select a required option for product %', v_product.name;
      end if;
    end loop;

    if (
      select count(*) <> count(distinct selected.value->>'group_id')
      from jsonb_array_elements(coalesce(v_item_json->'option_selections', '[]'::jsonb)) as selected(value)
    ) then
      raise exception 'Choose no more than one choice per option group';
    end if;

    v_option_snapshot := '[]'::jsonb;
    for v_option_json in
      select value from jsonb_array_elements(coalesce(v_item_json->'option_selections', '[]'::jsonb))
    loop
      if not exists (
        select 1 from public.product_option_groups g
        join public.product_option_group_products gp on gp.group_id = g.id
        where g.id::text = v_option_json->>'group_id'
          and gp.product_id = v_product.id and g.is_enabled = true
      ) then
        raise exception 'A selected option group is not assigned to this product';
      end if;
      select c.name into v_choice_name
      from public.product_option_choices c
      join public.product_option_groups g on g.id = c.group_id
      join public.product_option_group_products gp on gp.group_id = g.id
      where c.id::text = v_option_json->>'choice_id'
        and c.group_id::text = v_option_json->>'group_id'
        and c.is_enabled = true and g.is_enabled = true
        and gp.product_id = v_product.id;
      if not found then
        raise exception 'A selected product option is no longer available';
      end if;
      v_option_snapshot := v_option_snapshot || jsonb_build_array(jsonb_build_object(
        'group_id', v_option_json->>'group_id',
        'group_name', (select name from public.product_option_groups where id::text = v_option_json->>'group_id'),
        'choice_id', v_option_json->>'choice_id',
        'choice_name', v_choice_name
      ));
    end loop;

    v_addons_unit_total := 0;
    v_addon_snapshot := '[]'::jsonb;
    if (
      select count(*) <> count(distinct selected.value->>'addon_id')
      from jsonb_array_elements(coalesce(v_item_json->'addon_selections', '[]'::jsonb)) as selected(value)
    ) then
      raise exception 'An add-on can only be selected once per product';
    end if;
    for v_addon_json in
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
    end loop;
    v_addons_unit_total := round(v_addons_unit_total, 2);
    v_line_total := round((v_base_price + v_addons_unit_total) * v_quantity, 2);
    v_subtotal := v_subtotal + v_line_total;
    v_validated_items := v_validated_items || jsonb_build_array(jsonb_build_object(
      'product_id', v_product.id,
      'product_name', v_product.name,
      'variant_id', v_variant_id,
      'variant_name', case when v_variant_id is null then null else v_variant.name end,
      'variant_sku', case when v_variant_id is null then null else v_variant.sku end,
      'unit_price', v_base_price,
      'original_unit_price', v_original_unit_price,
      'discount_amount', v_discount_amount,
      'discount_name', v_discount_name,
      'quantity', v_quantity,
      'line_total', v_line_total,
      'option_selections', v_option_snapshot,
      'addon_selections', v_addon_snapshot,
      'addons_unit_total', v_addons_unit_total
    ));
  end loop;

  v_subtotal := round(v_subtotal, 2);
  if abs(coalesce((p_order->>'subtotal')::numeric, 0) - v_subtotal) > 0.01 then
    raise exception 'Product pricing changed. Refresh your cart and try again.';
  end if;

  if nullif(p_order->>'shipping_method_id', '') is null then
    select count(*) into v_matching_count
    from public.shipping_methods
    where is_active = true
      and name = p_order->>'shipping_method'
      and (nullif(p_order->>'shipping_method_type', '') is null
        or method_type = p_order->>'shipping_method_type');
    if v_matching_count <> 1 then
      raise exception 'The selected shipping option is no longer available';
    end if;
    select id, name, method_type into v_shipping_method
    from public.shipping_methods
    where is_active = true
      and name = p_order->>'shipping_method'
      and (nullif(p_order->>'shipping_method_type', '') is null
        or method_type = p_order->>'shipping_method_type');
  else
    select id, name, method_type into v_shipping_method
    from public.shipping_methods
    where id::text = p_order->>'shipping_method_id' and is_active = true;
  end if;
  if not found then
    raise exception 'The selected shipping option is no longer available';
  end if;
  if v_shipping_method.name is distinct from p_order->>'shipping_method'
     or (nullif(p_order->>'shipping_method_type', '') is not null
       and v_shipping_method.method_type is distinct from p_order->>'shipping_method_type') then
    raise exception 'The selected shipping option is no longer available';
  end if;
  if v_shipping_method.method_type = 'courier' then
    if nullif(p_order->>'shipping_fee_id', '') is null then
      select id, shipping_method_id, amount into v_shipping_fee_record
      from public.shipping_fees
      where shipping_method_id = v_shipping_method.id and is_active = true
        and amount = coalesce((p_order->>'shipping_fee')::numeric, -1)
      order by id
      limit 1;
    else
      select id, shipping_method_id, amount into v_shipping_fee_record
      from public.shipping_fees
      where id::text = p_order->>'shipping_fee_id'
        and shipping_method_id = v_shipping_method.id and is_active = true;
    end if;
    if not found then
      raise exception 'Choose a valid shipping fee for this courier';
    end if;
    v_shipping_fee := greatest(v_shipping_fee_record.amount, 0);
  elsif v_shipping_method.method_type = 'external' then
    v_shipping_fee := 0;
  else
    raise exception 'The selected shipping option has an unsupported type';
  end if;

  if nullif(p_order->>'payment_method_id', '') is null then
    select count(*) into v_matching_count
    from public.payment_methods
    where is_visible = true and payment_name = p_order->>'payment_method';
    if v_matching_count <> 1 then
      raise exception 'The selected payment method is no longer available';
    end if;
    select id, payment_name, is_visible, deposit_required, deposit_percentage,
      receipt_required, reference_required, cod_fee
    into v_payment_method
    from public.payment_methods
    where is_visible = true and payment_name = p_order->>'payment_method';
  else
    select id, payment_name, is_visible, deposit_required, deposit_percentage,
      receipt_required, reference_required, cod_fee
    into v_payment_method
    from public.payment_methods
    where id::text = p_order->>'payment_method_id'
      and is_visible = true;
  end if;
  if not found then
    raise exception 'The selected payment method is no longer available';
  end if;
  if v_payment_method.payment_name is distinct from p_order->>'payment_method' then
    raise exception 'The selected payment method is no longer available';
  end if;
  if not exists (
    select 1 from public.payment_method_shipping_methods link
    where link.payment_method_id = v_payment_method.id
      and link.shipping_method_id = v_shipping_method.id
  ) then
    raise exception 'The selected payment method is not available for this shipping option';
  end if;

  v_is_cod := v_payment_method.payment_name ~* '(cash[[:space:]]*on[[:space:]]*delivery|(^|[^a-z])cod([^a-z]|$))';
  v_payment_fee := case
    when not v_is_cod then 0
    when v_has_product_cod_fee then round(v_cod_items_total, 2)
    else greatest(coalesce(v_payment_method.cod_fee, 0), 0)
  end;
  v_pay_on_delivery := v_is_cod
    and not coalesce(v_payment_method.deposit_required, false)
    and not coalesce(v_payment_method.receipt_required, false)
    and not coalesce(v_payment_method.reference_required, false);
  if v_pay_on_delivery and v_shipping_method.method_type = 'external' then
    raise exception 'Cash on delivery is not available with external shipping';
  end if;
  if coalesce(v_payment_method.receipt_required, false) then
    if coalesce(trim(p_order->>'receipt_image'), '') = ''
       or p_order->>'receipt_image' !~ '^receipts/[A-Za-z0-9._-]+$'
       or not exists (
         select 1 from storage.objects receipt
         where receipt.bucket_id = 'payment-receipts'
           and receipt.name = p_order->>'receipt_image'
       ) then
      raise exception 'A valid uploaded payment receipt is required';
    end if;
  elsif nullif(p_order->>'receipt_image', '') is not null
     and not exists (
       select 1 from storage.objects receipt
       where receipt.bucket_id = 'payment-receipts'
         and receipt.name = p_order->>'receipt_image'
     ) then
    raise exception 'The uploaded receipt could not be verified';
  end if;
  if coalesce(v_payment_method.reference_required, false)
     and coalesce(trim(p_order->>'reference_number'), '') = '' then
    raise exception 'A payment reference number is required';
  end if;
  v_amount_paid := case
    when v_pay_on_delivery then 0
    when coalesce(v_payment_method.deposit_required, false) then
      round(v_subtotal * (coalesce(v_payment_method.deposit_percentage, 0) / 100) + v_shipping_fee, 2)
    else round(v_subtotal + v_shipping_fee, 2)
  end;
  if abs(coalesce((p_order->>'shipping_fee')::numeric, 0) - v_shipping_fee) > 0.01
     or abs(coalesce((p_order->>'payment_fee')::numeric, 0) - v_payment_fee) > 0.01
     or abs(coalesce((p_order->>'total')::numeric, 0)
       - round(v_subtotal + v_shipping_fee + v_payment_fee, 2)) > 0.01
     or abs(coalesce((p_order->>'amount_paid')::numeric, 0) - v_amount_paid) > 0.01 then
    raise exception 'Checkout pricing changed. Review your order totals and try again.';
  end if;

  begin
    insert into public.orders (
    order_ref, customer_name, customer_username, phone, email, address,
    province, city, barangay, street, house_unit, zipcode, payment_method,
    shipping_method, shipping_method_type, notes, shipping_fee, payment_fee,
    subtotal, total, amount_paid, payment_status, receipt_image,
    reference_number, paid_at, status, checkout_key
    ) values (
    trim(p_order->>'order_ref'), trim(p_order->>'customer_name'),
    nullif(trim(p_order->>'customer_username'), ''), trim(p_order->>'phone'),
    nullif(trim(p_order->>'email'), ''), trim(p_order->>'address'),
    trim(p_order->>'province'), trim(p_order->>'city'),
    trim(p_order->>'barangay'), trim(p_order->>'street'),
    trim(p_order->>'house_unit'), nullif(trim(p_order->>'zipcode'), ''),
    trim(p_order->>'payment_method'), nullif(trim(p_order->>'shipping_method'), ''),
    nullif(trim(p_order->>'shipping_method_type'), ''),
    nullif(trim(p_order->>'notes'), ''), v_shipping_fee, v_payment_fee,
    v_subtotal, round(v_subtotal + v_shipping_fee + v_payment_fee, 2),
    v_amount_paid,
    'Pending', nullif(p_order->>'receipt_image', ''),
    nullif(trim(p_order->>'reference_number'), ''),
    nullif(p_order->>'paid_at', '')::timestamptz, 'Pending',
    v_checkout_key
    )
    returning orders.id, orders.order_ref into v_order_id, v_order_ref;
  exception when unique_violation then
    if v_checkout_key is not null then
      select existing.id, existing.order_ref into v_existing_order
      from public.orders as existing
      where existing.checkout_key = v_checkout_key;
      if found then
        return query select v_existing_order.id::text, v_existing_order.order_ref::text;
        return;
      end if;
    end if;
    raise;
  end;

  for v_item_json in select value from jsonb_array_elements(v_validated_items)
  loop
    v_item := jsonb_populate_record(
      null::public.order_items,
      jsonb_build_object(
        'product_id', v_item_json->'product_id',
        'product_name', v_item_json->'product_name',
        'variant_id', v_item_json->'variant_id',
        'variant_name', v_item_json->'variant_name',
        'variant_sku', v_item_json->'variant_sku',
        'unit_price', v_item_json->'unit_price',
        'quantity', v_item_json->'quantity',
        'line_total', v_item_json->'line_total'
      )
    );
    insert into public.order_items (
      order_id, product_id, product_name, variant_id, variant_name,
      variant_sku, unit_price, quantity, line_total,
      option_selections, addon_selections, addons_unit_total,
      original_unit_price, discount_amount, discount_name
    ) values (
      v_order_id, v_item.product_id, v_item.product_name,
      v_item.variant_id, v_item.variant_name, v_item.variant_sku,
      v_item.unit_price, v_item.quantity, v_item.line_total,
      v_item_json->'option_selections',
      v_item_json->'addon_selections',
      (v_item_json->>'addons_unit_total')::numeric,
      (v_item_json->>'original_unit_price')::numeric,
      (v_item_json->>'discount_amount')::numeric,
      nullif(v_item_json->>'discount_name', '')
    );
  end loop;

  return query select v_order_id::text, v_order_ref::text;
end;
$$;

revoke all on function public.place_storefront_order(jsonb, jsonb) from public;
grant execute on function public.place_storefront_order(jsonb, jsonb) to anon, authenticated;

do $retire_customer_gate_helper$
begin
  if to_regprocedure('public.place_storefront_order_before_customer_gate(jsonb,jsonb)') is not null then
    execute 'revoke all on function public.place_storefront_order_before_customer_gate(jsonb, jsonb) from public, anon, authenticated';
  end if;
end;
$retire_customer_gate_helper$;

commit;
