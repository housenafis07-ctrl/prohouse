import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const customerPage = readFileSync('app/account/monetization/instagram/page.tsx', 'utf8')
const draftApi = readFileSync('app/api/account/instagram-content-drafts/route.ts', 'utf8')
const adminStudioApi = readFileSync('app/api/admin/instagram-content-studio/route.ts', 'utf8')
const checkout = readFileSync('app/account/monetization/checkout/page.tsx', 'utf8')

test('paid Reels+Target checkout returns to the same listing and order with the service type restored', () => {
  assert.match(checkout, /serviceType=reels_target/)
  assert.match(checkout, /paymentOrderId=.*order\.id/)
  assert.match(customerPage, /params\.get\('serviceType'\)/)
  assert.match(customerPage, /T\(item\.product_code==='instagram_reels_single'\?'reels':'reels_target'\)/)
})

test('customer draft API validates service type and binds Target drafts to a paid Target package', () => {
  assert.match(draftApi, /requestedServiceType/)
  assert.match(draftApi, /\['reels', 'reels_target'\]/)
  assert.match(draftApi, /instagram_listing_1d/)
  assert.match(draftApi, /instagram_listing_3d/)
  assert.match(draftApi, /instagram_listing_7d/)
  assert.match(draftApi, /storedTarget/)
  assert.match(draftApi, /targeting: canonicalTargeting/)
  assert.match(draftApi, /paidItem\.listing_id !== listingId/)
})

test('organic Reels drafts remain bound only to the organic Reels product', () => {
  assert.match(draftApi, /\['instagram_reels_single'\]/)
  assert.match(draftApi, /instagram_reels_single/)
})

test('admin content moderation validates the matching organic or Target payment product', () => {
  assert.match(adminStudioApi, /existingDraft\.creative\?\.serviceType === 'reels_target'/)
  assert.match(adminStudioApi, /expectedProducts/)
  assert.match(adminStudioApi, /\.in\('product_code', expectedProducts\)/)
  assert.match(adminStudioApi, /paidOrder\.user_id !== existingDraft\.created_by/)
})

const adminOrdersApi = readFileSync('app/api/admin/instagram-promotions/route.ts', 'utf8')
const adminOrdersPage = readFileSync('app/admin/instagram-promotions/page.tsx', 'utf8')

test('admin advertising queue joins the exact paid order to its Reels content moderation record', () => {
  assert.match(adminOrdersApi, /instagram_reels_single/)
  assert.match(adminOrdersApi, /instagram_listing_1d/)
  assert.match(adminOrdersApi, /from\('instagram_content_drafts'\)/)
  assert.match(adminOrdersApi, /in\('payment_order_id', orderIds\)/)
  assert.match(adminOrdersApi, /contentDraft: draftMap\.get\(item\.order_id\)/)
  assert.match(adminOrdersPage, /Reels kontenti:/)
  assert.match(adminOrdersPage, /row\.contentDraft\.status/)
  assert.match(adminOrdersPage, /Kontent moderatsiyasini ochish/)
})
