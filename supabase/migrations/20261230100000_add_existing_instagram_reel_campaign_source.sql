begin;

-- Store the exact already-published Instagram media ID on a paid Target campaign.
-- Existing catalog prices are deliberately not changed by this migration.
alter table public.instagram_ad_campaigns
  add column if not exists instagram_media_id text;

create or replace function public.enqueue_paid_instagram_campaigns()
returns trigger language plpgsql security definer set search_path=public, pg_temp
as $$
declare v_item record;
begin
  if new.status <> 'paid' or old.status = 'paid' then return new; end if;
  for v_item in
    select i.id, i.listing_id, i.product_code, i.metadata, p.duration_days
    from public.monetization_order_items i
    join public.monetization_products p on p.code=i.product_code
    where i.order_id=new.id
      and i.product_code in ('instagram_listing_1d','instagram_listing_3d','instagram_listing_7d')
  loop
    if v_item.listing_id is null then raise exception 'INSTAGRAM_LISTING_REQUIRED'; end if;
    insert into public.instagram_ad_campaigns
      (order_item_id,order_id,user_id,listing_id,duration_days,instagram_media_id,idempotency_key,status)
    values
      (v_item.id,new.id,new.user_id,v_item.listing_id,v_item.duration_days,
       nullif(v_item.metadata->>'instagram_media_id',''),
       'instagram-order-item:'||v_item.id::text,'paid_pending_review')
    on conflict (order_item_id) do nothing;
  end loop;
  return new;
end;
$$;

revoke all on function public.enqueue_paid_instagram_campaigns() from public, anon, authenticated;

commit;
