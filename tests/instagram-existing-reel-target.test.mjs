import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8')
const publishedApi = read('../app/api/account/instagram-published-reels/route.ts')
const targetPage = read('../app/account/monetization/instagram/target-existing/page.tsx')
const ordersApi = read('../app/api/monetization/orders/route.ts')
const checkout = read('../app/account/monetization/checkout/page.tsx')
const campaigns = read('../lib/meta/instagram-campaigns.ts')
const campaignRoute = read('../app/api/admin/instagram-promotions/[id]/route.ts')
const migration = read('../supabase/migrations/20261230100000_add_existing_instagram_reel_campaign_source.sql')

test('published Reel selector is owner-scoped, approved-only, and deduplicates media IDs', () => {
  assert.match(publishedApi, /eq\('created_by', userId\)/)
  assert.match(publishedApi, /eq\('status', 'approved'\)/)
  assert.match(publishedApi, /publication\?\.status !== 'published'/)
  assert.match(publishedApi, /unique\.has\(mediaId\)/)
  assert.match(targetPage, /key=\{reel\.mediaId\}/)
})

test('existing Reel Target checkout carries the exact media ID without creating a new Reel draft', () => {
  assert.ok(targetPage.includes('instagramMediaId=${encodeURIComponent(reel.mediaId)}'))
  assert.match(checkout, /params\.get\('instagramMediaId'\)/)
  assert.match(checkout, /instagramMediaId\s*\?\s*listings\.filter\(\(listing\)\s*=>\s*listing\.id\s*===\s*listingId\s*&&\s*listing\.status\s*===\s*'active'\)/)
  assert.match(checkout, /instagramMediaId: instagramMediaId \|\| null/)
  assert.match(checkout, /instagramMediaId \? '\/account\/monetization\/instagram\/target-existing'/)
  assert.match(ordersApi, /INSTAGRAM_PUBLISHED_REEL_NOT_OWNED/)
})

test('campaign worker uses Meta existing Instagram media creative when media ID is present', () => {
  assert.match(migration, /add column if not exists instagram_media_id text/)
  assert.match(migration, /metadata->>'instagram_media_id'/)
  assert.match(campaignRoute, /attempt_count,instagram_media_id/)
  assert.match(campaigns, /source_instagram_media_id: campaign\.instagram_media_id/)
  assert.match(campaigns, /campaign\.instagram_media_id\s*\?/)
})

test('payment redirect restores purchased Instagram Target product from the order item', () => {
  assert.ok(checkout.includes('Array.isArray(payload?.items) ? payload.items[0] : null'))
  assert.ok(checkout.includes('purchasedItem?.product_code'))
  assert.ok(checkout.includes('purchasedItem?.listing_id'))
  assert.ok(checkout.includes('purchasedItem?.metadata?.instagram_media_id'))
})

test('existing Target package catalog prices are not rewritten by this migration', () => {
  assert.doesNotMatch(migration, /update public\.monetization_products/i)
  assert.doesNotMatch(migration, /price_uzs\s*=/i)
})
