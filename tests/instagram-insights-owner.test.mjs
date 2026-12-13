import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const route = readFileSync('app/api/account/instagram-promotions/insights/route.ts', 'utf8')
const sync = readFileSync('lib/meta/instagram-insights.ts', 'utf8')
const ownerStats = readFileSync('app/listings/[id]/ListingOwnerStats.tsx', 'utf8')

test('seller Insights endpoint is authenticated and scoped to the account owner', () => {
  assert.match(route, /readAccountSession/)
  assert.match(route, /\.eq\('user_id', userId\)/)
  assert.match(route, /searchParams\.get\('listingId'\)/)
  assert.match(route, /campaignQuery = campaignQuery\.eq\('listing_id', listingId\)/)
  assert.match(route, /\.in\('campaign_id', ids\)/)
  assert.match(route, /Cache-Control/)
})

test('Meta Insights sync uses bounded daily windows and idempotent upsert', () => {
  assert.match(sync, /Math\.min\(90/)
  assert.match(sync, /time_increment', '1'/)
  assert.match(sync, /onConflict: 'campaign_id,date_start,date_stop'/)
  assert.match(sync, /access_token/)
})

test('listing owner stats show campaign delivery separately from attributed site visits', () => {
  assert.match(ownerStats, /paidAttributedViews/)
  assert.match(ownerStats, /instagram-promotions\/insights\?listingId=/)
  assert.match(ownerStats, /Reklama ko‘rsatishlari/)
  assert.match(ownerStats, /Kunlik qamrovlar yig‘indisi/)
  assert.match(ownerStats, /Reklama bosishlari/)
  assert.match(ownerStats, /Meta xarajati \(USD\)/)
})
