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
  assert.match(route, /allPackagesActive/)
  assert.match(route, /checks\.salesEnabled/)
  assert.match(route, /Does not create Meta objects/)
})

test('admin Preview exposes the selected listing preflight action and readiness result', () => {
  const page = readFileSync('app/admin/instagram-promotions/page.tsx', 'utf8')
  assert.match(page, /9288622c-26c8-4e84-9aaa-597b7aeb88a8/)
  assert.match(page, /listing-preflight\?listingId=/)
  assert.match(page, /E’lonni tekshirish/)
  assert.match(page, /readyForPausedPreparation/)
})

test('missing campaign lifecycle migration is reported as a specific readiness blocker', () => {
  assert.match(route, /isMissingCampaignSchema/)
  assert.match(route, /INSTAGRAM_CAMPAIGN_SCHEMA_NOT_APPLIED/)
  assert.match(route, /campaignSchemaReady/)
  assert.match(route, /INSTAGRAM_CAMPAIGN_LOOKUP_FAILED/)
  const page = readFileSync('app/admin/instagram-promotions/page.tsx', 'utf8')
  assert.match(page, /Ma’lumotlar bazasi migratsiyasi yetishmayapti/)
})

test('PAUSED test readiness does not depend on public sales being enabled', () => {
  const pausedLine = route.split('\n').find(line => line.includes('readyForPausedPreparation:'))
  const salesLine = route.split('\n').find(line => line.includes('readyForPublicSales:'))
  assert.ok(pausedLine)
  assert.ok(salesLine)
  assert.doesNotMatch(pausedLine, /salesEnabled|allPackagesActive|allPackagesPresent/)
  assert.match(pausedLine, /campaignSchemaReady/)
  assert.match(salesLine, /salesEnabled/)
  assert.match(salesLine, /allPackagesActive/)
  const page = readFileSync('app/admin/instagram-promotions/page.tsx', 'utf8')
  assert.match(page, /readyForPublicSales/)
  assert.match(page, /PAUSED sinov reklamasini tayyorlash/)
})
