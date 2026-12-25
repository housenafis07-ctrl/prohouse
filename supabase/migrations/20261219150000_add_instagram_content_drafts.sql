begin;

create table if not exists public.instagram_content_drafts (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references public.listings(id) on delete restrict,
  created_by uuid not null references auth.users(id) on delete restrict,
  status text not null default 'pending_review'
    check (status in ('draft','pending_review','approved','changes_requested','rejected')),
  format text not null check (format in ('reel_storyboard','feed_portrait','story')),
  media_kind text not null default 'photo_slideshow' check (media_kind in ('photo_slideshow','single_image','video')),
  selected_media jsonb not null default '[]'::jsonb,
  creative jsonb not null default '{}'::jsonb,
  admin_note text,
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists instagram_content_drafts_listing_created_idx
  on public.instagram_content_drafts(listing_id, created_at desc);
create index if not exists instagram_content_drafts_status_created_idx
  on public.instagram_content_drafts(status, created_at desc);

alter table public.instagram_content_drafts enable row level security;
revoke all on public.instagram_content_drafts from anon, authenticated;
grant select, insert, update on public.instagram_content_drafts to service_role;

commit;
