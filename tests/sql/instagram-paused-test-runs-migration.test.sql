\set ON_ERROR_STOP on
\ir ../../supabase/migrations/20261219135416_add_instagram_paused_test_runs.sql

do $$
declare
  v_index boolean;
begin
  if to_regclass('public.instagram_ad_test_runs') is null then
    raise exception 'instagram_ad_test_runs table was not created';
  end if;
  if not (select relrowsecurity from pg_class where oid='public.instagram_ad_test_runs'::regclass) then
    raise exception 'RLS must be enabled for instagram_ad_test_runs';
  end if;
  if has_table_privilege('anon','public.instagram_ad_test_runs','SELECT')
    or has_table_privilege('authenticated','public.instagram_ad_test_runs','SELECT') then
    raise exception 'Browser roles must not read PAUSED test run records';
  end if;
  if not has_table_privilege('service_role','public.instagram_ad_test_runs','INSERT')
    or not has_table_privilege('service_role','public.instagram_ad_test_runs','UPDATE') then
    raise exception 'service_role must manage PAUSED test runs';
  end if;
  select exists (
    select 1 from pg_indexes
    where schemaname='public' and tablename='instagram_ad_test_runs'
      and indexname='instagram_ad_test_runs_one_preparing_per_listing'
  ) into v_index;
  if not v_index then raise exception 'One-preparing-test-per-listing index is missing'; end if;
end $$;

insert into public.instagram_ad_test_runs
  (listing_id,user_id,admin_user_id,duration_days,status,starts_at,ends_at,idempotency_key)
values
  ('22222222-2222-4222-8222-222222222222','11111111-1111-4111-8111-111111111111','11111111-1111-4111-8111-111111111111',1,'preparing',now()+interval '5 minutes',now()+interval '1 day','paused-test-first');

do $$
begin
  begin
    insert into public.instagram_ad_test_runs
      (listing_id,user_id,admin_user_id,duration_days,status,starts_at,ends_at,idempotency_key)
    values
      ('22222222-2222-4222-8222-222222222222','11111111-1111-4111-8111-111111111111','11111111-1111-4111-8111-111111111111',1,'preparing',now()+interval '5 minutes',now()+interval '1 day','paused-test-duplicate');
    raise exception 'Duplicate preparing test run unexpectedly succeeded';
  exception when unique_violation then
    null;
  end;
end $$;

select 'Instagram PAUSED test-runs migration test passed' as result;
