import 'server-only'
import { createHmac, timingSafeEqual } from 'node:crypto'

export const INSTAGRAM_ATTRIBUTION_COOKIE = 'rh_instagram_attribution'
const MAX_AGE_SECONDS = 30 * 24 * 60 * 60

function secret() {
  return process.env.INSTAGRAM_ATTRIBUTION_SECRET?.trim() || ''
}

export function signInstagramAttribution(campaignId: string, now = Date.now()) {
  const key = secret()
  if (!key) throw new Error('INSTAGRAM_ATTRIBUTION_SECRET_MISSING')
  const expires = Math.floor(now / 1000) + MAX_AGE_SECONDS
  const payload = `${campaignId}:${expires}`
  const signature = createHmac('sha256', key).update(payload).digest('base64url')
  return { value: `${payload}:${signature}`, maxAge: MAX_AGE_SECONDS }
}

export function verifyInstagramAttribution(value: string | undefined, now = Date.now()) {
  const key = secret()
  if (!key || !value) return null
  const parts = value.split(':')
  if (parts.length !== 3) return null
  const [campaignId, expiresRaw, signature] = parts
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(campaignId)) return null
  const expires = Number(expiresRaw)
  if (!Number.isSafeInteger(expires) || expires <= Math.floor(now / 1000)) return null
  const expected = createHmac('sha256', key).update(`${campaignId}:${expires}`).digest()
  let supplied: Buffer
  try { supplied = Buffer.from(signature, 'base64url') } catch { return null }
  if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) return null
  return { campaignId, expires }
}
