\set ON_ERROR_STOP on
create extension if not exists pgcrypto;
create schema if not exists auth;
do $$
begin
  if not exists (select 1 from pg_roles where rolname='anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname='service_role') then create role service_role nologin; end if;
end $$;

create table auth.users(id uuid primary key);
insert into auth.users values ('11111111-1111-4111-8111-111111111111');
create table public.listings(id uuid primary key, owner_id uuid not null references auth.users(id), status text not null);
create table public.monetization_products(code text primary key, duration_days integer not null);
create table public.monetization_orders(id uuid primary key, user_id uuid not null references auth.users(id), status text not null);
create table public.monetization_order_items(
 id uuid primary key, order_id uuid not null references public.monetization_orders(id),
 product_code text not null, listing_id uuid references public.listings(id), metadata jsonb not null default '{}'::jsonb
);
insert into public.listings values ('22222222-2222-4222-8222-222222222222','11111111-1111-4111-8111-111111111111','active');
insert into public.monetization_products values ('instagram_listing_1d',1),('instagram_listing_3d',3),('instagram_listing_7d',7);
insert into public.monetization_orders values ('33333333-3333-4333-8333-333333333333','11111111-1111-4111-8111-111111111111','pending');
insert into public.monetization_order_items values ('44444444-4444-4444-8444-444444444444','33333333-3333-4333-8333-333333333333','instagram_listing_1d','22222222-2222-4222-8222-222222222222','{}');

\ir ../../supabase/migrations/20261212100000_add_instagram_campaign_lifecycle.sql

update public.monetization_orders set status='paid' where id='33333333-3333-4333-8333-333333333333';
do $$
declare v_count integer; v_campaign_id uuid; v_action text;
begin
 select count(*) into v_count from public.instagram_ad_campaigns;
 select id into v_campaign_id from public.instagram_ad_campaigns limit 1;
 if v_count<>1 then raise exception 'Paid order must enqueue exactly one campaign; got %',v_count; end if;
 update public.monetization_orders set status='paid' where id='33333333-3333-4333-8333-333333333333';
 select count(*) into v_count from public.instagram_ad_campaigns;
 if v_count<>1 then raise exception 'Repeated paid transition duplicated campaign'; end if;
 if has_function_privilege('anon','public.claim_due_instagram_campaign_actions(integer)','EXECUTE')
   or has_function_privilege('authenticated','public.claim_due_instagram_campaign_actions(integer)','EXECUTE') then
   raise exception 'Campaign claim RPC must not be executable by browser roles';
 end if;
 if not has_function_privilege('service_role','public.claim_due_instagram_campaign_actions(integer)','EXECUTE') then
   raise exception 'service_role must execute campaign claim RPC';
 end if;
 update public.instagram_ad_campaigns set status='scheduled',starts_at=now()-interval '1 minute',ends_at=now()+interval '1 day'
 where id=v_campaign_id;
 select action into v_action from public.claim_due_instagram_campaign_actions(5) where id=v_campaign_id;
 if v_action<>'activate' then raise exception 'Expected activation job, got %',v_action; end if;
 if (select status from public.instagram_ad_campaigns where id=v_campaign_id)<>'activating' then
   raise exception 'Activation claim must atomically lease the campaign';
 end if;
 update public.instagram_ad_campaigns set status='active',worker_action=null,lease_until=null,starts_at=now()-interval '2 minutes',ends_at=now()-interval '1 minute'
 where id=v_campaign_id;
 select action into v_action from public.claim_due_instagram_campaign_actions(5) where id=v_campaign_id;
 if v_action<>'pause' then raise exception 'Expected pause job, got %',v_action; end if;
 if (select status from public.instagram_ad_campaigns where id=v_campaign_id)<>'pausing' then
   raise exception 'Pause claim must atomically lease the campaign';
 end if;
end $$;
select 'Instagram campaign lifecycle migration test passed' as result;
