import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const cron = readFileSync('app/api/cron/telegram-campaigns/route.ts', 'utf8')

test('paid channel listing rebuilds the album from every ordered listing image', () => {
  assert.match(cron, /from\('listing_images'\)/)
  assert.match(cron, /\.eq\('listing_id', item\.listing_id\)/)
  assert.match(cron, /\.order\('sort_order', \{ ascending: true \}\)/)
  assert.match(cron, /map\(\(image: any\) => '\/api\/listing-images\/' \+ image\.id\)/)
  assert.match(cron, /media_urls: mediaUrls/)
  assert.match(cron, /media_url: mediaUrls\[0\]/)
  assert.match(cron, /mediaUrls\.length > 1/)
  assert.match(cron, /sendMediaGroup/)
})

test('a previous single-photo post is deleted only after replacement album succeeds', () => {
  const query = cron.indexOf(".select('id,telegram_message_id')")
  const send = cron.indexOf('const result = await sendCampaignMessage(chatId, context.campaign, db)')
  const remove = cron.indexOf("telegram('deleteMessage'")
  const save = cron.indexOf(".from('telegram_broadcast_deliveries').insert({", send)
  assert.ok(query >= 0, 'previous sent delivery is loaded')
  assert.ok(send > query, 'replacement album is sent after loading previous message')
  assert.ok(remove > send, 'old post is deleted only after successful replacement')
  assert.ok(save > remove, 'new delivery record is stored after replacement')
  assert.match(cron, /previous post cleanup failed/)
  assert.match(cron, /campaign\.monetization_order_item_id/)
})

test('non-paid campaigns keep their existing media behavior', () => {
  assert.match(cron, /if \(campaign\.destination !== 'channel' \|\| !campaign\.monetization_order_item_id\) return/)
  assert.match(cron, /const rawMediaUrls = Array\.isArray\(campaign\.media_urls\)/)
})
