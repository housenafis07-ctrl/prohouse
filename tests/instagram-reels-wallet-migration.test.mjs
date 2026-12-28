import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const migration = readFileSync('supabase/migrations/20261228182000_fix_organic_reels_wallet_and_entitlement.sql', 'utf8')

test('wallet payment allowlist accepts organic Reels and keeps unrelated products blocked', () => {
  assert.match(migration, /product_code <> 'instagram_reels_single'/)
  assert.match(migration, /INSTAGRAM_REELS_WALLET_ALLOWLIST_PATCH_FAILED/)
  assert.match(migration, /Monetizatsiya: Instagram organik Reels/)
})

test('organic Reels content entitlement does not expire after one day', () => {
  assert.match(migration, /p\.product_type in \('extra_listing','content'\) then null/)
  assert.match(migration, /INSTAGRAM_CONTENT_ENTITLEMENT_PATCH_FAILED/)
})
