import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const route = readFileSync('app/api/admin/instagram-ads/diagnostics/route.ts', 'utf8')
const page = readFileSync('app/admin/instagram-promotions/page.tsx', 'utf8')
const meta = readFileSync('lib/meta/instagram-ads.ts', 'utf8')

test('Meta diagnostics endpoint is super-admin-only, read-only, and never returns credentials', () => {
  assert.match(route, /requireSuperAdmin\(\)/)
  assert.match(route, /diagnoseMetaAssets\(\)/)
  assert.match(route, /discoverMetaPermissions\(\)/)
  assert.match(route, /Cache-Control/)
  assert.doesNotMatch(route, /META_SYSTEM_USER_ACCESS_TOKEN|access_token/)
})

test('Meta preflight exposes required permission checks and keeps billing as a manual gate', () => {
  for (const permission of ['ads_management', 'ads_read', 'business_management', 'instagram_basic']) assert.ok(route.includes(permission))
  assert.match(route, /META_ADS_BILLING_VERIFIED/)
  assert.match(meta, /manualVerificationRequired: !operatorVerified/)
  assert.match(meta, /This function never creates or changes Meta objects/)
})

test('Admin page verifies RoyalHouse-owned assets and does not ask customers to connect Pages', () => {
  assert.match(page, /Meta ulanishi va ruxsatlar/)
  assert.match(page, /\/api\/admin\/instagram-ads\/diagnostics/)
  assert.match(page, /Mijozlardan shaxsiy Facebook Page ulash talab qilinmaydi/)
  assert.doesNotMatch(page, /pageDiscovery/)
  assert.match(page, /diagnostics\.permissions\.required\.map/)
  assert.match(page, /reklama yaratmaydi va xarajat qilmaydi/)
})
