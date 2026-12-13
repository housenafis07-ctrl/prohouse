import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const migration = readFileSync('supabase/migrations/20261211180000_add_instagram_promotion_pricing.sql', 'utf8')
const route = readFileSync('app/api/admin/instagram-pricing/route.ts', 'utf8')
const page = readFileSync('app/admin/instagram-pricing/page.tsx', 'utf8')
const catalog = readFileSync('app/account/monetization/page.tsx', 'utf8')

test('Instagram pricing migration seeds only fixed 1/3/7-day packages and keeps them disabled', () => {
  for (const days of [1, 3, 7]) assert.match(migration, new RegExp('instagram_listing_' + days + 'd'))
  assert.match(migration, /sales_enabled boolean not null default false/)
  assert.match(migration, /'advertising','all','day',1,false/)
  assert.match(migration, /availability.*planned/)
  assert.match(migration, /else 'planned' end/)
  assert.match(migration, /check \(id = true\)/)
})

test('Instagram pricing updates are superadmin-only and server-calculated', () => {
  assert.match(route, /requireSuperAdmin\(\)/)
  assert.match(route, /admin_update_instagram_promotion_pricing/)
  assert.match(route, /if \(salesEnabled\)/)
  assert.match(migration, /ceil\(\(p_daily_budget_usd \* v_days \* p_fx_rate_uzs \* p_markup_multiplier\)/)
  assert.match(migration, /grant execute on function public\.admin_update_instagram_promotion_pricing/)
})

test('Instagram sales switch is available only behind server-side Meta and scheduler release gates', () => {
  assert.match(page, /Sotuv standart holatda yopiq/)
  assert.match(page, /checked=\{salesEnabled\}/)
  for (const gate of ['META_ADS_LIVE_ENABLED','META_ADS_SCHEDULER_ENABLED','META_ADS_BILLING_VERIFIED']) assert.ok(route.includes(gate))
  assert.doesNotMatch(catalog, /instagram_listing_[137]d/)
})


test('Customer cabinet shows Instagram packages separately with final price only', () => {
  assert.match(catalog, /instagramProducts=useMemo/)
  assert.match(catalog, /ROYALHOUSE INSTAGRAM/)
  assert.match(catalog, /E’loningizni Instagram’da reklama qiling/)
  assert.match(catalog, /money\(p\.price_uzs\)/)
  assert.match(catalog, /!p\.code\.startsWith\('instagram_listing_'\)/)
  assert.doesNotMatch(catalog, /markup_multiplier|markupMultiplier|Mijoz narxi|3× qoida|Media budjeti/)
  assert.doesNotMatch(catalog, /instagram_listing_\$\{days\}/)
})
