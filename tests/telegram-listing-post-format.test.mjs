import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const cron = readFileSync('app/api/cron/telegram-campaigns/route.ts', 'utf8')
const detail = readFileSync('app/listings/[id]/ListingDetailClient.tsx', 'utf8')
const migration = readFileSync('supabase/migrations/20261130150000_format_telegram_listing_posts.sql', 'utf8')

test('Telegram listing photo album is a single post with clickable listing and map links', () => {
  assert.ok(cron.includes('sendMediaGroup'))
  assert.ok(cron.includes('Xaritada ko‘rish'))
  assert.ok(cron.includes('Batafsil ma’lumot'))
  assert.ok(cron.includes('listing-location'))
  assert.ok(!cron.includes('Batafsil ma’lumot va e’lon egasi bilan bog‘lanish'))
  assert.ok(detail.includes('id="listing-location"'))
})

test('private listing images and legacy public URLs are converted to signed URLs before Telegram delivery', () => {
  assert.ok(cron.includes('resolveListingImageById'))
  assert.ok(cron.includes('resolveLegacyPrivateListingImageUrl'))
  assert.ok(cron.includes("url.pathname.startsWith(LEGACY_LISTING_IMAGE_PREFIX)"))
  assert.ok(cron.includes(".createSignedUrl(image.storage_path, 300)"))
  assert.ok(cron.includes("url.pathname.startsWith('/storage/v1/object/public/telegram-media/')"))
  assert.ok(cron.includes('Media manzili RoyalHouse Supabase Storage manzilidan emas.'))
})

test('paid listing copy uses actual line breaks and city-before-district address order', () => {
  assert.ok(migration.includes('concat_ws(chr(10)'))
  assert.ok(migration.includes("nullif(v_listing.city, ''),\n      nullif(v_listing.district, '')"))
  assert.ok(migration.includes('🏘 Mulk turi'))
  assert.ok(migration.includes('🛏 Xonalar'))
  assert.ok(migration.includes('📐 Maydon'))
  assert.ok(migration.includes('📍 Manzil'))
  assert.ok(!migration.includes("E'\\\\n"))
})

test('scheduled time selected during checkout is carried into the campaign', () => {
  assert.ok(migration.includes('select id, listing_id, unit_price_uzs, metadata'))
  assert.ok(migration.includes("v_item.metadata->>'scheduled_at'"))
  assert.ok(migration.includes("v_item.metadata->>'scheduled_timezone'"))
  assert.ok(migration.includes("coalesce(nullif(v_item.metadata->>'scheduled_at', '')::timestamptz, now())"))
  assert.ok(cron.includes('claim_due_telegram_broadcast_campaigns'))
  assert.ok(cron.includes(".join('\\n\\n')"))
})
