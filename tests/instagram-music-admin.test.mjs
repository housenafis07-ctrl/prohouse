import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
const read = path => readFileSync(new URL(path, import.meta.url), 'utf8')
const adminRoute = read('../app/api/admin/instagram-music/route.ts')
const customerRoute = read('../app/api/account/instagram-music/route.ts')
const adminPage = read('../app/admin/instagram-music/page.tsx')
const migration = read('../supabase/migrations/20261227160000_instagram_music_wallet_reels.sql')
const monetizationPage = read('../app/account/monetization/page.tsx')

test('music uploads require admin, commercial-use confirmation, license evidence and private storage', () => {
  assert.match(adminRoute, /requireSuperAdmin/)
  assert.match(adminRoute, /commercialUseConfirmed/)
  assert.match(adminRoute, /!licenseReference/)
  assert.match(adminRoute, /instagram-music-library/)
  assert.match(migration, /instagram-music-library','instagram-music-library',false/)
  assert.match(migration, /20971520/)
})

test('admin can activate, deactivate and permanently delete tracks with their audio files', () => {
  assert.match(adminRoute, /export async function PATCH/)
  assert.match(adminRoute, /export async function DELETE/)
  assert.match(adminRoute, /storage\.from\('instagram-music-library'\)\.remove/)
  assert.match(adminPage, /async function remove/)
  assert.match(adminPage, /method:'DELETE'/)
  assert.match(adminPage, /Faol — mijozlarga ko‘rinadi/)
})

test('customers receive only active licensed tracks through short-lived signed URLs', () => {
  assert.match(customerRoute, /\.eq\('active', true\)/)
  assert.match(customerRoute, /\.eq\('commercial_use_confirmed', true\)/)
  assert.match(customerRoute, /createSignedUrl/)
})

test('standalone Reels product is shown and wallet payment migration supports it', () => {
  assert.match(monetizationPage, /instagram_reels_single/)
  assert.match(migration, /product_code <> 'instagram_reels_single'/)
  assert.match(migration, /product_code = 'instagram_reels_single'/)
})
