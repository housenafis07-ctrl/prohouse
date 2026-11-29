begin;

-- One payment confirmation per paid Telegram-channel order.
create unique index if not exists telegram_notification_monetization_paid_once_idx
  on public.telegram_notification_queue(event_type)
  where event_type like 'monetization_paid:%';

create or replace function public.queue_telegram_monetization_paid_notification()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_item record;
  v_listing_title text;
  v_scheduled_at timestamptz;
  v_message text;
begin
  if new.status <> 'paid' or old.status = 'paid' then
    return new;
  end if;

  select oi.listing_id, oi.metadata
    into v_item
  from public.monetization_order_items oi
  where oi.order_id = new.id
    and oi.product_code = 'telegram_channel_post'
  order by oi.created_at
  limit 1;

  if not found then
    return new;
  end if;

  if not exists (
    select 1 from public.telegram_user_links tul
    where tul.profile_id = new.user_id
  ) then
    return new;
  end if;

  if v_item.listing_id is not null then
    select l.title into v_listing_title
    from public.listings l
    where l.id = v_item.listing_id;
  end if;

  begin
    v_scheduled_at := nullif(v_item.metadata ->> 'scheduled_at', '')::timestamptz;
  exception when others then
    v_scheduled_at := null;
  end;

  v_message := '✅ RoyalHouse — to‘lov muvaffaqiyatli amalga oshirildi'
    || E'\n' || '🏠 E’lon: ' || coalesce(v_listing_title, 'Sizning e’loningiz')
    || E'\n' || '📣 E’loningiz @Royal_house_uz Telegram kanalida joylashtiriladi.'
    || case when v_scheduled_at is not null
      then E'\n' || '🗓 Joylashtirish vaqti: '
        || to_char(v_scheduled_at at time zone 'Asia/Tashkent', 'DD.MM.YYYY HH24:MI')
        || ' (Toshkent vaqti)'
      else E'\n' || '⏱ E’lon to‘lov tasdiqlangach navbatga qo‘yildi.'
    end
    || E'\n' || '🔗 https://t.me/royal_house_uz';

  insert into public.telegram_notification_queue(profile_id, event_type, message)
  values (new.user_id, 'monetization_paid:' || new.id::text, v_message)
  on conflict (event_type) where event_type like 'monetization_paid:%' do nothing;

  return new;
end;
$$;

revoke all on function public.queue_telegram_monetization_paid_notification() from public, anon, authenticated;

drop trigger if exists monetization_order_paid_telegram_notice on public.monetization_orders;
create trigger monetization_order_paid_telegram_notice
  after update of status on public.monetization_orders
  for each row
  when (new.status = 'paid' and old.status is distinct from new.status)
  execute function public.queue_telegram_monetization_paid_notification();

commit;