import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const migration = readFileSync('supabase/migrations/20261219134706_add_instagram_campaign_lifecycle.sql', 'utf8')
const meta = readFileSync('lib/meta/instagram-campaigns.ts', 'utf8')
const adminRoute = readFileSync('app/api/admin/instagram-promotions/[id]/route.ts', 'utf8')
const cron = readFileSync('app/api/cron/instagram-campaigns/route.ts', 'utf8')
const pricingRoute = readFileSync('app/api/admin/instagram-pricing/route.ts', 'utf8')

test('paid Instagram order enqueues one campaign with unique order-item identity', () => {
  assert.match(migration, /after update of status on public\.monetization_orders/i)
  assert.match(migration, /new\.status <> 'paid'/i)
  assert.match(migration, /on conflict \(order_item_id\) do nothing/i)
  assert.match(migration, /idempotency_key text not null unique/i)
})

test('browser roles cannot claim scheduler work; service role can', () => {
  assert.match(migration, /for update skip locked/i)
  assert.match(migration, /lease_until=now\(\)\+interval '3 minutes'/i)
  assert.match(migration, /revoke all on function public\.claim_due_instagram_campaign_actions\(integer\) from public, anon, authenticated/i)
  assert.match(migration, /grant execute on function public\.claim_due_instagram_campaign_actions\(integer\) to service_role/i)
})

test('Meta preparation creates campaign, ad set and ad only in PAUSED state', () => {
  assert.match(meta, /status: 'PAUSED'/g)
  assert.match(meta, /object_story_spec/)
  assert.match(meta, /instagram_user_id: instagramActorId/)
  assert.match(meta, /if \(!diagnostics\.adAccount\.ok \|\| !diagnostics\.page\.ok \|\| !diagnostics\.instagram\.ok\)/)
  assert.equal((meta.match(/status: 'PAUSED'/g) || []).length, 3)
})

test('approval, preparation and scheduler fail closed unless all release gates are enabled', () => {
  for (const gate of ['META_ADS_LIVE_ENABLED','META_ADS_SCHEDULER_ENABLED','META_ADS_BILLING_VERIFIED']) {
    assert.ok(adminRoute.includes(gate), `admin route missing ${gate}`)
    assert.ok(cron.includes(gate), `cron route missing ${gate}`)
  }
  assert.match(pricingRoute, /diagnoseMetaAssets\(\)/)
  assert.match(pricingRoute, /META_ASSET_PREFLIGHT_FAILED/)
})

test('scheduler activates only due ads and pauses at end; errors are auditable', () => {
  assert.match(cron, /setMetaCampaignDeliveryStatus\(/)
  assert.match(cron, /select\('meta_campaign_id,meta_adset_id,meta_creative_id,meta_ad_id'\)/)
  assert.match(meta, /status === 'ACTIVE'[\s\S]*?campaign[\s\S]*?adset[\s\S]*?ad/)
  const transitionBlock = meta.slice(meta.indexOf('const steps = status ==='), meta.indexOf('for (const step of steps'))
  const splitMatch = transitionBlock.match(/\]\s*:\s*\[/)
  assert.ok(splitMatch, 'scheduler must define both ACTIVE and PAUSED transition orders')
  const activeOrder = transitionBlock.slice(0, splitMatch.index)
  const pausedOrder = transitionBlock.slice(splitMatch.index + splitMatch[0].length)
  assert.ok(activeOrder.indexOf("name: 'campaign'") < activeOrder.indexOf("name: 'adset'"))
  assert.ok(activeOrder.indexOf("name: 'adset'") < activeOrder.indexOf("name: 'ad'"))
  assert.ok(pausedOrder.indexOf("name: 'ad'") < pausedOrder.indexOf("name: 'adset'"))
  assert.ok(pausedOrder.indexOf("name: 'adset'") < pausedOrder.indexOf("name: 'campaign'"))
  assert.match(cron, /meta_ad_paused_at_end/)
  assert.match(cron, /scheduler_action_retry/)
  assert.match(cron, /scheduler_action_exhausted/)
})


test('Development Mode is tested against Meta directly while all created objects remain PAUSED', () => {
  assert.match(meta, /Meta remains authoritative and may reject creation while the app is in Development Mode/)
  assert.match(meta, /status: 'PAUSED'/g)
  assert.doesNotMatch(meta, /META_APP_LIVE_CONFIRMED/)
})

test('Meta link creative uses the documented picture URL field without calling adimages directly', () => {
  assert.match(meta, /link_data: \{[\s\S]*?picture: imageUrl/)
  assert.doesNotMatch(meta, /graphUploadImage|\/adimages|image_hash: imageHash/)
  assert.doesNotMatch(meta, /link_data: \{[\s\S]{0,240}?image_url:/)
})


test('Meta campaign targeting uses exact Uzbekistan geo lookup and Instagram-only placements for HOUSING',()=>{
 assert.match(meta,/resolveInstagramHousingGeo/)
 assert.match(meta,/type: 'adgeolocation'/)
 assert.match(meta,/subcity/)
 assert.match(meta,/publisher_platforms: \['instagram'\]/)
 assert.match(meta,/instagram_positions: \['stream', 'story', 'reels'\]/)
 assert.match(meta,/HOUSING is a Special Ad Category/)
 assert.doesNotMatch(meta,/age_min:|age_max:|genders:/)
})


test('one-day Instagram test uses a hard lifetime budget cap and Meta schedule buffer', () => {
  assert.match(meta, /const lifetimeBudgetCents = Math\.round\(Number\(pricing\.daily_budget_usd\) \* 100\)/)
  assert.match(meta, /lifetime_budget: String\(lifetimeBudgetCents\)/)
  assert.match(meta, /const metaScheduleEndsAt = new Date\(endsAt\.getTime\(\) \+ 2 \* 60 \* 60 \* 1000\)/)
  assert.match(meta, /end_time: metaScheduleEndsAt\.toISOString\(\)/)
  assert.doesNotMatch(meta, /daily_budget: String\(dailyBudgetCents\)/)
})
