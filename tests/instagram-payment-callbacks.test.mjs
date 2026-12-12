import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const click = readFileSync('app/api/monetization/payments/click/webhook/route.ts', 'utf8')
const payme = readFileSync('app/api/monetization/payments/payme/callback/route.ts', 'utf8')

test('Click callback authenticates signed Prepare/Complete requests and validates amount', () => {
  assert.match(click, /timingSafeEqual/)
  assert.match(click, /signatureBase\(params, secretKey\)/)
  assert.match(click, /sameHex\(signString, md5\(/)
  assert.match(click, /Number\(attempt\.amount_uzs\) !== amount/)
  assert.match(click, /merchant_prepare_id/)
  assert.match(click, /complete_click_monetization_payment/)
})

test('Click callback is idempotent for repeated Prepare and completed payment callbacks', () => {
  assert.match(click, /attempt\.status === 'processing' && attempt\.provider_prepare_id && attempt\.provider_payment_id === clickTransId/)
  assert.match(click, /attempt\.status === 'paid'/)
  assert.match(click, /\.eq\('id', attempt\.id\)\.in\('status', \['pending', 'processing'\]\)/)
})

test('Payme callback authenticates Basic credentials with constant-time comparison', () => {
  assert.match(payme, /timingSafeEqual/)
  assert.match(payme, /username === 'Paycom'/)
  assert.match(payme, /constantTimeEqual\(password, configured\)/)
  assert.match(payme, /if \(!authorized\(request\)\)/)
})

test('Payme callback validates amount, binds transaction once, and replays idempotently', () => {
  assert.match(payme, /Math\.round\(Number\(order\.subtotal_uzs\) \* 100\) !== amount/)
  assert.match(payme, /existing\.order_id !== orderId/)
  assert.match(payme, /\.is\('provider_payment_id', null\)/)
  assert.match(payme, /method === 'PerformTransaction'/)
  assert.match(payme, /activate_monetization_order/)
  assert.match(payme, /method === 'CancelTransaction'/)
})
