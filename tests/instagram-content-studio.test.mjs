import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const route = readFileSync('app/api/admin/instagram-content-studio/route.ts', 'utf8')
const page = readFileSync('app/admin/instagram-studio/page.tsx', 'utf8')
const migration = readFileSync('supabase/migrations/20261219150000_add_instagram_content_drafts.sql', 'utf8')

test('Instagram content studio endpoints are restricted to super admins', () => {
  assert.equal((route.match(/requireSuperAdmin\(\)/g)||[]).length, 3)
})

test('studio returns only signed or trusted Supabase listing media', () => {
  assert.match(route, /createSignedUrl\(item\.storage_path, 900\)/)
  assert.match(route, /url\.origin === origin/)
  assert.match(route, /Cache-Control.*no-store/)
})

test('content draft validates format, text and selected media before moderation queue insert', () => {
  assert.match(route, /INVALID_INSTAGRAM_DRAFT_INPUT/)
  assert.match(route, /INVALID_INSTAGRAM_CREATIVE_FIELDS/)
  assert.match(route, /status: 'pending_review'/)
  assert.match(route, /instagram_content_drafts/)
})

test('studio exposes Reels storyboard, Story and Feed previews without claiming MP4 publishing', () => {
  assert.match(page, /Reels storyboard/)
  assert.match(page, /Feed/)
  assert.match(page, /Stories/)
  assert.match(page, /Reels uchun MP4 yaratish/)
  assert.match(page, /Instagram preview/)
})

test('draft table is additive and not accessible to anon or authenticated clients', () => {
  assert.match(migration, /create table if not exists public\.instagram_content_drafts/)
  assert.match(migration, /enable row level security/)
  assert.match(migration, /revoke all .* from anon, authenticated/)
  assert.match(migration, /grant select, insert, update .* to service_role/)
})

test('admin moderation requires a pending draft and records reviewer decision', () => {
  assert.match(route, /export async function PATCH/)
  assert.match(route, /request_changes/)
  assert.match(route, /reviewed_by: admin\.user\.id/)
  assert.match(route, /eq\('status', 'pending_review'\)/)
  assert.match(page, /Admin sifatida kontentni tasdiqlash/)
})
test('draft cannot reference media outside the selected RoyalHouse listing', () => {
  assert.match(route, /INSTAGRAM_MEDIA_NOT_IN_LISTING/)
  assert.match(route, /validIds\.has\(id\)/)
})

test('studio exposes a persistent moderation queue with approve, changes and reject actions', () => {
  assert.match(route, /INSTAGRAM_DRAFT_QUEUE_LOOKUP_FAILED/)
  assert.match(route, /select\('id,listing_id,status,format,media_kind,creative,admin_note,created_at,reviewed_at'\)/)
  assert.match(page, /Kontent moderatsiyasi/)
  assert.match(page, /reviewQueueDraft\(draft\.id,'approve'\)/)
  assert.match(page, /reviewQueueDraft\(draft\.id,'request_changes'\)/)
  assert.match(page, /reviewQueueDraft\(draft\.id,'reject'\)/)
})

test('Reels prefers a ready listing video and returns a short-lived or provider MP4 source', () => {
  assert.match(route, /from\('listing_media'\)/)
  assert.match(route, /eq\('status', 'ready'\)/)
  assert.match(route, /createSignedUrl\(sourceVideo\.processed_storage_path, 900\)/)
  assert.match(route, /downloads\/default\.mp4/)
  assert.match(page, /setUseExistingVideo\(Boolean\(next\.video\)\)/)
  assert.match(page, /mediaKind:format==='reel_storyboard'\?\(useExistingVideo\?'video':'photo_slideshow'\)/)
})

test('video source selected for a draft must be a ready video belonging to the same listing', () => {
  assert.match(route, /selectedVideoId/)
  assert.match(route, /readyVideos\?\.some\(item => item\.id === selectedVideoId\)/)
  assert.match(route, /mediaKind === 'video' \? !videoIsValid/)
})

test('Reels MP4 renderer creates H.264 MP4 locally and never publishes to Instagram', () => {
  const renderer = readFileSync('lib/meta/instagram-reel-renderer.ts', 'utf8')
  assert.match(renderer, /VideoEncoder/)
  assert.match(renderer, /codec: 'avc'/)
  assert.match(renderer, /avc1\.42002A/)
  assert.match(renderer, /isConfigSupported/)
  assert.match(renderer, /H264_ENCODING_NOT_SUPPORTED_TRY_ANOTHER_BROWSER/)
  assert.match(renderer, /video\/mp4/)
  assert.match(page, /MP4 videoni yuklab olish/)
  assert.match(page, /Instagram’ga avtomatik joylanmaydi/)
})

test('missing draft migration returns an actionable schema-not-ready response instead of a generic save error', () => {
  assert.match(route, /draftSchemaUnavailable\(insertError\)/)
  assert.match(route, /draftSchemaUnavailable\(draftsError\)/)
  assert.match(route, /draftSchemaUnavailable\(updateError\)/)
  assert.match(route, /INSTAGRAM_DRAFT_SCHEMA_NOT_READY/)
  assert.match(route, /status: 503/)
  assert.match(route, /Production bazasiga avtomatik migratsiya bajarilmaydi/)
})
