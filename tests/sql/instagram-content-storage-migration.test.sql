\set ON_ERROR_STOP on
create schema if not exists storage;
create table if not exists storage.buckets (
  id text primary key,
  name text not null,
  public boolean not null default false,
  file_size_limit bigint,
  allowed_mime_types text[]
);
\ir ../../supabase/migrations/20261225120000_add_customer_instagram_reels_storage.sql
do $$
declare b storage.buckets%rowtype;
begin
  select * into b from storage.buckets where id='instagram-content';
  if not found then raise exception 'INSTAGRAM_CONTENT_BUCKET_MISSING'; end if;
  if b.public then raise exception 'INSTAGRAM_CONTENT_BUCKET_MUST_BE_PRIVATE'; end if;
  if b.file_size_limit <> 52428800 then raise exception 'INSTAGRAM_CONTENT_BUCKET_SIZE_LIMIT_INVALID'; end if;
  if b.allowed_mime_types <> array['video/mp4'] then raise exception 'INSTAGRAM_CONTENT_BUCKET_MIME_INVALID'; end if;
end
$$;
