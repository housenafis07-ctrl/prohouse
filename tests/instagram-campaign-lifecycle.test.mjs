import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const migration = readFileSync('supabase/migrations/20261212100000_add_instagram_campaign_lifecycle.sql', 'utf8')
const insightsMigration = readFileSync('supabase/migrations/20261213100000_add_instagram_campaign_insights.sql', 'utf8')
const ownerStats = readFileSync('app/listings/[id]/ListingOwnerStats.tsx', 'utf8')
const interactions = readFileSync('app/api/listings/interactions/route.ts', 'utf8')
const metaCampaigns = readFileSync('lib/meta/instagram-campaigns.ts', 'utf8')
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
  assert.match(meta, /instagram_actor_id: instagramActorId/)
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
  assert.match(cron, /setMetaAdStatus\(String\(job\.meta_ad_id\), job\.action === 'activate' \? 'ACTIVE' : 'PAUSED'\)/)
  assert.match(cron, /meta_ad_paused_at_end/)
  assert.match(cron, /scheduler_action_retry/)
  assert.match(cron, /scheduler_action_exhausted/)
})


test('Meta Insights are persisted and refreshed with bounded cadence', () => {
  assert.match(insightsMigration, /meta_insights jsonb not null default '\\{\\}'::jsonb/)
  assert.match(insightsMigration, /insights_synced_at timestamptz/)
  assert.match(metaCampaigns, /\/insights/)
  assert.match(metaCampaigns, /impressions,reach,clicks,spend,ctr,cpc,cpm/)
  assert.match(cron, /Date\.now\(\) - 6 \* 60 \* 60 \* 1000/)
  assert.match(cron, /\.limit\(10\)/)
})

test('Owner-only listing statistics include attributed visits and Meta campaign metrics', () => {
  assert.match(interactions, /listing\.owner_id !== effectiveUserId/)
  assert.match(interactions, /paidAttributedViews/)
  assert.match(interactions, /instagram,?\s*\}/)
  assert.match(interactions, /\.eq\('user_id', effectiveUserId\)/)
  assert.match(ownerStats, /Instagram Ads/)
  assert.match(ownerStats, /Reklama ko‘rsatishlari/)
  assert.match(ownerStats, /Reklama qamrovi/)
  assert.match(ownerStats, /Reklama bosishlari/)
  assert.match(ownerStats, /Meta xarajati \(USD\)/)
})
