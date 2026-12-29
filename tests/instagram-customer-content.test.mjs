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

test('customer content drafts are private to their owner and start as unsubmitted drafts until MP4 upload',()=>{
 assert.match(route,/\.eq\('created_by', userId\)/)
 assert.match(route,/status: 'draft'/)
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

const customerMediaRoute = readFileSync('app/api/account/instagram-content-drafts/media/route.ts','utf8')
const adminPublishRoute = readFileSync('app/api/admin/instagram-content-studio/publish/route.ts','utf8')
const adminPage = readFileSync('app/admin/instagram-studio/page.tsx','utf8')
const checkoutPage = readFileSync('app/account/monetization/checkout/page.tsx','utf8')

test('paid Reels draft stays out of moderation until MP4 upload succeeds',()=>{
 assert.match(route,/status: 'draft'/)
 assert.match(page,/if\(!videoUrl\)\{E\('Moderatsiyaga yuborishdan oldin MP4 Reels videosini yarating\.'/)
 assert.match(customerMediaRoute,/status: 'pending_review'/)
 assert.match(customerMediaRoute,/payment_order_id/)
 assert.match(adminRoute,/mediaReady: Boolean\(storagePath && signed\?\.signedUrl\)/)
 assert.match(adminPage,/!draft\.mediaReady/)
 assert.match(page,/Reels videosi saqlandi va moderatsiya navbatiga yuborildi/)
})

test('checkout return restores the paid listing and payment order without selecting it again',()=>{
 assert.match(checkoutPage,/&listingId=/)
 assert.match(page,/params\.get\('listingId'\)/)
 assert.match(page,/params\.get\('paymentOrderId'\)/)
})

test('moderation queue reports API failures instead of silently showing an empty queue',()=>{
 assert.match(adminPage,/else \{ setDrafts\(\[\]\); setError\(result\.message\|\|result\.error\|\|'Moderatsiya navbati yuklanmadi'\) \}/)
})

test('moderation and publishing validate against the actual paid tariff, not a hard-coded test price',()=>{
 assert.match(adminRoute,/Number\(paidOrder\.subtotal_uzs\) === Number\(paidItem\.unit_price_uzs\)/)
 assert.match(adminPublishRoute,/Number\(paidOrder\.subtotal_uzs\) === Number\(paidItem\.unit_price_uzs\)/)
 assert.doesNotMatch(adminRoute,/Number\(paidOrder\.subtotal_uzs\) !== 1000/)
 assert.doesNotMatch(adminPublishRoute,/Number\(paidOrder\.subtotal_uzs\) !== 1000/)
})

test('customer can reopen a returned paid Reels draft and resubmit it without creating a second order',()=>{
 assert.match(route,/existingDraft\.status === 'pending_review' \|\| existingDraft\.status === 'approved'/)
 assert.match(route,/\['draft', 'changes_requested'\]/)
 assert.match(route,/requestedDraftId !== existingDraft\.id/)
 assert.match(route,/status: 'draft'/)
 assert.match(route,/payment_order_id/)
 assert.match(page,/Tuzatish va MP4’ni qayta yuklash/)
 assert.match(page,/Tuzatilgan Reels qayta moderatsiyaga yuborildi\. Qo‘shimcha to‘lov olinmadi\./)
})
test('MP4 upload endpoint accepts customer drafts returned by moderation for correction',()=>{
 assert.match(customerMediaRoute,/\['draft','changes_requested','pending_review'\]/)
 assert.match(customerMediaRoute,/status: 'pending_review'/)
})

test('customer MP4 uses signed direct-to-Storage upload instead of sending the video through Vercel',()=>{
 assert.match(customerMediaRoute,/createSignedUploadUrl\(path, \{ upsert: true \}\)/)
 assert.match(customerMediaRoute,/action === 'prepare'/)
 assert.match(customerMediaRoute,/const expectedBytes = Number\(body\.bytes\)/)
 assert.match(customerMediaRoute,/storage\.from\(BUCKET\)\.list\(folder/)
 assert.doesNotMatch(customerMediaRoute,/request\.formData\(\)/)
 assert.match(page,/action:'prepare'/)
 assert.match(page,/uploadToSignedUrl\(initData\.path,initData\.token,blob/)
 assert.match(page,/action:'confirm'/)
 assert.doesNotMatch(page,/new FormData\(\)/)
})

test('signed MP4 upload uses the Supabase SDK so required authorization headers are attached',()=>{
 assert.match(page,/createClient\(\)/)
 assert.match(page,/uploadToSignedUrl\(initData\.path,initData\.token,blob/)
 assert.doesNotMatch(page,/fetch\(initData\.signedUrl/)
})
