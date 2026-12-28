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

create schema if not exists storage;
create table storage.buckets (
  id text primary key, name text not null, public boolean not null default false,
  file_size_limit bigint, allowed_mime_types text[]
);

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

\ir ../../supabase/migrations/20261213125017_add_instagram_promotion_pricing.sql
\ir ../../supabase/migrations/20261227110000_instagram_licensed_music_library.sql
\ir ../../supabase/migrations/20261227140000_instagram_reels_pricing_and_music.sql

do $$
begin
  if to_regclass('public.instagram_music_tracks') is null then raise exception 'CANONICAL_MUSIC_TABLE_MISSING'; end if;
  if to_regclass('public.instagram_music_library') is not null then raise exception 'DUPLICATE_MUSIC_TABLE_MUST_NOT_EXIST'; end if;
  if not exists (select 1 from information_schema.columns where table_schema='public' and table_name='instagram_music_tracks' and column_name='updated_at') then raise exception 'MUSIC_TRACK_UPDATED_AT_MISSING'; end if;
end $$;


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
  if v_price <> 190000 or v_active then raise exception 'Unexpected 1-day package result: price %, active %', v_price, v_active; end if;

  select price_uzs, active into v_price, v_active
  from public.monetization_products where code = 'instagram_listing_3d';
  if v_price <> 372000 or v_active then raise exception 'Unexpected 3-day package result: price %, active %', v_price, v_active; end if;

  select price_uzs, active into v_price, v_active
  from public.monetization_products where code = 'instagram_listing_7d';
  if v_price <> 735000 or v_active then raise exception 'Unexpected 7-day package result: price %, active %', v_price, v_active; end if;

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


-- Minimal disposable fixture for the RoyalHouse wallet checkout extension.
-- It models only the columns consumed by the additive wallet migration.
create table public.monetization_orders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id),
  status text not null,
  provider text not null,
  subtotal_uzs numeric(18,2) not null,
  currency text not null default 'UZS',
  provider_order_id text,
  idempotency_key text,
  updated_at timestamptz not null default now()
);
create table public.wallet_accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id),
  status text not null,
  balance numeric(18,2) not null
);
create table public.listings (
  id uuid primary key,
  owner_id uuid not null references auth.users(id),
  status text not null
);
create table public.monetization_order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.monetization_orders(id),
  product_code text not null,
  listing_id uuid references public.listings(id),
  quantity integer not null default 1,
  unit_price_uzs numeric(18,2) not null,
  created_at timestamptz not null default now()
);
create table public.wallet_transactions (
  id uuid primary key default gen_random_uuid(),
  wallet_id uuid not null references public.wallet_accounts(id),
  user_id uuid not null references auth.users(id),
  listing_id uuid references public.listings(id),
  type text not null,
  amount numeric(18,2) not null,
  balance_after numeric(18,2) not null,
  description text not null,
  status text not null,
  provider text not null
);

create or replace function public.activate_monetization_order(p_order_id uuid)
returns jsonb language sql security definer set search_path=public
as $$ select jsonb_build_object('order_id', p_order_id, 'activated', true) $$;

insert into public.listings(id, owner_id, status)
values ('22222222-2222-4222-8222-222222222222','11111111-1111-4111-8111-111111111111','active');
insert into public.wallet_accounts(id,user_id,status,balance)
values ('33333333-3333-4333-8333-333333333333','11111111-1111-4111-8111-111111111111','active',100000);

insert into public.monetization_orders(id,user_id,status,provider,subtotal_uzs,currency)
values ('44444444-4444-4444-8444-444444444444','11111111-1111-4111-8111-111111111111','awaiting_payment','unconfigured',91000,'UZS');
insert into public.monetization_order_items(order_id,product_code,listing_id,quantity,unit_price_uzs)
values ('44444444-4444-4444-8444-444444444444','instagram_listing_1d','22222222-2222-4222-8222-222222222222',1,91000);

\ir ../../supabase/migrations/20261219134205_allow_instagram_wallet_payments.sql


do $$
declare
  v_result jsonb;
  v_balance numeric;
  v_count integer;
begin
  v_result := public.pay_monetization_order_from_wallet(
    '44444444-4444-4444-8444-444444444444',
    '11111111-1111-4111-8111-111111111111'
  );
  if not (v_result->>'paid')::boolean or (v_result->>'already_paid')::boolean then
    raise exception 'Instagram wallet payment did not complete once: %', v_result;
  end if;

  select balance into v_balance from public.wallet_accounts
  where user_id='11111111-1111-4111-8111-111111111111' and status='active';
  if v_balance <> 9000 then raise exception 'Unexpected wallet balance after Instagram debit: %', v_balance; end if;

  select count(*) into v_count from public.wallet_transactions
  where provider='wallet' and amount=91000;
  if v_count <> 1 then raise exception 'Expected one wallet transaction, got %', v_count; end if;

  v_result := public.pay_monetization_order_from_wallet(
    '44444444-4444-4444-8444-444444444444',
    '11111111-1111-4111-8111-111111111111'
  );
  if not (v_result->>'already_paid')::boolean then
    raise exception 'Wallet retry was not idempotent: %', v_result;
  end if;

  select count(*) into v_count from public.wallet_transactions
  where provider='wallet' and amount=91000;
  if v_count <> 1 then raise exception 'Wallet retry created a duplicate debit'; end if;

  if has_function_privilege('anon', 'public.pay_monetization_order_from_wallet(uuid,uuid)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.pay_monetization_order_from_wallet(uuid,uuid)', 'EXECUTE') then
    raise exception 'Only service_role may execute wallet payment RPC';
  end if;
  if not has_function_privilege('service_role', 'public.pay_monetization_order_from_wallet(uuid,uuid)', 'EXECUTE') then
    raise exception 'service_role must execute wallet payment RPC';
  end if;
end $$;

select 'Instagram wallet payment migration test passed' as result;

create table public.profiles (id uuid primary key references auth.users(id), account_type text not null);
insert into public.profiles(id,account_type) values ('11111111-1111-4111-8111-111111111111','individual');
create table public.realtor_profiles (user_id uuid primary key references auth.users(id), verification_status text);
create schema if not exists storage;
create table storage.buckets (
  id text primary key, name text not null, public boolean not null default false,
  file_size_limit bigint, allowed_mime_types text[]
);


\ir ../../supabase/migrations/20261227160000_instagram_music_wallet_reels.sql

insert into public.monetization_products(code,name,name_ru,description,description_ru,price_uzs,duration_days,product_type,audience,unit,quantity,active,metadata)
values ('instagram_reels_single','Instagram Reels','Instagram Reels','Reels creation','Reels creation',99000,0,'advertising','all','piece',1,true,'{}'::jsonb);

update public.wallet_accounts set balance=200000 where id='33333333-3333-4333-8333-333333333333';

do $test$
declare
  v_order uuid;
  v_result jsonb;
  v_balance numeric;
begin
  v_order := public.create_monetization_order_for_account(
    '11111111-1111-4111-8111-111111111111',
    'instagram_reels_single',
    '22222222-2222-4222-8222-222222222222',
    1,
    'reels-wallet-test-001'
  );
  v_result := public.pay_monetization_order_from_wallet(v_order,'11111111-1111-4111-8111-111111111111');
  if not (v_result->>'paid')::boolean then raise exception 'Reels wallet payment failed: %',v_result; end if;
  select balance into v_balance from public.wallet_accounts where id='33333333-3333-4333-8333-333333333333';
  if v_balance <> 101000 then raise exception 'Unexpected balance after Reels debit: %',v_balance; end if;
  if to_regclass('public.instagram_music_tracks') is null then raise exception 'Music catalog table was not created'; end if;
  if not exists(select 1 from storage.buckets where id='instagram-music-library' and public=false) then raise exception 'Music bucket must be private'; end if;
end;
$test$;

select 'Instagram Reels wallet and music migration test passed' as result;
