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

select 'Neon isolated PostgreSQL migration test passed' as result;
