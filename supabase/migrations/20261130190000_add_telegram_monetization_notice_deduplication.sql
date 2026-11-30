begin;

-- A stable deduplication key prevents provider retries and cron retries from
-- sending the same payment/publication notice more than once.
alter table public.telegram_notification_queue
  add column if not exists dedupe_key text;

create unique index if not exists telegram_notification_queue_dedupe_key_uidx
  on public.telegram_notification_queue(dedupe_key);

commit;
