import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const route = readFileSync('app/api/monetization/payments/click/route.ts', 'utf8')
const migration = readFileSync('supabase/migrations/20261130120000_click_payment_attempt_account_session.sql', 'utf8')

test('Click checkout uses the same signed account session as monetization orders', () => {
  assert.match(route, /readAccountSession\(cookieStore\.get\(ACCOUNT_SESSION_COOKIE\)/)
  assert.match(route, /create_monetization_payment_attempt_for_account/)
  assert.doesNotMatch(route, /supabase\.auth\.getUser\(\)/)
})

test('Click payment attempt RPC validates ownership and is service-role-only', () => {
  assert.match(migration, /where id = p_order_id and user_id = p_user_id/)
  assert.match(migration, /grant execute .* to service_role/i)
  assert.match(migration, /revoke all .* from public, anon, authenticated/i)
  assert.match(migration, /v_order\.status not in \('pending', 'awaiting_payment'\)/)
})

test('Click checkout requires callback credentials before opening the provider page', () => {
  assert.match(route, /const secretKey = process\.env\.CLICK_SECRET_KEY/)
  assert.match(route, /if \(!serviceId \|\| !merchantId \|\| !secretKey\)/)
})


const paymeRoute = readFileSync('app/api/monetization/payments/payme/route.ts', 'utf8')

test('Payme checkout uses the same signed account session as order creation and Click', () => {
  assert.match(paymeRoute, /readAccountSession\(cookieStore\.get\(ACCOUNT_SESSION_COOKIE\)/)
  assert.match(paymeRoute, /create_monetization_payment_attempt_for_account/)
  assert.match(paymeRoute, /p_user_id: userId/)
  assert.doesNotMatch(paymeRoute, /supabase\.auth\.getUser\(\)/)
})
