import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const route = readFileSync('app/api/monetization/orders/route.ts', 'utf8')
const migration = readFileSync('supabase/migrations/20261130100000_monetization_order_account_session.sql', 'utf8')
const listingsRoute = readFileSync('app/api/monetization/listings/route.ts', 'utf8')

test('monetization listing and order APIs use the same verified account-session identity', () => {
  assert.match(listingsRoute, /readAccountSession\(cookieStore\.get\(ACCOUNT_SESSION_COOKIE\)/)
  assert.match(route, /readAccountSession\(cookieStore\.get\(ACCOUNT_SESSION_COOKIE\)/)
  assert.doesNotMatch(route, /supabase\.auth\.getUser\(\)/)
})

test('order creation uses a service-role-only RPC with atomic ownership and status checks', () => {
  assert.match(route, /create_monetization_order_for_account/)
  assert.match(migration, /where id = p_listing_id and owner_id = p_user_id/)
  assert.match(migration, /grant execute .* to service_role/i)
  assert.match(migration, /revoke all .* from public, anon, authenticated/i)
  assert.match(migration, /IDEMPOTENCY_KEY_REUSED/)
})
