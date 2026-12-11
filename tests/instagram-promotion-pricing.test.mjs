import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const migration = readFileSync('supabase/migrations/20261211180000_add_instagram_promotion_pricing.sql', 'utf8')
const route = readFileSync('app/api/admin/instagram-pricing/route.ts', 'utf8')
const page = readFileSync('app/admin/instagram-pricing/page.tsx', 'utf8')
const catalog = readFileSync('app/account/monetization/page.tsx', 'utf8')

test('Instagram pricing migration seeds only fixed 1/3/7-day packages and keeps them disabled', () => {
  for (const days of [1, 3, 7]) assert.match(migration, new RegExp('instagram_listing_' + days + 'd'))
  assert.match(migration, /active,false/)
  assert.match(migration, /availability','planned'/)
  assert.match(migration, /check \(id = true\)/)
})

test('Instagram pricing updates are superadmin-only and server-calculated', () => {
  assert.match(route, /requireSuperAdmin\(\)/)
  assert.match(route, /admin_update_instagram_promotion_pricing/)
  assert.match(route, /if \(salesEnabled\) return NextResponse\.json/)
  assert.match(migration, /ceil\(\(p_daily_budget_usd \* v_days \* p_fx_rate_uzs \* p_markup_multiplier\)/)
  assert.match(migration, /grant execute on function public\.admin_update_instagram_promotion_pricing/)
})

test('Instagram packages remain unavailable to customers until fulfilment is implemented', () => {
  assert.match(page, /Sotuv hozircha yopiq/)
  assert.match(page, /disabled=\{saving\|\|preview\.length!==3\}/)
  assert.doesNotMatch(catalog, /instagram_listing_[137]d/)
})
