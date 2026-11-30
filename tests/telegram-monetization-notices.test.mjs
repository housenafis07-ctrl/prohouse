import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const click = readFileSync('app/api/monetization/payments/click/webhook/route.ts', 'utf8')
const payme = readFileSync('app/api/monetization/payments/payme/callback/route.ts', 'utf8')
const cron = readFileSync('app/api/cron/telegram-campaigns/route.ts', 'utf8')
const notices = readFileSync('utils/telegram/monetization-notices.ts', 'utf8')
const checkout = readFileSync('app/account/monetization/checkout/page.tsx', 'utf8')
const orderApi = readFileSync('app/api/monetization/orders/[id]/route.ts', 'utf8')
const migration = readFileSync('supabase/migrations/20261130190000_add_telegram_monetization_notice_deduplication.sql', 'utf8')

test('Click and Payme notify only after the monetization order is paid and activated', () => {
  assert.match(click, /complete_click_monetization_payment/)
  assert.match(click, /await notifyTelegramMonetizationPayment\(admin, attempt\.order_id\)/)
  assert.match(payme, /activate_monetization_order/)
  assert.equal((payme.match(/await notifyTelegramMonetizationPayment\(admin, attempt\.order_id\)/g) || []).length, 2)
})

test('payment notification is idempotent and uses the customer linked Telegram account', () => {
  assert.match(notices, /telegram_user_links/)
  assert.match(notices, /telegram_notification_queue/)
  assert.match(notices, /onConflict: 'dedupe_key', ignoreDuplicates: true/)
  assert.match(notices, /monetization-payment:/)
  assert.match(migration, /add column if not exists dedupe_key text/)
  assert.match(migration, /unique index if not exists telegram_notification_queue_dedupe_key_uidx/)
})

test('campaign completion notifies customer of successful publication or failure', () => {
  assert.match(cron, /notifyTelegramMonetizationPublication\(db, campaign\.id, finalStatus, postUrl\)/)
  assert.match(cron, /notifyTelegramMonetizationPublication\(db, campaign\.id, 'failed', null, errorText\)/)
  assert.match(notices, /monetization_publication_sent/)
  assert.match(notices, /monetization_publication_failed/)
  assert.ok(cron.includes("'https://t.me/royal_house_uz/' + delivery.telegram_message_id"))
  assert.ok(notices.includes('https://t.me/royal_house_uz'))
})

test('checkout shows paid state and polls the owner-scoped publication status', () => {
  assert.match(checkout, /To‘lov muvaffaqiyatli amalga oshirildi!/)
  assert.match(checkout, /Joylashtirish holati/)
  assert.match(checkout, /window\.setInterval\(\(\) => void refreshOrder\(\), 4000\)/)
  assert.match(orderApi, /\.eq\('user_id', user\.id\)/)
  assert.match(orderApi, /campaignStatus/)
})
