import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const client = readFileSync('lib/meta/instagram-ads.ts', 'utf8')
const route = readFileSync('app/api/admin/meta-instagram/diagnostics/route.ts', 'utf8')

test('Meta diagnostics are server-only and never return access tokens', () => {
  assert.match(client, /import 'server-only'/)
  assert.match(client, /META_SYSTEM_USER_ACCESS_TOKEN/)
  assert.doesNotMatch(client, /accessToken:\s*token|token:\s*token/)
  assert.match(client, /url\.searchParams\.set\('access_token', token\)/)
  assert.match(client, /cache: 'no-store'/)
})

test('Meta diagnostics are read-only and require superadmin authorization', () => {
  assert.match(client, /method: 'GET'/)
  assert.doesNotMatch(client, /method:\s*'POST'/)
  assert.match(route, /requireSuperAdmin\(\)/)
  assert.match(route, /Cache-Control/)
})

test('Meta preflight reports account restrictions and Page discovery without treating billing as verified', () => {
  assert.match(client, /account_status,disable_reason/)
  assert.match(client, /META_ADS_BILLING_VERIFIED/)
  assert.match(client, /manualVerificationRequired: !operatorVerified/)
  assert.match(client, /operatorVerified/)
  assert.match(client, /discoverMetaPages/)
  assert.match(client, /discoverMetaPermissions/)
  assert.ok(client.includes('me/permissions'))
  assert.ok(client.includes('me/accounts'))
  assert.match(route, /customerPageConnectionRequired: false/)
  assert.match(route, /permissionDiscovery/)
})
