import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const cron = readFileSync('app/api/cron/telegram-campaigns/route.ts', 'utf8')
const detail = readFileSync('app/listings/[id]/ListingDetailClient.tsx', 'utf8')
const migration = readFileSync('supabase/migrations/20261130150000_format_telegram_listing_posts.sql', 'utf8')

test('Telegram listing photo album is a single post with clickable listing and map links', () => {
  assert.match(cron, /sendMediaGroup/)
  assert.match(cron, /Xaritada ko‘rish/)
  assert.match(cron, /Batafsil ma’lumot/)
  assert.match(cron, /listing-location/)
  assert.doesNotMatch(cron, /await telegram\('sendMessage',[\s\S]*?Batafsil ma’lumot va e’lon egasi bilan bog‘lanish/)
  assert.match(detail, /id="listing-location"/)
})

test('paid listing copy uses actual line breaks and city-before-district address order', () => {
  assert.match(migration, /concat_ws\(chr\(10\)/)
  assert.match(migration, /nullif\(v_listing\.city, ''\),\s*nullif\(v_listing\.district, ''\)/)
  assert.match(migration, /🏘 Mulk turi/)
  assert.match(migration, /🛏 Xonalar/)
  assert.match(migration, /📐 Maydon/)
  assert.match(migration, /📍 Manzil/)
  assert.doesNotMatch(migration, /E'\\\\n/)
})

test('scheduled time selected during checkout is carried into the campaign', () => {
  assert.match(migration, /select id, listing_id, unit_price_uzs, metadata/)
  assert.match(migration, /v_item\.metadata->>'scheduled_at'/)
  assert.match(migration, /v_item\.metadata->>'scheduled_timezone'/)
  assert.match(migration, /coalesce\(nullif\(v_item\.metadata->>'scheduled_at', ''\)::timestamptz, now\(\)\)/)
  assert.match(cron, /claim_due_telegram_broadcast_campaigns/)
  assert.match(cron, /join\('\\n\\n'\)/)
})
