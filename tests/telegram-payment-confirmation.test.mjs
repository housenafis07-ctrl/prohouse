import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const migration = readFileSync('supabase/migrations/20261130180000_telegram_monetization_payment_confirmation.sql', 'utf8')
const orderRoute = readFileSync('app/api/monetization/orders/[id]/route.ts', 'utf8')
const checkout = readFileSync('app/account/monetization/checkout/page.tsx', 'utf8')
const payme = readFileSync('app/api/monetization/payments/payme/callback/route.ts', 'utf8')
const click = readFileSync('app/api/monetization/payments/click/webhook/route.ts', 'utf8')
const webhook = readFileSync('app/api/monetization/webhook/route.ts', 'utf8')

test('Paid Telegram promotion queues one confirmation with selected Tashkent schedule', () => {
  assert.match(migration, /after update of status on public\.monetization_orders/)
  assert.match(migration, /new\.status = 'paid' and old\.status is distinct from new\.status/)
  assert.match(migration, /telegram_channel_post/)
  assert.match(migration, /scheduled_at/)
  assert.match(migration, /Asia\/Tashkent/)
  assert.match(migration, /@Royal_house_uz/)
  assert.match(migration, /on conflict \(event_type\)/)
})

test('Payment callbacks flush queued Telegram payment notices after activation', () => {
  assert.match(payme, /deliverMonetizationPaymentNotice\(admin\)/)
  assert.match(click, /deliverMonetizationPaymentNotice\(admin\)/)
  assert.match(webhook, /deliverMonetizationPaymentNotice\(admin\)/)
})

test('Order status endpoint returns publication schedule and campaign status to its owner', () => {
  assert.match(orderRoute, /\.eq\('user_id', user\.id\)/)
  assert.match(orderRoute, /scheduledAt/)
  assert.match(orderRoute, /campaignStatus/)
  assert.match(orderRoute, /channelUrl/)
})

test('Checkout shows paid state and polls until Telegram campaign is delivered', () => {
  assert.match(checkout, /To‘lov muvaffaqiyatli amalga oshirildi/)
  assert.match(checkout, /Joylashtirish vaqti/)
  assert.match(checkout, /Joylashtirish holati/)
  assert.match(checkout, /window\.setInterval/)
  assert.match(checkout, /https:\/\/t\.me\/royal_house_uz/)
})
