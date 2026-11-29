begin;

-- Keep Telegram listing captions aligned with the live listing data.
-- Rental listings intentionally omit property type; dacha rentals get a dedicated heading.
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
  v_is_rent boolean;
  v_is_dacha boolean;
  v_property_label text;
begin
  if new.status <> 'paid' or old.status = 'paid' then return new; end if;

  for v_item in
    select id, listing_id, unit_price_uzs, metadata
    from public.monetization_order_items
    where order_id = new.id and product_code = 'telegram_channel_post'
  loop
    select id, title, title_ru, description, listing_type, property_type, taxonomy_code,
           price, currency, area_m2, rooms, floor, floors_total, district, city,
           neighborhood, address, latitude, longitude, is_mortgage_available,
           primary_image_url, status
      into v_listing
    from public.listings
    where id = v_item.listing_id and owner_id = new.user_id;

    if not found then raise exception 'TELEGRAM_PROMOTION_LISTING_NOT_FOUND'; end if;

    v_is_rent := lower(coalesce(v_listing.listing_type, '')) in ('rent','ijara','daily')
      or lower(coalesce(v_listing.taxonomy_code, '')) like 'rent\_%' escape '\';
    v_is_dacha := lower(coalesce(v_listing.taxonomy_code, '')) = 'rent_dacha'
      or lower(coalesce(v_listing.property_type, '')) in ('dacha','cottage','villa');

    v_property_label := case lower(coalesce(v_listing.property_type, ''))
      when 'house' then 'Hovli uy'
      when 'private_house' then 'Hovli uy'
      when 'apartment' then 'Kvartira'
      when 'flat' then 'Kvartira'
      when 'new_building' then 'Yangi qurilgan uy'
      when 'commercial' then 'Tijorat binosi'
      when 'land' then 'Yer uchastkasi'
      when 'dacha' then 'Dacha'
      when 'cottage' then 'Kottej'
      when 'villa' then 'Villa'
      else replace(coalesce(v_listing.property_type, ''), '_', ' ')
    end;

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
      case when not v_is_rent and coalesce(v_property_label, '') <> '' then '🏘 Mulk turi: ' || v_property_label end,
      case when v_listing.rooms is not null then '🛏 Xonalar: ' || v_listing.rooms::text end,
      case when v_listing.area_m2 is not null then '📐 Maydon: ' || trim(to_char(v_listing.area_m2, 'FM999999990D99')) || ' m²' end,
      case when v_listing.floor is not null then '🏢 Qavat: ' || v_listing.floor::text || coalesce('/' || v_listing.floors_total::text, '') end,
      case when not v_is_rent and v_listing.is_mortgage_available is true then '🏦 Ipotekaga mumkin' end,
      case when coalesce(v_listing.description, '') <> '' then '📝 ' || regexp_replace(btrim(v_listing.description), '[[:space:]]+', ' ', 'g') end
    );

    v_message := concat_ws(chr(10),
      case when v_is_dacha then '🏡 Dacha ijaraga beriladi'
           when v_is_rent then '🔑 Ijaraga beriladi'
           else '🏠 Sotiladi' end,
      case when v_listing.price is not null then
        '💰 Narxi: ' || trim(to_char(v_listing.price, 'FM999999999999990D99')) || ' ' ||
        case when upper(coalesce(v_listing.currency, 'UZS')) = 'UZS' then 'so‘m' else upper(v_listing.currency) end
      end,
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

-- Additional Telegram promotion ideas from the tariff proposal.
-- They are visible in Super Admin and the seller cabinet but remain disabled
-- until pinning, scheduled reposts, multi-post credits and combined TOP fulfilment are live.
insert into public.monetization_products
  (code, name, name_ru, description, description_ru, price_uzs, duration_days,
   boost_rank, badge, product_type, audience, unit, quantity, active, metadata)
values
  ('telegram_channel_pin_24h', 'Kanal yuqorisiga 24 soat mahkamlash',
   'Закрепление вверху канала на 24 часа',
   'Joylashtirilgan e’lonni RoyalHouse Telegram kanalida 24 soat yuqoriga mahkamlash.',
   'Закрепление опубликованного объявления вверху Telegram-канала RoyalHouse на 24 часа.',
   30000, 1, 0, 'Telegram PIN', 'advertising', 'all', 'day', 1, false,
   '{"destination":"channel","fulfillment":"pin_24h","availability":"planned"}'::jsonb),
  ('telegram_channel_repost_7d', '7 kun davomida qayta joylashtirish',
   'Повторная публикация в течение 7 дней',
   'E’lonni 7 kun ichida kelishilgan vaqtlarda Telegram kanalida qayta joylashtirish.',
   'Повторные публикации объявления в Telegram-канале по согласованному расписанию в течение 7 дней.',
   39000, 7, 0, 'Telegram REPOST', 'advertising', 'all', 'day', 1, false,
   '{"destination":"channel","fulfillment":"repost_7d","availability":"planned"}'::jsonb),
  ('telegram_channel_3pack', 'Telegram kanalga 3 marta joylashtirish',
   'Пакет из 3 публикаций в Telegram-канале',
   'Bitta e’lonni Telegram kanalida uch marta joylashtirish uchun paket.',
   'Пакет для трёх публикаций одного объявления в Telegram-канале.',
   149000, 30, 0, '3 ta post', 'advertising', 'all', 'one', 3, false,
   '{"destination":"channel","fulfillment":"three_posts","availability":"planned"}'::jsonb),
  ('telegram_top_bundle', 'Telegram + sayt TOP paketi',
   'Пакет Telegram + TOP на сайте',
   'E’lonni Telegram kanalida joylashtirish va RoyalHouse.uz saytida TOP ko‘rinishida ilgari surish paketi.',
   'Пакет публикации в Telegram-канале и продвижения объявления в TOP на RoyalHouse.uz.',
   99000, 7, 30, 'Telegram + TOP', 'advertising', 'all', 'day', 1, false,
   '{"destination":"channel","fulfillment":"telegram_and_site_top","availability":"planned"}'::jsonb)
on conflict (code) do update set
  name = excluded.name,
  name_ru = excluded.name_ru,
  description = excluded.description,
  description_ru = excluded.description_ru,
  duration_days = excluded.duration_days,
  boost_rank = excluded.boost_rank,
  badge = excluded.badge,
  product_type = excluded.product_type,
  audience = excluded.audience,
  unit = excluded.unit,
  quantity = excluded.quantity,
  metadata = excluded.metadata,
  updated_at = now();

commit;
