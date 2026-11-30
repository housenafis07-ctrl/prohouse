import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const cron = readFileSync('app/api/cron/telegram-campaigns/route.ts', 'utf8')
const detail = readFileSync('app/listings/[id]/ListingDetailClient.tsx', 'utf8')
const migration = readFileSync('supabase/migrations/20261130160000_fix_telegram_listing_copy_and_add_channel_monetization.sql', 'utf8')
const account = readFileSync('app/account/monetization/page.tsx', 'utf8')
const admin = readFileSync('app/admin/monetization-pricing/page.tsx', 'utf8')
const adminApi = readFileSync('app/api/admin/monetization-pricing/route.ts', 'utf8')

test('Telegram listing photo album is a single post with clickable listing and map links', () => {
  assert.match(cron, /sendMediaGroup/)
  assert.match(cron, /Xaritada ko‘rish/)
  assert.match(cron, /Batafsil ma’lumot/)
  assert.match(cron, /listing-location/)
  assert.match(cron, /captionWithLinks/)
  assert.match(cron, /await telegram\\('sendMediaGroup'/)
  assert.match(cron, /Batafsil ma’lumot/)
  assert.match(detail, /id="listing-location"/)
  assert.match(cron, /Ipotekaga hisoblash/)
  assert.match(cron, /Bron qilish/)
  assert.match(cron, /market=\$\{mortgageMarket\}&listingId=/)
  assert.match(cron, /#booking-calendar/)
  assert.match(detail, /id="booking-calendar"/)
})

test('paid listing copy uses actual line breaks and city-before-district address order', () => {
  assert.match(migration, /concat_ws\(chr\(10\)/)
  assert.match(migration, /nullif\(v_listing\.city, ''\),\s*nullif\(v_listing\.district, ''\)/)
  assert.match(migration, /🏘 Mulk turi/)
  assert.match(migration, /🛏 Xonalar/)
  assert.match(migration, /📐 Maydon/)
  assert.match(migration, /📍 Manzil/)
  assert.match(migration, /🏦 Ipotekaga mumkin/)
  assert.doesNotMatch(migration, /Ipotekaga mos/)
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

test('Telegram listing copy is localized and rental/dacha rules are respected', () => {
  assert.match(migration, /house: 'Hovli uy'/)
  assert.match(migration, /Ipotekaga mumkin/)
  assert.doesNotMatch(migration, /Ipotekaga mos/)
  assert.match(migration, /not v_is_rent/)
  assert.match(migration, /Dacha ijaraga beriladi/)
  assert.match(migration, /left\(v_description/)
  assert.match(cron, /listing\.taxonomy_code/)
  assert.match(migration, /Hovli uy/)
  assert.match(migration, /Dacha ijaraga beriladi/)
  assert.match(migration, /not v_is_rent/)
  assert.doesNotMatch(migration, /Ipotekaga mos/)
})

test('Telegram add-on monetization products are visible in admin and seller cabinet', () => {
  for (const code of ['telegram_channel_pin_24h','telegram_channel_repost_7d','telegram_channel_3pack','telegram_top_bundle']) {
    assert.ok(migration.includes(code), code + ' must be seeded')
    assert.ok(account.includes(code), code + ' must be visible in the seller cabinet')
  }
  assert.match(migration, /30000/)
  assert.match(migration, /39000/)
  assert.match(migration, /149000/)
  assert.match(migration, /99000/)
  assert.match(admin, /product\.metadata\?\.availability === 'planned'/)
  assert.match(adminApi, /availability === 'planned'/)
})
