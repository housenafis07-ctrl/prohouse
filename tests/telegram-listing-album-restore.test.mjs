import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const cron = readFileSync('app/api/cron/telegram-campaigns/route.ts', 'utf8')

test('Telegram listing album uses the media array already stored on the paid campaign', () => {
  assert.match(cron, /const rawMediaUrls = Array\.isArray\(campaign\.media_urls\)/)
  assert.match(cron, /const mediaUrls = await Promise\.all\(rawMediaUrls\.map/)
  assert.match(cron, /campaign\.destination === 'channel' && mediaUrls\.length > 1/)
  assert.match(cron, /sendMediaGroup/)
  assert.doesNotMatch(cron, /from\('listing_images'\)/)
})

test('listing text stays below the media and the existing CTA remains separate', () => {
  assert.match(cron, /caption: text\.slice\(0, 1024\)/)
  assert.match(cron, /await telegram\('sendMessage'/)
  assert.match(cron, /E’lonni saytda ko‘rish|Batafsil ma’lumot/)
  assert.doesNotMatch(cron, /show_caption_above_media: true/)
})

test('scheduler controls timing without rewriting campaign copy or deleting posts', () => {
  assert.match(cron, /claim_due_telegram_broadcast_campaigns/)
  assert.match(cron, /sendCampaignMessage\(chatId, campaign, db\)/)
  assert.doesNotMatch(cron, /preparePaidListingCampaign/)
  assert.doesNotMatch(cron, /formatPaidListingMessage/)
  assert.doesNotMatch(cron, /telegram\('deleteMessage'/)
})
