import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8')
const migration = read('../supabase/migrations/20261130123000_add_wallet_topup_payments.sql')
const wallet = read('../app/account/wallet/page.tsx')
const clickCheckout = read('../app/api/wallet/topups/click/route.ts')
const paymeCheckout = read('../app/api/wallet/topups/payme/route.ts')
const clickCallback = read('../app/api/monetization/payments/click/webhook/route.ts')
const paymeCallback = read('../app/api/monetization/payments/payme/callback/route.ts')
const promotionCheckout = read('../app/account/monetization/checkout/page.tsx')

test('wallet top-ups are bounded, owner-scoped, and server-settled only', () => {
  assert.match(migration, /amount_uzs >= 10000 and amount_uzs <= 50000000/)
  assert.match(migration, /alter table public\.wallet_topup_payments enable row level security/)
  assert.match(migration, /user_id = \(select auth\.uid\(\)\)/)
  assert.match(migration, /revoke all on public\.wallet_topup_payments from anon, authenticated/)
  assert.match(migration, /grant execute on function public\.complete_wallet_topup\([\s\S]*?\) to service_role/)
})

test('wallet settlement credits the ledger once and rejects mismatched provider payments', () => {
  assert.match(migration, /for update/)
  assert.match(migration, /if v_topup\.status='paid' then/)
  assert.match(migration, /TOPUP_AMOUNT_MISMATCH/)
  assert.match(migration, /TOPUP_TRANSACTION_MISMATCH/)
  assert.match(migration, /cancel_wallet_topup/)
  assert.match(migration, /status in \('pending','processing','paid','failed','cancelled','refund_review'\)/)
  assert.match(migration, /status='refund_review'/)
  assert.match(migration, /requires_admin_review',true/)
  assert.doesNotMatch(migration, /raise exception 'WALLET_REFUND_INSUFFICIENT_BALANCE'/)
  assert.match(migration, /if v_balance < v_topup\.amount_uzs then[\s\S]*?status='refund_review'/)
  assert.match(migration, /type,amount,balance_after,description,status,provider,provider_transaction_id/)
})

test('Click and Payme each create provider-specific wallet top-up checkouts', () => {
  assert.match(clickCheckout, /create_wallet_topup/)
  assert.match(clickCheckout, /transaction_param: topup\.id/)
  assert.match(paymeCheckout, /create_wallet_topup/)
  assert.match(paymeCheckout, /ac\.order_id/)
})

test('provider callbacks confirm wallet deposits only after successful settlement', () => {
  assert.match(clickCallback, /handleWalletTopup/)
  assert.match(clickCallback, /complete_wallet_topup/)
  assert.match(paymeCallback, /wallet_topup_id/)
  assert.match(paymeCallback, /const walletTopupId = explicitTopupId || orderId/)
  assert.match(paymeCallback, /complete_wallet_topup/)
  assert.match(paymeCallback, /cancel_wallet_topup/)
  assert.match(paymeCallback, /walletTopup.status === 'refund_review'/)
  assert.match(paymeCallback, /cancelled.requires_admin_review/)
  assert.match(paymeCallback, /\['cancelled', 'refund_review'\]/)
  assert.match(paymeCallback, /method === 'PerformTransaction'/)
})

test('wallet UI offers provider funding and promotion checkout spends the wallet balance', () => {
  assert.match(wallet, /startTopup\('click'\)/)
  assert.match(wallet, /startTopup\('payme'\)/)
  assert.match(wallet, /Chek yuklash shart emas/)
  assert.match(promotionCheckout, /buyWithWalletBalance/)
  assert.match(promotionCheckout, /RoyalHouse hisobidan to‘lash/)
})
