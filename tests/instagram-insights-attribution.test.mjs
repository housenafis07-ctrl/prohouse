import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const insights = readFileSync('lib/meta/instagram-insights.ts', 'utf8')
const insightsCron = readFileSync('app/api/cron/instagram-insights/route.ts', 'utf8')
const sellerRoute = readFileSync('app/api/account/instagram-promotions/insights/route.ts', 'utf8')
const attribution = readFileSync('lib/meta/instagram-attribution.ts', 'utf8')
const redirect = readFileSync('app/api/instagram/click/[id]/route.ts', 'utf8')
const interactions = readFileSync('app/api/listings/interactions/route.ts', 'utf8')
const sellerStats = readFileSync('app/listings/[id]/ListingOwnerStats.tsx', 'utf8')

test('Meta Insights sync is server-only, bounded and idempotently upserts daily metrics', () => {
  assert.match(insights, /import 'server-only'/)
  assert.match(insights, /Math\.min\(90/)
  assert.match(insights, /time_increment', '1'/)
  assert.match(insights, /onConflict: 'campaign_id,date_start,date_stop'/)
  assert.match(insights, /impressions,reach,clicks,spend,actions/)
  assert.match(insightsCron, /CRON_SECRET/)
  assert.match(insightsCron, /META_ADS_LIVE_ENABLED/)
})

test('seller Insights endpoint is scoped to signed account session owner', () => {
  assert.match(sellerRoute, /readAccountSession/)
  assert.match(sellerRoute, /\.eq\('user_id', userId\)/)
  assert.match(sellerRoute, /Cache-Control/)
})

test('Instagram click attribution is signed, expiring and HttpOnly', () => {
  assert.match(attribution, /createHmac\('sha256'/)
  assert.match(attribution, /timingSafeEqual/)
  assert.match(attribution, /expires <= Math\.floor\(now \/ 1000\)/)
  assert.match(redirect, /campaign\.status !== 'active'/)
  assert.match(redirect, /httpOnly: true/)
  assert.match(redirect, /signInstagramAttribution/)
})

test('listing view statistics distinguish paid-attributed Instagram visits', () => {
  assert.match(interactions, /verifyInstagramAttribution/)
  assert.match(interactions, /instagram_campaign_id/)
  assert.match(interactions, /paidAttributedUniqueViews/)
  assert.match(sellerStats, /Instagram reklama/)
  assert.match(sellerStats, /Instagram noyob/)
})
