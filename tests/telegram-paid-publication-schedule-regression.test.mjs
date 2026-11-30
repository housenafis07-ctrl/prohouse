import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const migration = readFileSync('supabase/migrations/20261130170000_fix_paid_telegram_publication_schedule.sql', 'utf8')
const cron = readFileSync('app/api/cron/telegram-campaigns/route.ts', 'utf8')
const scheduler = readFileSync('supabase/migrations/20261111190000_add_telegram_campaign_scheduling.sql', 'utf8')

test('paid Telegram campaign keeps the publication time selected on the order item', () => {
  assert.match(migration, /select id, listing_id, unit_price_uzs, metadata/)
  assert.match(migration, /nullif\(v_item\.metadata->>'scheduled_at', ''\)::timestamptz/)
  assert.match(migration, /nullif\(v_item\.metadata->>'scheduled_timezone', ''\)/)
  assert.doesNotMatch(migration, /scheduled_at,[\s\S]{0,500}?case when v_listing\.status = 'active' then now\(\)/)
})

test('campaign cron only claims queued campaigns once their scheduled time arrives', () => {
  assert.match(scheduler, /scheduled_at <= clock_timestamp\(\)/)
  assert.match(scheduler, /for update skip locked/i)
  assert.match(cron, /claim_due_telegram_broadcast_campaigns/)
})
