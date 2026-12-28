begin;
create table if not exists public.instagram_music_tracks (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(title) between 1 and 120),
  mood text not null check (mood in ('calm','modern','premium','dynamic')),
  storage_path text not null unique,
  mime_type text not null,
  duration_seconds integer,
  license_name text not null,
  license_reference text,
  commercial_use_confirmed boolean not null default false,
  active boolean not null default false,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (commercial_use_confirmed = true)
);
alter table public.instagram_music_tracks enable row level security;
revoke all on public.instagram_music_tracks from anon, authenticated;
grant select, insert, update, delete on public.instagram_music_tracks to service_role;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('instagram-music-library','instagram-music-library',false,20971520,
  array['audio/mpeg','audio/mp4','audio/aac','audio/wav','audio/x-wav','audio/ogg'])
on conflict (id) do update set public=false,file_size_limit=20971520,
  allowed_mime_types=excluded.allowed_mime_types;
commit;