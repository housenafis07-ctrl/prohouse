import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const cron = readFileSync('app/api/cron/telegram-campaigns/route.ts', 'utf8')

test('Telegram listing album uses campaign media and securely resolves private listing images', () => {
  assert.match(cron, /const rawMediaUrls = Array\.isArray\(campaign\.media_urls\)/)
  assert.match(cron, /const mediaUrls = await Promise\.all\(rawMediaUrls\.map/)
  assert.match(cron, /campaign\.destination === 'channel' && mediaUrls\.length > 1/)
  assert.match(cron, /sendMediaGroup/)
  assert.match(cron, /LISTING_IMAGE_ROUTE_RE/)
  assert.match(cron, /\.from\('listing_images'\)/)
  assert.match(cron, /createSignedUrl\(image\.storage_path, 300\)/)
  assert.match(cron, /\.eq\('status', 'active'\)/)
  assert.match(cron, /signedUrl\.origin !== supabaseOrigin/)
})

test('listing text and links are kept in the album caption below the media', () => {
  assert.match(cron, /captionWithLinks\(text, links\)/)
  assert.match(cron, /index === 0 \? \{ caption, parse_mode: 'HTML' \}/)
  assert.match(cron, /await telegram\('sendMediaGroup'/)
  assert.match(cron, /Xaritada ko‘rish/)
  assert.match(cron, /Batafsil ma’lumot/)
  assert.doesNotMatch(cron, /show_caption_above_media: true/)
})

test('scheduler controls timing without rewriting campaign copy or deleting posts', () => {
  assert.match(cron, /claim_due_telegram_broadcast_campaigns/)
  assert.match(cron, /sendCampaignMessage\(chatId, campaign, db\)/)
  assert.doesNotMatch(cron, /preparePaidListingCampaign/)
  assert.doesNotMatch(cron, /formatPaidListingMessage/)
  assert.doesNotMatch(cron, /telegram\('deleteMessage'/)
})
