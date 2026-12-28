import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const route = readFileSync('app/api/account/instagram-content-drafts/route.ts','utf8')
const page = readFileSync('app/account/monetization/instagram/page.tsx','utf8')
const listings = readFileSync('app/api/monetization/listings/route.ts','utf8')

test('customer Instagram draft API uses the signed account session and owner-scoped listing lookup',()=>{
 assert.match(route,/readAccountSession\(jar\.get\(ACCOUNT_SESSION_COOKIE\)/)
 assert.match(route,/eq\('owner_id', userId\)/)
 assert.match(route,/INSTAGRAM_LISTING_NOT_ELIGIBLE/)
})

test('customer cannot submit media outside their selected listing',()=>{
 assert.match(route,/INSTAGRAM_MEDIA_NOT_IN_LISTING/)
 assert.match(route,/validIds/)
 assert.match(route,/selectedMedia\.some\(id => !validIds\.has\(id\)\)/)
})

test('customer content drafts are private to their owner and moderation-only',()=>{
 assert.match(route,/\.eq\('created_by', userId\)/)
 assert.match(route,/status: 'pending_review'/)
 assert.match(route,/serviceType/)
 assert.match(route,/targeting/)
})

test('Housing Target stores location-only selection with adult/all-gender defaults',()=>{
 assert.match(route,/locationScope/)
 assert.match(route,/TARGET_LOCATION_REQUIRED/)
 assert.match(route,/minAge: 18/)
 assert.match(route,/gender: 'all'/)
 assert.match(route,/specialAdCategory: 'HOUSING'/)
})

test('customer UI can select listing photos, render local Reels, edit copy and submit for review',()=>{
 assert.match(page,/Reels MP4 yaratish/)
 assert.match(page,/Moderatsiyaga yuborish/)
 assert.match(page,/instagram-content-drafts/)
 assert.match(page,/Hashtaglar/)
})

test('customer UI exposes country, region, city and district Target scope and housing defaults',()=>{
 assert.match(page,/Reels \+ Target/)
 assert.match(page,/Butun O‘zbekiston/)
 assert.match(page,/Viloyat/)
 assert.match(page,/Shahar/)
 assert.match(page,/Tuman/)
 assert.match(page,/minAge:18/)
 assert.match(page,/gender:'all'/)
 assert.match(page,/Mening kontent buyurtmalarim/)
 assert.match(page,/changes_requested/)
})

test('listing image ordering is consistent with server-side selected-media validation',()=>{
 assert.match(listings,/orderedImages/)
 assert.match(listings,/sort\(\(a, b\) => Number\(a\?\.sort_order/)
})

const mediaRoute = readFileSync('app/api/account/instagram-content-drafts/media/route.ts','utf8')
const storageMigration = readFileSync('supabase/migrations/20261225120000_add_customer_instagram_reels_storage.sql','utf8')
const adminRoute = readFileSync('app/api/admin/instagram-content-studio/route.ts','utf8')

test('customer-generated MP4 uploads are private, owner-scoped and size-limited',()=>{
 assert.match(mediaRoute,/eq\('created_by', userId\)/)
 assert.match(mediaRoute,/MAX_BYTES = 50 \* 1024 \* 1024/)
 assert.match(mediaRoute,/video\/mp4/)
 assert.match(mediaRoute,/instagram-content/)
 assert.match(storageMigration,/public = false/)
 assert.match(storageMigration,/array\['video\/mp4'\]/)
})

test('admin moderation receives a short-lived signed preview for uploaded Reels',()=>{
 assert.match(adminRoute,/createSignedUrl\(storagePath, 900\)/)
 assert.match(adminRoute,/renderedVideoUrl/)
})


test('Instagram checkout persists customer-selected target geography with housing-safe audience defaults',()=>{
 const orders = readFileSync('app/api/monetization/orders/route.ts','utf8')
 const checkout = readFileSync('app/account/monetization/checkout/page.tsx','utf8')
 const admin = readFileSync('app/api/admin/instagram-promotions/[id]/route.ts','utf8')
 assert.match(page,/targetScope/)
 assert.match(page,/targetLocation/)
 assert.match(checkout,/locationScope/)
 assert.match(orders,/instagram_targeting/)
 assert.match(admin,/campaignForMeta/)
})

const orderRoute = readFileSync('app/api/monetization/orders/route.ts','utf8')
const organicMigration = readFileSync('supabase/migrations/20261228170000_paid_organic_instagram_reels.sql','utf8')
test('organic Reels order requires an owned active listing and fixed 1,000 UZS content product',()=>{
 assert.match(orderRoute,/productCode === 'instagram_reels_single'/)
 assert.match(orderRoute,/create_monetization_order_for_account/)
 assert.match(organicMigration,/instagram_reels_single/)
 assert.match(organicMigration,/1000,1,0,'Organic Reels','content','all','reel'/)
 assert.match(organicMigration,/paid_ads',false/)
})
test('Instagram targeting metadata is written only after the order RPC returns an order id',()=>{
 const rpc=orderRoute.indexOf("admin.rpc('create_monetization_order_for_account'")
 const update=orderRoute.indexOf("from('monetization_order_items').update")
 assert.ok(rpc>=0 && update>rpc)
})
