begin;

alter table public.instagram_ad_campaigns
  add column if not exists meta_insights jsonb not null default '{}'::jsonb,
  add column if not exists insights_synced_at timestamptz,
  add column if not exists insights_error text;

create index if not exists instagram_ad_campaigns_insights_due_idx
  on public.instagram_ad_campaigns(status, insights_synced_at)
  where meta_ad_id is not null and status in ('active','completed');

commit;
