begin;

create table if not exists public.instagram_ad_insights (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.instagram_ad_campaigns(id) on delete restrict,
  date_start date not null,
  date_stop date not null,
  impressions bigint not null default 0 check (impressions >= 0),
  reach bigint not null default 0 check (reach >= 0),
  clicks bigint not null default 0 check (clicks >= 0),
  spend numeric(14,2) not null default 0 check (spend >= 0),
  actions jsonb not null default '[]'::jsonb,
  synced_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (campaign_id, date_start, date_stop),
  check (date_stop >= date_start)
);

create index if not exists instagram_ad_insights_campaign_date_idx
  on public.instagram_ad_insights(campaign_id, date_start desc);

alter table public.instagram_ad_insights enable row level security;
revoke all on public.instagram_ad_insights from anon, authenticated;
grant select, insert, update on public.instagram_ad_insights to service_role;

commit;
