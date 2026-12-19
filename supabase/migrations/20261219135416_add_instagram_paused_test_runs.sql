create table if not exists public.instagram_ad_test_runs (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references public.listings(id) on delete restrict,
  user_id uuid not null references auth.users(id) on delete restrict,
  admin_user_id uuid not null references auth.users(id) on delete restrict,
  duration_days integer not null default 1 check (duration_days in (1, 3, 7)),
  status text not null default 'preparing'
    check (status in ('preparing', 'prepared_paused', 'failed')),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  meta_campaign_id text,
  meta_adset_id text,
  meta_creative_id text,
  meta_ad_id text,
  idempotency_key text not null unique,
  attempt_count integer not null default 1 check (attempt_count > 0),
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint instagram_ad_test_runs_schedule_valid check (ends_at > starts_at)
);

create unique index if not exists instagram_ad_test_runs_one_preparing_per_listing
  on public.instagram_ad_test_runs(listing_id)
  where status = 'preparing';

alter table public.instagram_ad_test_runs enable row level security;
revoke all on public.instagram_ad_test_runs from public, anon, authenticated;
grant all on public.instagram_ad_test_runs to service_role;
