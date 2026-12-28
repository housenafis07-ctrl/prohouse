import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const migration = readFileSync('supabase/migrations/20261129180000_telegram_channel_listing_promotions.sql', 'utf8')
const orderRoute = readFileSync('app/api/monetization/orders/route.ts', 'utf8')
const cronRoute = readFileSync('app/api/cron/telegram-campaigns/route.ts', 'utf8')
const pricingPage = readFileSync('app/admin/monetization-pricing/page.tsx', 'utf8')
const checkoutPage = readFileSync('app/account/monetization/checkout/page.tsx', 'utf8')

test('Telegram channel promotion is seeded disabled and price remains admin-controlled', () => {
  assert.match(migration, /telegram_channel_post/)
  assert.match(migration, /59000/)
  assert.match(migration, /'advertising'/)
  assert.match(migration, /active, metadata\)[\s\S]*false/)
})

test('Telegram promotion order requires an owned active listing', () => {
  assert.match(orderRoute, /'advertising'/)
  assert.match(orderRoute, /product\.product_type === 'advertising' \|\| productCode === 'instagram_reels_single' \? listing\.status !== 'active'/)
  assert.match(migration, /TELEGRAM_PROMOTION_LISTING_REQUIRED/)
  assert.match(migration, /TELEGRAM_PROMOTION_LISTING_NOT_OWNED/)
})

test('Paid order enqueues a single channel campaign per order item', () => {
  assert.match(migration, /unique index if not exists telegram_broadcast_campaigns_order_item_uidx/)
  assert.match(migration, /after update of status on public\.monetization_orders/)
  assert.match(migration, /on conflict \(monetization_order_item_id\)/)
})

test('Telegram campaign cron supports listing photo albums from public Supabase storage', () => {
  assert.match(cronRoute, /sendMediaGroup/)
  assert.match(cronRoute, /storage\/v1\/object\/public\//)
  assert.match(cronRoute, /campaign\.destination === 'channel'/)
})

test('Admin pricing and checkout expose the Telegram advertising product', () => {
  assert.match(pricingPage, /advertising: \['Telegram reklama'/)
  assert.match(checkoutPage, /'advertising'/)
})
