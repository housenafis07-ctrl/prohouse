import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const cron = readFileSync('app/api/cron/telegram-campaigns/route.ts', 'utf8')
const checkout = readFileSync('app/account/monetization/checkout/page.tsx', 'utf8')
const orders = readFileSync('app/api/monetization/orders/route.ts', 'utf8')
const migration = readFileSync('supabase/migrations/20261130160000_fix_telegram_listing_copy_and_add_channel_monetization.sql', 'utf8')

test('paid channel promotions preserve the title and message stored in the campaign', () => {
  assert.doesNotMatch(cron, /preparePaidListingCampaign/)
  assert.doesNotMatch(cron, /formatPaidListingMessage/)
  assert.match(cron, /sendCampaignMessage\(chatId, campaign, db\)/)
  assert.match(cron, /const text = `<b>\\$\\{escapeHtml\\(cleanTelegramText\\(campaign\\.title \\|\\| ''\\)\\)<\\/b>/)
  assert.match(migration, /v_message := concat_ws\(chr\(10\)/)
  assert.match(migration, /v_item\.metadata->>'scheduled_at'/)
})

test('literal backslash-n escapes are normalized to real newlines', () => {
  assert.match(cron, /function cleanTelegramText/)
  assert.ok(cron.includes(".replace(/\\\\r\\\\n|\\\\n|\\\\r/g, '\\n')"))
})

test('database cron claims only campaigns whose selected publication time has arrived', () => {
  assert.match(cron, /claim_due_telegram_broadcast_campaigns/)
  assert.match(migration, /v_item\.metadata->>'scheduled_at'/)
  assert.match(migration, /scheduled_at/)
  assert.match(orders, /scheduled_timezone: 'Asia\/Tashkent'/)
  assert.match(checkout, /\+05:00/)
  assert.doesNotMatch(cron, /scheduledMs > Date\.now\(\)/)
})

test('existing album links and single media group are preserved', () => {
  assert.match(cron, /sendMediaGroup/)
  assert.match(cron, /Xaritada ko‘rish/)
  assert.match(cron, /Batafsil ma’lumot/)
  assert.match(cron, /#listing-location/)
  assert.match(cron, /captionWithLinks/)
  assert.doesNotMatch(cron, /show_caption_above_media: true/)
})
