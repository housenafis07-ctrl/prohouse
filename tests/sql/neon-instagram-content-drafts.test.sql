\set ON_ERROR_STOP on

-- Disposable Neon branch only. This fixture is intentionally minimal and must
-- never be run against RoyalHouse Production.
create schema if not exists auth;

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then
    create role anon nologin;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then
    create role authenticated nologin;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then
    create role service_role nologin;
  end if;
end
$$;

create table if not exists auth.users (
  id uuid primary key
);

create table if not exists public.listings (
  id uuid primary key
);

insert into auth.users (id)
values ('11111111-1111-4111-8111-111111111111')
on conflict (id) do nothing;

insert into public.listings (id)
values ('22222222-2222-4222-8222-222222222222')
on conflict (id) do nothing;

-- Runs the canonical migration and its assertions/inserts against this fixture.
\ir ../../tests/sql/instagram-content-drafts-migration.test.sql

-- Confirm the expected test row exists after the canonical test completed.
do $$
begin
  if not exists (
    select 1
    from public.instagram_content_drafts
    where listing_id = '22222222-2222-4222-8222-222222222222'
      and created_by = '11111111-1111-4111-8111-111111111111'
      and status = 'pending_review'
  ) then
    raise exception 'Neon fixture verification failed: expected draft row not found';
  end if;
end
$$;


-- Verify the canonical migration's structural and privilege guarantees.
do $
declare
  fk_count integer;
begin
  select count(*) into fk_count
  from pg_constraint
  where conrelid = 'public.instagram_content_drafts'::regclass
    and contype = 'f';
  if fk_count <> 3 then
    raise exception 'Expected 3 foreign keys (listing, creator, reviewer), found %', fk_count;
  end if;

  if to_regclass('public.instagram_content_drafts_listing_created_idx') is null
    or to_regclass('public.instagram_content_drafts_status_created_idx') is null then
    raise exception 'Expected Instagram draft indexes were not created';
  end if;

  if has_table_privilege('anon','public.instagram_content_drafts','UPDATE')
    or has_table_privilege('anon','public.instagram_content_drafts','DELETE')
    or has_table_privilege('authenticated','public.instagram_content_drafts','UPDATE')
    or has_table_privilege('authenticated','public.instagram_content_drafts','DELETE') then
    raise exception 'Browser roles must not update or delete raw Instagram drafts';
  end if;
end
$;

-- Re-running the additive migration must remain safe and idempotent.
\ir ../../supabase/migrations/20261219150000_add_instagram_content_drafts.sql

select 'Neon isolated PostgreSQL migration test passed' as result;
