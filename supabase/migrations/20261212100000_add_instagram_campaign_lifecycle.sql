begin;

create table if not exists public.instagram_ad_campaigns (
  id uuid primary key default gen_random_uuid(),
  order_item_id uuid not null unique references public.monetization_order_items(id) on delete restrict,
  order_id uuid not null references public.monetization_orders(id) on delete restrict,
  user_id uuid not null references auth.users(id) on delete restrict,
  listing_id uuid not null references public.listings(id) on delete restrict,
  duration_days integer not null check (duration_days in (1,3,7)),
  status text not null default 'paid_pending_review'
    check (status in ('paid_pending_review','rejected','approved_scheduled','preparing','scheduled','activating','active','pausing','completed','failed','cancelled','refund_review')),
  starts_at timestamptz,
  ends_at timestamptz,
  meta_campaign_id text,
  meta_adset_id text,
  meta_creative_id text,
  meta_ad_id text,
  idempotency_key text not null unique,
  attempt_count integer not null default 0,
  lease_until timestamptz,
  worker_action text check (worker_action in ('activate','pause')),
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint instagram_campaign_schedule_valid check (ends_at is null or starts_at is not null and ends_at > starts_at)
);

create index if not exists instagram_ad_campaigns_due_idx
  on public.instagram_ad_campaigns(status, starts_at, ends_at);

create table if not exists public.instagram_ad_campaign_events (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.instagram_ad_campaigns(id) on delete restrict,
  actor_user_id uuid references auth.users(id) on delete set null,
  event_type text not null,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

alter table public.instagram_ad_campaigns enable row level security;
alter table public.instagram_ad_campaign_events enable row level security;
revoke all on public.instagram_ad_campaigns from anon, authenticated;
revoke all on public.instagram_ad_campaign_events from anon, authenticated;
grant select, insert, update on public.instagram_ad_campaigns to service_role;
grant select, insert on public.instagram_ad_campaign_events to service_role;

create or replace function public.enqueue_paid_instagram_campaigns()
returns trigger language plpgsql security definer set search_path=public, pg_temp
as $$
declare v_item record;
begin
  if new.status <> 'paid' or old.status = 'paid' then return new; end if;
  for v_item in
    select i.id, i.listing_id, i.product_code, i.metadata,
           p.duration_days
    from public.monetization_order_items i
    join public.monetization_products p on p.code=i.product_code
    where i.order_id=new.id and i.product_code in ('instagram_listing_1d','instagram_listing_3d','instagram_listing_7d')
  loop
    if v_item.listing_id is null then raise exception 'INSTAGRAM_LISTING_REQUIRED'; end if;
    insert into public.instagram_ad_campaigns
      (order_item_id,order_id,user_id,listing_id,duration_days,idempotency_key,status)
    values
      (v_item.id,new.id,new.user_id,v_item.listing_id,v_item.duration_days,
       'instagram-order-item:'||v_item.id::text,'paid_pending_review')
    on conflict (order_item_id) do nothing;
  end loop;
  return new;
end;
$$;

revoke all on function public.enqueue_paid_instagram_campaigns() from public, anon, authenticated;
drop trigger if exists enqueue_paid_instagram_campaigns on public.monetization_orders;
create trigger enqueue_paid_instagram_campaigns
after update of status on public.monetization_orders
for each row when (new.status='paid' and old.status is distinct from new.status)
execute function public.enqueue_paid_instagram_campaigns();

-- Claim due jobs atomically. A short lease makes concurrent cron invocations safe
-- and allows recovery if a worker terminates unexpectedly.
create or replace function public.claim_due_instagram_campaign_actions(p_limit integer default 10)
returns table (
  id uuid, meta_ad_id text, action text, attempt_count integer
)
language plpgsql security definer set search_path=public, pg_temp
as $$
begin
  return query
  with candidates as (
    select c.id,
      case
        when c.status in ('approved_scheduled','scheduled') and c.starts_at <= now() then 'activate'
        when c.status='active' and c.ends_at <= now() then 'pause'
        when c.status='activating' and c.lease_until < now() and c.worker_action='activate' then 'activate'
        when c.status='pausing' and c.lease_until < now() and c.worker_action='pause' then 'pause'
      end as due_action
    from public.instagram_ad_campaigns c
    where (
      (c.status in ('approved_scheduled','scheduled') and c.starts_at <= now())
      or (c.status='active' and c.ends_at <= now())
      or (c.status in ('activating','pausing') and c.lease_until < now())
    )
    order by coalesce(c.starts_at,c.ends_at), c.created_at
    for update skip locked
    limit greatest(1,least(coalesce(p_limit,10),50))
  ), claimed as (
    update public.instagram_ad_campaigns c
    set status=case candidates.due_action when 'activate' then 'activating' else 'pausing' end,
        worker_action=candidates.due_action,
        lease_until=now()+interval '3 minutes',
        attempt_count=c.attempt_count+1,
        updated_at=now()
    from candidates
    where c.id=candidates.id
    returning c.id,c.meta_ad_id,c.worker_action,c.attempt_count
  )
  select claimed.id,claimed.meta_ad_id,claimed.worker_action,claimed.attempt_count from claimed;
end;
$$;

revoke all on function public.claim_due_instagram_campaign_actions(integer) from public, anon, authenticated;
grant execute on function public.claim_due_instagram_campaign_actions(integer) to service_role;

commit;
