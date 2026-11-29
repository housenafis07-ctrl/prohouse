begin;

-- Paid Telegram channel promotion is an additional catalog product.
-- Keep it disabled until the channel bot permission and price are confirmed in Admin.
insert into public.monetization_products
  (code, name, description, price_uzs, duration_days, boost_rank, badge, product_type, audience, unit, quantity, active, metadata)
values
  ('telegram_channel_post', 'Telegram kanalga joylashtirish',
   'Tasdiqlangan e’lonni RoyalHouse Telegram kanalida pullik joylashtirish.',
   59000, 1, 0, 'Telegram', 'advertising', 'all', 'one', 1, false,
   '{"destination":"channel","channel":"@royal_houe_uz","auto_publish_after_payment":true}'::jsonb)
on conflict (code) do nothing;

alter table public.telegram_broadcast_campaigns
  add column if not exists monetization_order_item_id uuid
    references public.monetization_order_items(id) on delete set null,
  add column if not exists media_urls jsonb not null default '[]'::jsonb;

create unique index if not exists telegram_broadcast_campaigns_order_item_uidx
  on public.telegram_broadcast_campaigns(monetization_order_item_id)
  where monetization_order_item_id is not null;

-- Enforce listing ownership and active status at the database boundary too.
create or replace function public.validate_telegram_listing_promotion_item()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_owner uuid;
  v_status text;
begin
  if new.product_code <> 'telegram_channel_post' then
    return new;
  end if;
  if new.listing_id is null then
    raise exception 'TELEGRAM_PROMOTION_LISTING_REQUIRED' using errcode = '23514';
  end if;

  select o.user_id, l.status
    into v_owner, v_status
  from public.monetization_orders o
  join public.listings l on l.id = new.listing_id
  where o.id = new.order_id
    and l.owner_id = o.user_id;

  if not found then
    raise exception 'TELEGRAM_PROMOTION_LISTING_NOT_OWNED' using errcode = '23503';
  end if;
  if v_status <> 'active' then
    raise exception 'TELEGRAM_PROMOTION_LISTING_NOT_ACTIVE' using errcode = '23514';
  end if;
  return new;
end;
$$;

revoke all on function public.validate_telegram_listing_promotion_item() from public, anon, authenticated;

drop trigger if exists validate_telegram_listing_promotion_item on public.monetization_order_items;
create trigger validate_telegram_listing_promotion_item
before insert on public.monetization_order_items
for each row execute function public.validate_telegram_listing_promotion_item();

-- A paid monetization order creates one queued channel campaign per paid listing item.
-- The unique order-item index makes repeated payment callbacks idempotent.
create or replace function public.enqueue_paid_telegram_listing_promotions()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_item record;
  v_listing record;
  v_media jsonb;
  v_message text;
  v_location text;
  v_details text;
begin
  if new.status <> 'paid' or old.status = 'paid' then
    return new;
  end if;

  for v_item in
    select id, listing_id, unit_price_uzs
    from public.monetization_order_items
    where order_id = new.id and product_code = 'telegram_channel_post'
  loop
    select id, title, title_ru, listing_type, property_type, price, currency,
           area_m2, rooms, district, city, neighborhood, is_mortgage_available,
           primary_image_url, status
      into v_listing
    from public.listings
    where id = v_item.listing_id and owner_id = new.user_id;

    if not found then
      raise exception 'TELEGRAM_PROMOTION_LISTING_NOT_FOUND';
    end if;

    select coalesce(
      jsonb_agg(image_url order by sort_order, created_at)
        filter (where image_url is not null and image_url <> ''),
      '[]'::jsonb
    )
      into v_media
    from (
      select image_url, sort_order, created_at
      from public.listing_images
      where listing_id = v_listing.id
      order by sort_order asc, created_at asc
      limit 10
    ) images;

    if jsonb_array_length(v_media) = 0 and coalesce(v_listing.primary_image_url, '') <> '' then
      v_media := jsonb_build_array(v_listing.primary_image_url);
    end if;

    v_location := concat_ws(', ',
      nullif(v_listing.district, ''),
      nullif(v_listing.neighborhood, ''),
      nullif(v_listing.city, '')
    );

    v_details := concat_ws(E'\\n',
      case when v_listing.rooms is not null then '- ' || v_listing.rooms::text || ' xona' end,
      case when v_listing.area_m2 is not null then '- ' || trim(to_char(v_listing.area_m2, 'FM999999990D99')) || ' m²' end,
      case when v_listing.is_mortgage_available is true then '- Ipotekaga mos' end
    );

    v_message := concat_ws(E'\\n',
      case when lower(coalesce(v_listing.listing_type, '')) in ('rent','ijara') then '🔑 Ijara' else '🏠 Sotuv' end,
      '💰 Narxi: ' || trim(to_char(v_listing.price, 'FM999999999999990D99')) || ' ' || coalesce(v_listing.currency, 'UZS'),
      case when coalesce(v_details, '') <> '' then E'\\nUmumiy ma’lumot:\\n' || v_details end,
      case when coalesce(v_location, '') <> '' then '📍 Manzil: ' || v_location end,
      case when v_listing.status = 'active' then 'RoyalHouse.uz orqali joylashtirildi' else 'E’lon holati o‘zgargani sababli avtomatik joylashtirish to‘xtatildi.' end
    );

    insert into public.telegram_broadcast_campaigns (
      title, message, button_text, button_url, audience, status,
      media_url, media_type, destination, recipient_count, delivered_count, failed_count, finished_at,
      channel_chat_id, scheduled_at, scheduled_timezone, monetization_order_item_id, media_urls
    ) values (
      coalesce(nullif(v_listing.title, ''), 'Ko‘chmas mulk e’loni'),
      v_message,
      'E’lonni saytda ko‘rish',
      'https://royalhouse.uz/listings/' || v_listing.id::text,
      'all', case when v_listing.status = 'active' then 'queued' else 'failed' end,
      case when jsonb_array_length(v_media) > 0 then v_media->>0 else null end,
      case when jsonb_array_length(v_media) > 0 then 'image' else null end,
      'channel', 0, 0,
      case when v_listing.status = 'active' then 0 else 1 end,
      case when v_listing.status = 'active' then null else now() end,
      null,
      case when v_listing.status = 'active' then now() else null end,
      'Asia/Tashkent', v_item.id, v_media
    )
    on conflict (monetization_order_item_id) where monetization_order_item_id is not null
    do nothing;
  end loop;

  return new;
end;
$$;

revoke all on function public.enqueue_paid_telegram_listing_promotions() from public, anon, authenticated;

drop trigger if exists enqueue_paid_telegram_listing_promotions on public.monetization_orders;
create trigger enqueue_paid_telegram_listing_promotions
after update of status on public.monetization_orders
for each row
when (new.status = 'paid' and old.status is distinct from new.status)
execute function public.enqueue_paid_telegram_listing_promotions();

commit;
