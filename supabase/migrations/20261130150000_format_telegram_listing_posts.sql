begin;

-- Format paid Telegram listing promotions with real line breaks, icons,
-- and Uzbekistan's address hierarchy (region/city before district).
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
  if new.status <> 'paid' or old.status = 'paid' then return new; end if;

  for v_item in
    select id, listing_id, unit_price_uzs, metadata
    from public.monetization_order_items
    where order_id = new.id and product_code = 'telegram_channel_post'
  loop
    select id, title, title_ru, description, listing_type, property_type, price, currency,
           area_m2, rooms, floor, floors_total, district, city, neighborhood, address,
           latitude, longitude, is_mortgage_available, primary_image_url, status
      into v_listing
    from public.listings
    where id = v_item.listing_id and owner_id = new.user_id;

    if not found then raise exception 'TELEGRAM_PROMOTION_LISTING_NOT_FOUND'; end if;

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
      nullif(v_listing.city, ''),
      nullif(v_listing.district, ''),
      nullif(v_listing.neighborhood, ''),
      nullif(v_listing.address, '')
    );

    v_details := concat_ws(chr(10),
      case when coalesce(v_listing.property_type, '') <> '' then '🏘 Mulk turi: ' || v_listing.property_type end,
      case when v_listing.rooms is not null then '🛏 Xonalar: ' || v_listing.rooms::text end,
      case when v_listing.area_m2 is not null then '📐 Maydon: ' || trim(to_char(v_listing.area_m2, 'FM999999990D99')) || ' m²' end,
      case when v_listing.floor is not null then '🏢 Qavat: ' || v_listing.floor::text || coalesce('/' || v_listing.floors_total::text, '') end,
      case when v_listing.is_mortgage_available is true then '🏦 Ipotekaga mumkin' end,
      case when coalesce(v_listing.description, '') <> '' then '📝 ' || regexp_replace(btrim(v_listing.description), '[[:space:]]+', ' ', 'g') end
    );

    v_message := concat_ws(chr(10),
      case when lower(coalesce(v_listing.listing_type, '')) in ('rent','ijara') then '🔑 Ijara' else '🏠 Sotuv' end,
      '💰 Narxi: ' || trim(to_char(v_listing.price, 'FM999999999999990D99')) || ' ' || coalesce(v_listing.currency, 'UZS'),
      nullif(v_details, ''),
      case when coalesce(v_location, '') <> '' then '📍 Manzil: ' || v_location end,
      '🌐 RoyalHouse.uz orqali joylashtirildi'
    );

    insert into public.telegram_broadcast_campaigns (
      title, message, button_text, button_url, audience, status,
      media_url, media_type, destination, recipient_count, delivered_count, failed_count, finished_at,
      channel_chat_id, scheduled_at, scheduled_timezone, monetization_order_item_id, media_urls
    ) values (
      coalesce(nullif(v_listing.title, ''), 'Ko‘chmas mulk e’loni'),
      v_message,
      'E’lonni saytda ko‘rish',
      'https://royalhouse.uz/listings/' || v_listing.id::text || '#listing-location',
      'all', case when v_listing.status = 'active' then 'queued' else 'failed' end,
      case when jsonb_array_length(v_media) > 0 then v_media->>0 else null end,
      case when jsonb_array_length(v_media) > 0 then 'image' else null end,
      'channel', 0, 0,
      case when v_listing.status = 'active' then 0 else 1 end,
      case when v_listing.status = 'active' then null else now() end,
      null,
      case
        when v_listing.status <> 'active' then null
        else coalesce(nullif(v_item.metadata->>'scheduled_at', '')::timestamptz, now())
      end,
      coalesce(nullif(v_item.metadata->>'scheduled_timezone', ''), 'Asia/Tashkent'),
      v_item.id, v_media
    )
    on conflict (monetization_order_item_id) where monetization_order_item_id is not null
    do nothing;
  end loop;
  return new;
end;
$$;

revoke all on function public.enqueue_paid_telegram_listing_promotions() from public, anon, authenticated;

commit;
