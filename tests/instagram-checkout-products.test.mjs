import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const checkout = readFileSync('app/account/monetization/checkout/page.tsx', 'utf8')
const instagramPage = readFileSync('app/account/monetization/instagram/page.tsx', 'utf8')
const ordersApi = readFileSync('app/api/monetization/orders/route.ts', 'utf8')
const productMigration = readFileSync('supabase/migrations/20261228180000_enable_instagram_checkout_products.sql', 'utf8')
const reelsMigration = readFileSync('supabase/migrations/20261228170000_paid_organic_instagram_reels.sql', 'utf8')
const campaignMigration = readFileSync('supabase/migrations/20261219134706_add_instagram_campaign_lifecycle.sql', 'utf8')

test('paid organic Reels checkout returns to the paid order and moderation flow', () => {
  assert.match(checkout, /productCode === 'instagram_reels_single'.*paymentOrderId/s)
  assert.match(checkout, /Reelsni tayyorlash va moderatsiyaga yuborish/)
  assert.match(instagramPage, /paymentOrderId/)
  assert.match(instagramPage, /To‘lov qilingan Reelsni Moderatsiyaga yuborish|Moderatsiyaga yuborish/)
  assert.match(ordersApi, /productCode === 'instagram_reels_single'/)
  assert.match(reelsMigration, /'instagram_reels_single'.*1000/s)
  assert.doesNotMatch(reelsMigration, /price_uzs=1000/i)
})

test('1, 3 and 7 day Instagram target packages are purchasable after migration', () => {
  for (const days of [1, 3, 7]) {
    assert.ok(productMigration.includes(`instagram_listing_${days}d`))
  }
  assert.match(productMigration, /set sales_enabled = true/)
  assert.match(productMigration, /active = true/)
  assert.doesNotMatch(productMigration, /set\s+price_uzs\s*=/i)
  assert.match(productMigration, /do not alter price_uzs/i)
})

test('paid target campaign remains under admin moderation before activation', () => {
  assert.match(checkout, /Kampaniya admin moderatsiyasini kutmoqda/)
  assert.match(checkout, /PAUSED holatida qoladi/)
  assert.match(productMigration, /admin_approval_only/)
  assert.match(campaignMigration, /paid_pending_review/)
})

test('organic Reels moderation accepts the actual paid catalog amount, not a hardcoded test price', () => {
  const draftsApi = readFileSync('app/api/account/instagram-content-drafts/route.ts', 'utf8')
  assert.match(draftsApi, /paidSubtotal !== paidUnitPrice \* paidQuantity/)
  assert.doesNotMatch(draftsApi, /subtotal_uzs\) !== 1000|unit_price_uzs\) !== 1000/)
})

test('Uzbek Reels headline preserves the full source listing title and renderer fits up to three lines', () => {
  const generateApi = readFileSync('app/api/account/instagram-content-drafts/generate/route.ts', 'utf8')
  const renderer = readFileSync('lib/meta/instagram-reel-renderer.ts', 'utf8')
  assert.match(generateApi, /Uzbek Reels headlines preserve the original listing title verbatim/)
  assert.match(generateApi, /language === 'ru'\) headline = output/)
  assert.match(renderer, /880, 68, 3\)/)
  assert.doesNotMatch(renderer, /880, 86, 2\)/)
})
