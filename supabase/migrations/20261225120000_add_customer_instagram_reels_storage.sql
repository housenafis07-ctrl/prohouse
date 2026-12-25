begin;

-- Private bucket for customer-generated Reels awaiting RoyalHouse moderation.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('instagram-content', 'instagram-content', false, 52428800, array['video/mp4'])
on conflict (id) do update
set public = false,
    file_size_limit = 52428800,
    allowed_mime_types = array['video/mp4'];

-- No anon/authenticated storage policies are created. Uploads and reads are
-- performed by server routes using the service role after ownership checks.
commit;
