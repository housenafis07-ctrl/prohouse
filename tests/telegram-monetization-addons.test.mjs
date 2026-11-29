import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const migration = readFileSync('supabase/migrations/20261130100000_seed_telegram_channel_addons.sql', 'utf8')

test('Telegram add-on catalog seeds the four proposed offers as disabled', () => {
  for (const code of [
    'telegram_channel_pin_24h',
    'telegram_channel_repost_7d',
    'telegram_channel_3pack',
    'telegram_top_bundle',
  ]) assert.match(migration, new RegExp(code))
  assert.match(migration, /30000/)
  assert.match(migration, /39000/)
  assert.match(migration, /149000/)
  assert.match(migration, /99000/)
  assert.match(migration, /'advertising','all'/)
  assert.match(migration, /on conflict \(code\) do nothing/)
  assert.match(migration, /'telegram_channel_pin_24h'[\s\S]*?false/)
  assert.match(migration, /'telegram_channel_repost_7d'[\s\S]*?false/)
  assert.match(migration, /'telegram_channel_3pack'[\s\S]*?false/)
  assert.match(migration, /'telegram_top_bundle'[\s\S]*?false/)
})

test('Telegram add-ons declare fulfillment requirements and do not silently overwrite existing catalog settings', () => {
  assert.match(migration, /requires_product/)
  assert.match(migration, /pin_for_24h/)
  assert.match(migration, /repost_after_7d/)
  assert.match(migration, /three_publications/)
  assert.match(migration, /telegram_and_site_top/)
  assert.match(migration, /on conflict \(code\) do nothing/)
})
