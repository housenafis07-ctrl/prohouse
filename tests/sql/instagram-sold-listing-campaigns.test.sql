\set ON_ERROR_STOP on

\\ir ../../supabase/migrations/20261225100000_cancel_instagram_campaigns_on_sold_listing.sql

begin;

insert into auth.users(id)
values ('11111111-1111-4111-8111-111111111111')
on conflict (id) do nothing;

insert into public.listings(id, owner_id, status)
values
  ('22222222-2222-4222-8222-222222222221','11111111-1111-4111-8111-111111111111','active'),
  ('22222222-2222-4222-8222-222222222222','11111111-1111-4111-8111-111111111111','active')
on conflict (id) do nothing;

insert into public.monetization_orders(id,user_id,status,provider,subtotal_uzs,currency)
values
  ('33333333-3333-4333-8333-333333333331','11111111-1111-4111-8111-111111111111','paid','test',1000,'UZS'),
  ('33333333-3333-4333-8333-333333333332','11111111-1111-4111-8111-111111111111','paid','test',1000,'UZS')
on conflict (id) do nothing;

insert into public.monetization_order_items(id,order_id,product_code,listing_id,quantity,unit_price_uzs)
values
  ('44444444-4444-4444-8444-444444444441','33333333-3333-4333-8333-333333333331','test', '22222222-2222-4222-8222-222222222221',1,1000),
  ('44444444-4444-4444-8444-444444444442','33333333-3333-4333-8333-333333333332','test', '22222222-2222-4222-8222-222222222222',1,1000)
on conflict (id) do nothing;

insert into public.instagram_ad_campaigns
  (id,order_item_id,order_id,user_id,listing_id,duration_days,status,idempotency_key,meta_campaign_id,meta_adset_id,meta_ad_id)
values
  ('55555555-5555-4555-8555-555555555551','44444444-4444-4444-8444-444444444441','33333333-3333-4333-8333-333333333331','11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222221',1,'active','sold-test-active','meta-campaign','meta-adset','meta-ad'),
  ('55555555-5555-4555-8555-555555555552','44444444-4444-4444-8444-444444444442','33333333-3333-4333-8333-333333333332','11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222',1,'approved_scheduled','sold-test-scheduled')
on conflict (id) do nothing;

update public.listings set status='sold'
where id in ('22222222-2222-4222-8222-222222222221','22222222-2222-4222-8222-222222222222');

do $$
declare v_active_status text; v_scheduled_status text; v_action text; v_events integer;
begin
  select status, worker_action into v_active_status, v_action
  from public.instagram_ad_campaigns where id='55555555-5555-4555-8555-555555555551';
  if v_active_status <> 'pausing' or v_action <> 'pause' then
    raise exception 'Active campaign was not queued for immediate pause';
  end if;

  select status into v_scheduled_status
  from public.instagram_ad_campaigns where id='55555555-5555-4555-8555-555555555552';
  if v_scheduled_status <> 'cancelled' then
    raise exception 'Scheduled campaign was not cancelled';
  end if;

  select count(*) into v_events
  from public.instagram_ad_campaign_events
  where campaign_id in ('55555555-5555-4555-8555-555555555551','55555555-5555-4555-8555-555555555552')
    and event_type like 'listing_marked_sold_%';
  if v_events <> 2 then raise exception 'Expected two sold lifecycle audit events, got %', v_events; end if;
end $$;

rollback;

select 'Instagram sold-listing campaign lifecycle test passed' as result;
