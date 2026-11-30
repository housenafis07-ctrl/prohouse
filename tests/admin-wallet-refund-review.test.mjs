import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8')
const route = read('../app/api/admin/wallet-refund-review/route.ts')
const page = read('../app/admin/wallet-refund-review/page.tsx')
const home = read('../app/admin/AdminHomeClient.tsx')

test('refund review queue is restricted to super admins and reads only refund_review records', () => {
  assert.match(route, /requireSuperAdmin\(\)/)
  assert.match(route, /\.eq\('status', 'refund_review'\)/)
  assert.match(route, /\.limit\(200\)/)
  assert.match(route, /serviceClient\(\)/)
})

test('refund review page shows payment and account audit details without changing money or status', () => {
  for (const field of ['provider_payment_id', 'cancel_reason', 'cancel_time', 'amount_uzs', 'user_id', 'wallet_id', 'updated_at']) assert.match(route, new RegExp(field))
  assert.match(page, /REFUND_REVIEW/)
  assert.match(page, /faqat nazorat ro‘yxati/)
  assert.doesNotMatch(page, /method:\s*['"]PATCH|method:\s*['"]POST/)
})

test('super admin home links to the refund review queue', () => {
  assert.match(home, /admin\/wallet-refund-review/)
})
