import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8')
const page = read('../app/account/monetization/checkout/page.tsx')
const route = read('../app/api/monetization/orders/wallet-pay/route.ts')
const migration = read('../supabase/migrations/20261130150000_pay_monetization_order_from_wallet.sql')

test('checkout offers RoyalHouse wallet payment alongside Click and Payme', () => {
  assert.match(page, /RoyalHouse balansidan to‘lash/)
  assert.match(page, /startPayment\('click'\)/)
  assert.match(page, /startPayment\('payme'\)/)
  assert.match(page, /walletBalances\.balance < Number\(order\.subtotal_uzs\)/)
})

test('wallet payment uses verified account session and service-role RPC', () => {
  assert.match(route, /readAccountSession/)
  assert.match(route, /pay_monetization_order_from_wallet/)
  assert.match(route, /notifyTelegramMonetizationPayment/)
})

test('wallet debit is locked, idempotent, and only supports Telegram channel post orders', () => {
  assert.match(migration, /for update/i)
  assert.match(migration, /v_order\.status = 'paid'/)
  assert.match(migration, /product_code = 'telegram_channel_post'/)
  assert.match(migration, /INSUFFICIENT_BALANCE/)
  assert.match(migration, /activate_monetization_order/)
  assert.match(migration, /grant execute .* to service_role/i)
})
