import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const route = readFileSync('app/api/admin/instagram-content-studio/publish/route.ts', 'utf8')
const admin = readFileSync('app/admin/instagram-studio/page.tsx', 'utf8')
const diagnostics = readFileSync('app/api/admin/instagram-ads/diagnostics/route.ts', 'utf8')

test('Instagram Reels publishing is super-admin-only and gated off by default', () => {
  assert.match(route, /requireSuperAdmin\(\)/)
  assert.match(route, /META_INSTAGRAM_PUBLISH_ENABLED !== 'true'/)
  assert.match(route, /getPreviewDatabaseSafetyError\(\)/)
})

test('publishing is restricted to the configured RoyalHouse Instagram identity and publish permission', () => {
  assert.match(route, /username\?\.toLowerCase\(\) !== 'royal\.houseuz'/)
  assert.match(route, /instagram_content_publish/)
  assert.match(route, /META_INSTAGRAM_USER_ID/)
})

test('only approved Reels drafts with the exact private-storage object can be published', () => {
  assert.match(route, /draft\.status !== 'approved'/)
  assert.match(route, /draft\.format !== 'reel_storyboard'/)
  assert.match(route, /expectedStoragePath/)
  assert.match(route, /createSignedUrl\(storagePath, 24 \* 60 \* 60\)/)
})

test('publishing uses Instagram media container processing then media_publish and is idempotent after success', () => {
  assert.match(route, /media_type: 'REELS'/)
  assert.match(route, /status_code/)
  assert.match(route, /state\.status_code/)
  assert.match(route, /processingDeadline = Date.now\(\) \+ 32_000/)
  assert.match(route, /META_REELS_PROCESSING_TIMEOUT:/)
  assert.match(route, /media_publish/)
  assert.match(route, /existing\.status === 'published'/)
})

test('admin can publish an approved Reels draft and diagnostics expose the required permission', () => {
  assert.match(admin, /instagram-content-studio\/publish/)
  assert.match(admin, /@royal\.houseuz profiliga nashr qilish/)
  assert.match(diagnostics, /instagram_content_publish/)
})


test('Instagram music library has one canonical table and the first migration provides updated_at', () => {
  const firstMigration = readFileSync('supabase/migrations/20261227110000_instagram_licensed_music_library.sql', 'utf8')
  const pricingMigration = readFileSync('supabase/migrations/20261227140000_instagram_reels_pricing_and_music.sql', 'utf8')
  assert.match(firstMigration, /updated_at timestamptz not null default now\(\)/)
  assert.doesNotMatch(pricingMigration, /create table if not exists public\\.instagram_music_library/)
})
