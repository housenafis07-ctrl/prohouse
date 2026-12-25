\set ON_ERROR_STOP on

-- Disposable Neon test branch only. This is a minimal Supabase-compatible
-- PostgreSQL fixture for the Instagram schema tests; it is not an app runtime.
create extension if not exists pgcrypto;
create schema if not exists auth;
create table if not exists auth.users (
  id uuid primary key
);
create table if not exists public.listings (
  id uuid primary key
);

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

insert into auth.users (id)
values ('11111111-1111-4111-8111-111111111111')
on conflict (id) do nothing;

insert into public.listings (id)
values ('22222222-2222-4222-8222-222222222222')
on conflict (id) do nothing;

select 'Neon disposable PostgreSQL fixture ready' as result;
