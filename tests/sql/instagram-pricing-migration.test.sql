\set ON_ERROR_STOP on

-- Disposable PostgreSQL fixture for the Instagram pricing migration.
-- This runs only inside the GitHub Actions postgres service, never Supabase.
create extension if not exists pgcrypto;
create schema if not exists auth;

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin; end if;
end $$;

create table auth.users (
  id uuid primary key
);

insert into auth.users(id) values ('11111111-1111-4111-8111-111111111111');

create table public.monetization_products (
  code text primary key,
  name text not null,
  name_ru text,
  description text,
  description_ru text,
  price_uzs numeric(18,2) not null default 0,
  duration_days integer not null default 1,
  boost_rank integer not null default 0,
  badge text,
  product_type text not null,
  audience text not null,
  unit text not null,
  quantity integer not null default 1,
  active boolean not null default false,
  metadata jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create table public.monetization_price_audit (
  id uuid primary key default gen_random_uuid(),
  product_code text not null,
  admin_user_id uuid not null references auth.users(id) on delete restrict,
  old_price_uzs numeric(18,2) not null,
  new_price_uzs numeric(18,2) not null,
  old_duration_days integer not null,
  new_duration_days integer not null,
  old_active boolean not null,
  new_active boolean not null,
  created_at timestamptz not null default now()
);

\ir ../../supabase/migrations/20261211180000_add_instagram_promotion_pricing.sql

do $$
declare
  v_result jsonb;
  v_count integer;
  v_price numeric;
  v_active boolean;
  v_sales_enabled boolean;
begin
  select count(*) into v_count
  from public.monetization_products
  where code in ('instagram_listing_1d','instagram_listing_3d','instagram_listing_7d')
    and active = false
    and metadata->>'availability' = 'planned';
  if v_count <> 3 then raise exception 'Expected exactly 3 disabled planned packages, got %', v_count; end if;

  v_result := public.admin_update_instagram_promotion_pricing(
    2.50, 12101.96, 3.000, 1000, false,
    '11111111-1111-4111-8111-111111111111'
  );

  if (v_result->>'updated_packages')::integer <> 3 then raise exception 'RPC did not update all 3 packages'; end if;

  select price_uzs, active into v_price, v_active
  from public.monetization_products where code = 'instagram_listing_1d';
  if v_price <> 91000 or v_active then raise exception 'Unexpected 1-day package result: price %, active %', v_price, v_active; end if;

  select price_uzs, active into v_price, v_active
  from public.monetization_products where code = 'instagram_listing_3d';
  if v_price <> 273000 or v_active then raise exception 'Unexpected 3-day package result: price %, active %', v_price, v_active; end if;

  select price_uzs, active into v_price, v_active
  from public.monetization_products where code = 'instagram_listing_7d';
  if v_price <> 636000 or v_active then raise exception 'Unexpected 7-day package result: price %, active %', v_price, v_active; end if;

  select sales_enabled into v_sales_enabled
  from public.instagram_promotion_pricing where id = true;
  if v_sales_enabled then raise exception 'Sales must remain disabled'; end if;

  select count(*) into v_count from public.monetization_price_audit
  where product_code like 'instagram_listing_%';
  if v_count <> 3 then raise exception 'Expected 3 audit records, got %', v_count; end if;

  if has_function_privilege('anon', 'public.admin_update_instagram_promotion_pricing(numeric,numeric,numeric,integer,boolean,uuid)', 'EXECUTE') then
    raise exception 'anon must not execute pricing RPC';
  end if;
  if has_function_privilege('authenticated', 'public.admin_update_instagram_promotion_pricing(numeric,numeric,numeric,integer,boolean,uuid)', 'EXECUTE') then
    raise exception 'authenticated must not execute pricing RPC';
  end if;
  if not has_function_privilege('service_role', 'public.admin_update_instagram_promotion_pricing(numeric,numeric,numeric,integer,boolean,uuid)', 'EXECUTE') then
    raise exception 'service_role must execute pricing RPC';
  end if;
end $$;

select 'Instagram pricing migration test passed' as result;
