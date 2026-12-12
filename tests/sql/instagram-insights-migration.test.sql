\ir ../../supabase/migrations/20261212130000_add_instagram_ad_insights.sql

do $$
begin
  if to_regclass('public.instagram_ad_insights') is null then
    raise exception 'instagram_ad_insights table was not created';
  end if;
  if has_table_privilege('anon','public.instagram_ad_insights','SELECT')
    or has_table_privilege('authenticated','public.instagram_ad_insights','SELECT') then
    raise exception 'Browser roles must not read raw Meta Insights snapshots';
  end if;
  if not has_table_privilege('service_role','public.instagram_ad_insights','INSERT')
    or not has_table_privilege('service_role','public.instagram_ad_insights','UPDATE') then
    raise exception 'service_role must write Meta Insights snapshots';
  end if;
  if not exists (
    select 1 from pg_indexes
    where schemaname='public' and tablename='instagram_ad_insights'
      and indexdef ilike '%campaign_id, date_start, date_stop%'
  ) then
    raise exception 'Daily insight idempotency index is missing';
  end if;
end $$;

select 'Instagram Insights migration test passed' as result;
