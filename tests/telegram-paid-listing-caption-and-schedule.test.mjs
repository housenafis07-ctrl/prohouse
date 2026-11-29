import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const cron = readFileSync('app/api/cron/telegram-campaigns/route.ts', 'utf8')
const checkout = readFileSync('app/account/monetization/checkout/page.tsx', 'utf8')
const orders = readFileSync('app/api/monetization/orders/route.ts', 'utf8')

test('paid channel promotions read live listing details, not only stale campaign text', () => {
  assert.match(cron, /preparePaidListingCampaign/)
  assert.match(cron, /formatPaidListingMessage/)
  for (const field of ['description','price','currency','area_m2','rooms','floor','city','district','neighborhood','address']) {
    assert.ok(cron.includes(field), field)
  }
  assert.match(cron, /🏘 Mulk turi/)
  assert.match(cron, /🛏 Xonalar/)
  assert.match(cron, /📐 Maydon/)
  assert.match(cron, /📍 Manzil/)
  assert.match(cron, /🌐 RoyalHouse.uz/)
})

test('literal backslash-n escapes are normalized to real newlines', () => {
  assert.match(cron, /function cleanTelegramText/)
  assert.ok(cron.includes(".replace(/\\\\r\\\\n|\\\\n|\\\\r/g, '\\n')"))
})

test('paid campaign is deferred when order item metadata has a future publication time', () => {
  assert.match(cron, /item\.metadata\?\.scheduled_at/)
  assert.match(cron, /scheduledMs > Date\.now\(\)/)
  assert.match(cron, /status: 'queued', scheduled_at:/)
  assert.match(cron, /if \(context\.deferred\)/)
  assert.match(checkout, /\+05:00/)
  assert.match(orders, /scheduled_timezone: 'Asia\/Tashkent'/)
})

test('existing album links and single media group are preserved', () => {
  assert.match(cron, /sendMediaGroup/)
  assert.match(cron, /Xaritada ko‘rish/)
  assert.match(cron, /Batafsil ma’lumot/)
  assert.match(cron, /#listing-location/)
  assert.match(cron, /captionWithLinks/)
})
