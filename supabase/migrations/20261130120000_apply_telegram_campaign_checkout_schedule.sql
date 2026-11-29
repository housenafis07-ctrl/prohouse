begin;

-- Apply the requested publication time selected before payment to the
-- campaign created by the paid-order trigger. The order item is written
-- before checkout starts, so payment callbacks remain the source of truth.
create or replace function public.apply_telegram_campaign_schedule_from_order_item()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_scheduled_at timestamptz;
  v_timezone text;
begin
  if new.monetization_order_item_id is null then
    return new;
  end if;

  select
    nullif(metadata->>'scheduled_at', '')::timestamptz,
    coalesce(nullif(metadata->>'scheduled_timezone', ''), 'Asia/Tashkent')
  into v_scheduled_at, v_timezone
  from public.monetization_order_items
  where id = new.monetization_order_item_id;

  if v_scheduled_at is not null then
    update public.telegram_broadcast_campaigns
       set scheduled_at = v_scheduled_at,
           scheduled_timezone = v_timezone
     where id = new.id
       and status = 'queued';
  end if;

  return new;
end;
$$;

revoke all on function public.apply_telegram_campaign_schedule_from_order_item() from public, anon, authenticated;

drop trigger if exists apply_telegram_campaign_schedule_from_order_item on public.telegram_broadcast_campaigns;
create trigger apply_telegram_campaign_schedule_from_order_item
after insert on public.telegram_broadcast_campaigns
for each row
when (new.monetization_order_item_id is not null)
execute function public.apply_telegram_campaign_schedule_from_order_item();

commit;
