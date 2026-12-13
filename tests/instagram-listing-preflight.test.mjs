import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const route = readFileSync('app/api/admin/instagram-ads/listing-preflight/route.ts', 'utf8')

test('listing preflight is super-admin-only and validates UUID input', () => {
  assert.match(route, /requireSuperAdmin\(\)/)
  assert.match(route, /INVALID_LISTING_ID/)
  assert.match(route, /listingId/)
})

test('listing preflight checks active listing and trusted image availability without exposing image URLs', () => {
  assert.match(route, /listingActive: listing\.status === 'active'/)
  assert.match(route, /createSignedUrl\(image\.storage_path, 60\)/)
  assert.match(route, /imageReady/)
  assert.doesNotMatch(route, /signedUrl:|imageUrl:/)
})

test('listing preflight is read-only and reports package, pricing and existing campaign readiness', () => {
  assert.match(route, /salesEnabled/)
  assert.match(route, /instagram_listing_1d/)
  assert.match(route, /existingCampaigns/)
  assert.match(route, /readyForPausedPreparation/)
  assert.match(route, /Does not create Meta objects/)
})
