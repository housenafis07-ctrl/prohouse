begin;

-- A sold listing must never enter a future paid-campaign activation window.
-- Active or in-flight activation jobs are converted to an immediate pause job;
-- pending/scheduled/preparing campaigns are cancelled before the scheduler can claim them.
create or replace function public.handle_sold_listing_instagram_campaigns()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_campaign record;
begin
  if new.status <> 'sold' or old.status = 'sold' then
    return new;
  end if;

  for v_campaign in
    select id, status
    from public.instagram_ad_campaigns
    where listing_id = new.id
      and status in (
        'paid_pending_review',
        'approved_scheduled',
        'preparing',
        'scheduled',
        'activating',
        'active'
      )
    for update
  loop
    if v_campaign.status in ('active', 'activating') then
      update public.instagram_ad_campaigns
      set status = 'pausing',
          worker_action = 'pause',
          lease_until = null,
          last_error = null,
          updated_at = now()
      where id = v_campaign.id;

      insert into public.instagram_ad_campaign_events(campaign_id, event_type, details)
      values (
        v_campaign.id,
        'listing_marked_sold_pause_queued',
        jsonb_build_object('listing_id', new.id, 'previous_status', v_campaign.status)
      );
    else
      update public.instagram_ad_campaigns
      set status = 'cancelled',
          worker_action = null,
          lease_until = null,
          last_error = 'LISTING_MARKED_SOLD',
          updated_at = now()
      where id = v_campaign.id;

      insert into public.instagram_ad_campaign_events(campaign_id, event_type, details)
      values (
        v_campaign.id,
        'listing_marked_sold_campaign_cancelled',
        jsonb_build_object('listing_id', new.id, 'previous_status', v_campaign.status)
      );
    end if;
  end loop;

  return new;
end;
$$;

revoke all on function public.handle_sold_listing_instagram_campaigns() from public, anon, authenticated;

drop trigger if exists listings_sold_instagram_campaigns on public.listings;
create trigger listings_sold_instagram_campaigns
after update of status on public.listings
for each row
when (new.status = 'sold' and old.status is distinct from new.status)
execute function public.handle_sold_listing_instagram_campaigns();

-- Make the existing worker claim an immediate pause job created by the trigger.
create or replace function public.claim_due_instagram_campaign_actions(p_limit integer default 10)
returns table (
  id uuid, meta_ad_id text, action text, attempt_count integer
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  return query
  with candidates as (
    select c.id,
      case
        when c.status in ('approved_scheduled','scheduled') and c.starts_at <= now() then 'activate'
        when c.status='active' and c.ends_at <= now() then 'pause'
        when c.status='pausing' and c.worker_action='pause' and c.lease_until is null then 'pause'
        when c.status='activating' and c.lease_until < now() and c.worker_action='activate' then 'activate'
        when c.status='pausing' and c.lease_until < now() and c.worker_action='pause' then 'pause'
      end as due_action
    from public.instagram_ad_campaigns c
    where (
      (c.status in ('approved_scheduled','scheduled') and c.starts_at <= now())
      or (c.status='active' and c.ends_at <= now())
      or (c.status='pausing' and c.worker_action='pause' and (c.lease_until is null or c.lease_until < now()))
      or (c.status='activating' and c.lease_until < now() and c.worker_action='activate')
    )
    order by coalesce(c.starts_at,c.ends_at,c.updated_at), c.created_at
    limit greatest(1,least(coalesce(p_limit,10),50))
    for update skip locked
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
