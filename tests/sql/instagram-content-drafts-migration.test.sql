\set ON_ERROR_STOP on
\ir ../../supabase/migrations/20261219150000_add_instagram_content_drafts.sql

do $$
begin
  if to_regclass('public.instagram_content_drafts') is null then
    raise exception 'instagram_content_drafts table was not created';
  end if;
  if not (select relrowsecurity from pg_class where oid='public.instagram_content_drafts'::regclass) then
    raise exception 'RLS must be enabled for instagram_content_drafts';
  end if;
  if has_table_privilege('anon','public.instagram_content_drafts','SELECT')
    or has_table_privilege('authenticated','public.instagram_content_drafts','SELECT')
    or has_table_privilege('anon','public.instagram_content_drafts','INSERT')
    or has_table_privilege('authenticated','public.instagram_content_drafts','INSERT') then
    raise exception 'Browser roles must not access raw Instagram content drafts';
  end if;
  if not has_table_privilege('service_role','public.instagram_content_drafts','SELECT')
    or not has_table_privilege('service_role','public.instagram_content_drafts','INSERT')
    or not has_table_privilege('service_role','public.instagram_content_drafts','UPDATE') then
    raise exception 'service_role must manage Instagram content drafts';
  end if;
end $$;

insert into public.instagram_content_drafts
  (listing_id,created_by,status,format,media_kind,selected_media,creative)
values
  ('22222222-2222-4222-8222-222222222222','11111111-1111-4111-8111-111111111111','pending_review','feed_portrait','single_image','["0"]','{"headline":"Test creative"}');

do $$
begin
  begin
    insert into public.instagram_content_drafts
      (listing_id,created_by,status,format,media_kind,selected_media,creative)
    values
      ('22222222-2222-4222-8222-222222222222','11111111-1111-4111-8111-111111111111','pending_review','invalid_format','single_image','["0"]','{}');
    raise exception 'Invalid creative format unexpectedly succeeded';
  exception when check_violation then
    null;
  end;
end $$;

select 'Instagram content-drafts migration test passed' as result;
