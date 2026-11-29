import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const checkout = readFileSync('app/account/monetization/checkout/page.tsx', 'utf8')
const orderRoute = readFileSync('app/api/monetization/orders/route.ts', 'utf8')
const scheduleMigration = readFileSync('supabase/migrations/20261130120000_apply_telegram_campaign_checkout_schedule.sql', 'utf8')
const catalog = readFileSync('supabase/migrations/20261130100000_seed_telegram_channel_addons.sql', 'utf8')
const monetizationPage = readFileSync('app/account/monetization/page.tsx', 'utf8')

test('Telegram channel checkout accepts an optional Tashkent publication time', () => {
  assert.match(checkout, /telegram-schedule/)
  assert.match(checkout, /Sana-vaqt Toshkent vaqti bo‘yicha/)
  assert.match(checkout, /scheduledAt/)
  assert.match(checkout, /timeZone: 'Asia\/Tashkent'/)
  assert.match(checkout, /kamida 5 daqiqa keyinga/)
  assert.match(checkout, /tashkentDateTimeLocal\(5 \* 60 \* 1000\)/)
  assert.match(orderRoute, /INVALID_TELEGRAM_SCHEDULE/)
  assert.ok(orderRoute.includes("scheduled_timezone: 'Asia/Tashkent'"))
  assert.match(scheduleMigration, /apply_telegram_campaign_schedule_from_order_item/)
  assert.match(scheduleMigration, /scheduled_at = v_scheduled_at/)
})

test('Telegram add-on catalog is discoverable but remains unavailable until fulfillment is deployed', () => {
  for (const code of ['telegram_channel_pin_24h','telegram_channel_repost_7d','telegram_channel_3pack','telegram_top_bundle']) {
    assert.match(catalog, new RegExp(code))
    assert.match(monetizationPage, new RegExp(code))
  }
  assert.match(monetizationPage, /Tez orada ishga tushadi/)
  assert.ok(monetizationPage.includes('p.active?'))
})
