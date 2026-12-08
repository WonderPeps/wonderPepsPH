-- Protocol-only categories for public info-page media.
-- Existing media and storage objects are preserved; their category remains NULL.
begin;

do $preflight$
begin
  if to_regclass('public.info_page_media') is null then
    raise exception 'public.info_page_media must exist before Protocol categories can be installed';
  end if;

  if not has_table_privilege('anon', 'public.info_page_media', 'SELECT')
     or not exists (
       select 1
       from pg_policies
       where schemaname = 'public'
         and tablename = 'info_page_media'
         and permissive = 'PERMISSIVE'
         and cmd in ('SELECT', 'ALL')
         and policyname <> 'protocol_categories_info_page_media_public_read'
         and (
           roles @> array['anon']::name[]
           or roles @> array['public']::name[]
         )
     ) then
    raise exception 'An existing anon SELECT grant and permissive read policy on public.info_page_media are required; inspect live policies before applying';
  end if;

  if to_regprocedure('public.is_admin()') is null
     or not has_function_privilege('authenticated', 'public.is_admin()', 'EXECUTE') then
    raise exception 'An executable public.is_admin() function is required to restrict category management';
  end if;

  if to_regclass('storage.buckets') is null
     or not exists (
       select 1
       from storage.buckets bucket
       where bucket.id = 'info-page-media'
         and bucket."public" is true
     ) then
    raise exception 'The existing public storage bucket info-page-media is required; this migration does not change storage settings';
  end if;
end;
$preflight$;

create table if not exists public.protocol_media_categories (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  sort_order integer not null default 0,
  is_visible boolean not null default true,
  created_at timestamptz not null default now(),
  constraint protocol_media_categories_name_nonempty
    check (char_length(btrim(name)) between 1 and 60)
);

create unique index if not exists protocol_media_categories_name_unique
  on public.protocol_media_categories (lower(btrim(name)));

alter table public.info_page_media
  add column if not exists category_id uuid;

do $category_page_check$
begin
  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.info_page_media'::regclass
      and conname = 'info_page_media_protocol_category_only'
  ) then
    alter table public.info_page_media
      add constraint info_page_media_protocol_category_only
      check (category_id is null or page_key is not distinct from 'protocol');
  end if;
end;
$category_page_check$;

do $category_fk$
begin
  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.info_page_media'::regclass
      and conname = 'info_page_media_category_id_fkey'
  ) then
    alter table public.info_page_media
      add constraint info_page_media_category_id_fkey
      foreign key (category_id)
      references public.protocol_media_categories(id)
      on delete set null;
  end if;
end;
$category_fk$;

create index if not exists info_page_media_protocol_category_idx
  on public.info_page_media (category_id)
  where page_key = 'protocol';

alter table public.protocol_media_categories enable row level security;
alter table public.info_page_media enable row level security;

revoke all on table public.protocol_media_categories from public, anon, authenticated;
grant select on table public.protocol_media_categories to anon, authenticated;
grant insert, update, delete on table public.protocol_media_categories to authenticated;

revoke truncate, trigger, references on table public.info_page_media
  from public, anon, authenticated;
revoke insert, update, delete on table public.info_page_media from public, anon;
grant insert, update, delete on table public.info_page_media to authenticated;

drop policy if exists protocol_media_categories_public_read
  on public.protocol_media_categories;
create policy protocol_media_categories_public_read
  on public.protocol_media_categories
  for select to anon, authenticated
  using (is_visible is true);

drop policy if exists protocol_media_categories_admin_manage
  on public.protocol_media_categories;
create policy protocol_media_categories_admin_manage
  on public.protocol_media_categories
  for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists protocol_categories_info_page_media_public_read
  on public.info_page_media;

-- Restrictive guards ensure broader pre-existing permissive policies cannot
-- expose hidden Protocol categories or allow non-admin users to manage media.
drop policy if exists protocol_categories_info_page_media_anon_public_guard
  on public.info_page_media;
create policy protocol_categories_info_page_media_anon_public_guard
  on public.info_page_media
  as restrictive
  for select to anon
  using (
    page_key is distinct from 'protocol'
    or category_id is null
    or exists (
      select 1
      from public.protocol_media_categories category
      where category.id = info_page_media.category_id
        and category.is_visible is true
    )
  );

drop policy if exists protocol_categories_info_page_media_authenticated_public_guard
  on public.info_page_media;
create policy protocol_categories_info_page_media_authenticated_public_guard
  on public.info_page_media
  as restrictive
  for select to authenticated
  using (
    public.is_admin()
    or page_key is distinct from 'protocol'
    or category_id is null
    or exists (
      select 1
      from public.protocol_media_categories category
      where category.id = info_page_media.category_id
        and category.is_visible is true
      )
  );

drop policy if exists protocol_categories_info_page_media_authenticated_admin_insert_guard
  on public.info_page_media;
create policy protocol_categories_info_page_media_authenticated_admin_insert_guard
  on public.info_page_media
  as restrictive
  for insert to authenticated
  with check (public.is_admin());

drop policy if exists protocol_categories_info_page_media_authenticated_admin_update_guard
  on public.info_page_media;
create policy protocol_categories_info_page_media_authenticated_admin_update_guard
  on public.info_page_media
  as restrictive
  for update to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists protocol_categories_info_page_media_authenticated_admin_delete_guard
  on public.info_page_media;
create policy protocol_categories_info_page_media_authenticated_admin_delete_guard
  on public.info_page_media
  as restrictive
  for delete to authenticated
  using (public.is_admin());

drop policy if exists protocol_categories_info_page_media_authenticated_admin_manage
  on public.info_page_media;
create policy protocol_categories_info_page_media_authenticated_admin_manage
  on public.info_page_media
  for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

commit;
