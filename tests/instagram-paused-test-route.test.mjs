import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const route = readFileSync('app/api/admin/instagram-ads/paused-test/route.ts', 'utf8')
const campaignHelper = readFileSync('lib/meta/instagram-campaigns.ts', 'utf8')
const migration = readFileSync('supabase/migrations/20261219135416_add_instagram_paused_test_runs.sql', 'utf8')

test('manual PAUSED test is superadmin-only, listing-scoped, and requires Meta permissions', () => {
  assert.match(route, /requireSuperAdmin\(\)/)
  assert.match(route, /listingId/)
  for (const permission of ['ads_management', 'ads_read', 'business_management', 'instagram_basic']) {
    assert.ok(route.includes(permission))
  }
  assert.match(route, /diagnoseMetaAssets\(\)/)
  assert.match(route, /discoverMetaPermissions\(\)/)
})

test('PAUSED test bypasses customer sales gates without opening live scheduler gates', () => {
  assert.match(route, /allowSalesDisabled: true/)
  assert.doesNotMatch(route, /META_ADS_LIVE_ENABLED|META_ADS_SCHEDULER_ENABLED|sales_enabled/)
  assert.match(campaignHelper, /options\.allowSalesDisabled && !pricing\.sales_enabled/)
  assert.match(campaignHelper, /status: 'PAUSED'/)
  assert.match(campaignHelper, /status: finalStatus/)
  assert.match(campaignHelper, /targetTable === 'instagram_ad_test_runs'/)
  assert.match(campaignHelper, /'prepared_paused'/)
})

test('PAUSED test storage is isolated from customer campaigns and unavailable to client roles', () => {
  assert.match(migration, /create table if not exists public\.instagram_ad_test_runs/)
  assert.match(migration, /admin_user_id uuid not null references auth\.users/)
  assert.match(migration, /unique index if not exists instagram_ad_test_runs_one_preparing_per_listing/)
  assert.match(migration, /enable row level security/)
  assert.match(migration, /revoke all on public\.instagram_ad_test_runs from public, anon, authenticated/)
  assert.match(migration, /grant all on public\.instagram_ad_test_runs to service_role/)
  assert.match(route, /status === 'prepared_paused'/)
  assert.match(route, /PAUSED_TEST_ALREADY_RUNNING/)
})

test('manual PAUSED test uses the owner-approved existing Instagram Reel ID', () => {
  assert.match(route, /TEST_INSTAGRAM_MEDIA_ID = '18103656305654200'/)
  assert.match(route, /instagram_media_id: TEST_INSTAGRAM_MEDIA_ID/)
  assert.match(campaignHelper, /source_instagram_media_id: campaign\.instagram_media_id/)
})

test('real-estate listing campaigns declare the Housing Special Ad Category', () => {
  assert.match(campaignHelper, /special_ad_categories: JSON\.stringify\(\['HOUSING'\]\)/)
  assert.match(campaignHelper, /special_ad_category_country: JSON\.stringify\(\['UZ'\]\)/)
  assert.match(campaignHelper, /resolveInstagramHousingGeo\(campaign\.targeting, token\)/)
  assert.doesNotMatch(campaignHelper, /age_min:\s*18/)
  assert.match(campaignHelper, /\}, 'campaign'\)/)
  assert.match(campaignHelper, /error\.error_subcode/)
  assert.match(campaignHelper, /error\.error_user_msg/)
})


test('campaign disables Meta ad set budget sharing explicitly', () => {
  assert.match(campaignHelper, /is_adset_budget_sharing_enabled:\s*false/)
})


test('v22+ Instagram ad creative uses instagram_user_id in object_story_spec', () => {
  assert.match(campaignHelper, /instagram_user_id:\s*instagramActorId/)
  assert.doesNotMatch(campaignHelper, /instagram_actor_id:/)
})


test('Meta development-mode creative error is translated into a precise operator action', () => {
  assert.ok(campaignHelper.includes('META_APP_DEVELOPMENT_MODE [creative]'))
  assert.ok(campaignHelper.includes('Meta App hozir Development Mode'))
  assert.ok(campaignHelper.includes('Live (Public)'))
  assert.ok(campaignHelper.includes('yangi PAUSED sinovini yarating'))
  assert.ok(campaignHelper.includes('Meta trace'))
})
