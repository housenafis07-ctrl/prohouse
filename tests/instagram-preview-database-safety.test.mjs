import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const guard = readFileSync('lib/meta/preview-database-safety.ts', 'utf8')
const studio = readFileSync('app/api/admin/instagram-content-studio/route.ts', 'utf8')
const paused = readFileSync('app/api/admin/instagram-ads/paused-test/route.ts', 'utf8')

test('Preview database safety guard blocks the known Production Supabase project', () => {
  assert.match(guard, /VERCEL_ENV !== 'preview'/)
  assert.match(guard, /xuguacjgfvpufeqjxcyb/)
  assert.match(guard, /PREVIEW_DATABASE_IS_PRODUCTION/)
})

test('all Instagram Studio methods fail closed before touching Supabase in unsafe Preview', () => {
  assert.equal((studio.match(/getPreviewDatabaseSafetyError\(\)/g) || []).length, 3)
  assert.match(studio, /status: 503/)
})

test('PAUSED Meta preparation fails closed before reading or writing the database in unsafe Preview', () => {
  assert.match(paused, /getPreviewDatabaseSafetyError\(\)/)
  assert.match(paused, /status: 503/)
  assert.ok(paused.indexOf('getPreviewDatabaseSafetyError()') < paused.indexOf('const db = serviceClient()'))
})
