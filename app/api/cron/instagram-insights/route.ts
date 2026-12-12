import { NextResponse } from 'next/server'
import { serviceClient } from '@/utils/admin/auth'
import { syncInstagramAdInsights } from '@/lib/meta/instagram-insights'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

function authorized(request: Request) {
  const secret = process.env.CRON_SECRET
  return Boolean(secret) && request.headers.get('authorization') === `Bearer ${secret}`
}

async function dispatch(request: Request) {
  if (!authorized(request)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (process.env.META_ADS_LIVE_ENABLED !== 'true') {
    return NextResponse.json({ ok: true, skipped: true, reason: 'META_ADS_RELEASE_GATE_CLOSED' })
  }

  const db = serviceClient()
  const { data: campaigns, error } = await db.from('instagram_ad_campaigns')
    .select('id,meta_ad_id')
    .not('meta_ad_id', 'is', null)
    .in('status', ['active', 'completed', 'pausing'])
    .order('updated_at', { ascending: false })
    .limit(100)
  if (error) return NextResponse.json({ error: 'INSTAGRAM_INSIGHTS_CAMPAIGN_LOOKUP_FAILED' }, { status: 500 })

  const results: Array<{ campaignId: string; saved?: number; status: 'ok' | 'failed'; error?: string }> = []
  for (const campaign of campaigns || []) {
    try {
      const result = await syncInstagramAdInsights(db, campaign, 30)
      results.push({ campaignId: campaign.id, saved: result.saved, status: 'ok' })
    } catch (error) {
      const message = error instanceof Error ? error.message.slice(0, 220) : 'INSIGHTS_SYNC_FAILED'
      console.error('[instagram insights cron] sync failed', { campaignId: campaign.id, error: message })
      results.push({ campaignId: campaign.id, status: 'failed', error: message })
    }
  }

  return NextResponse.json({
    ok: results.every(result => result.status === 'ok'),
    processed: results.length,
    results,
  })
}

export async function GET(request: Request) { return dispatch(request) }
export async function POST(request: Request) { return dispatch(request) }
