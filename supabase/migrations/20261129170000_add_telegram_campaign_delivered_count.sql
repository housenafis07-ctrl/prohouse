begin;

-- The campaign dispatcher writes delivered_count alongside sent_count.
-- Existing Production schema predates that field, so add it before the
-- Telegram channel promotion migration creates campaign rows.
alter table public.telegram_broadcast_campaigns
  add column if not exists delivered_count integer not null default 0;

commit;
