import { NextResponse } from 'next/server'
import { serviceClient } from '@/utils/admin/auth'
import { setMetaAdStatus, syncMetaAdInsights } from '@/lib/meta/instagram-campaigns'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

function authorized(request: Request) {
  const secret = process.env.CRON_SECRET
  return Boolean(secret) && request.headers.get('authorization') === `Bearer ${secret}`
}

async function dispatch(request: Request) {
  if (!authorized(request)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (process.env.META_ADS_LIVE_ENABLED !== 'true' || process.env.META_ADS_SCHEDULER_ENABLED !== 'true' || process.env.META_ADS_BILLING_VERIFIED !== 'true') {
    return NextResponse.json({ ok: true, skipped: true, reason: 'META_ADS_RELEASE_GATE_CLOSED' })
  }

  const db = serviceClient()
  const { data: jobs, error } = await db.rpc('claim_due_instagram_campaign_actions', { p_limit: 10 })
  if (error) {
    console.error('[instagram campaign cron] claim failed', { code: error.code, message: error.message })
    return NextResponse.json({ error: 'INSTAGRAM_CAMPAIGN_CLAIM_FAILED' }, { status: 500 })
  }

  const results: Array<{ id: string; action: string; status: string }> = []
  for (const job of jobs || []) {
    const targetStatus = job.action === 'activate' ? 'active' : 'completed'
    try {
      if (!job.meta_ad_id) throw new Error('META_AD_ID_MISSING')
      await setMetaAdStatus(String(job.meta_ad_id), job.action === 'activate' ? 'ACTIVE' : 'PAUSED')
      const { error: updateError } = await db.from('instagram_ad_campaigns')
        .update({ status: targetStatus, worker_action: null, lease_until: null, last_error: null, updated_at: new Date().toISOString() })
        .eq('id', job.id)
        .in('status', job.action === 'activate' ? ['activating'] : ['pausing'])
      if (updateError) throw new Error('CAMPAIGN_STATE_UPDATE_FAILED')
      await db.from('instagram_ad_campaign_events').insert({
        campaign_id: job.id,
        event_type: job.action === 'activate' ? 'meta_ad_activated' : 'meta_ad_paused_at_end',
        details: { meta_ad_id: job.meta_ad_id, attempt: job.attempt_count },
      })
      results.push({ id: job.id, action: job.action, status: targetStatus })
    } catch (e) {
      const message = e instanceof Error ? e.message : 'INSTAGRAM_CAMPAIGN_ACTION_FAILED'
      const exhausted = Number(job.attempt_count) >= 8
      const retryStatus = job.action === 'activate' ? 'scheduled' : 'active'
      await db.from('instagram_ad_campaigns').update({
        status: exhausted ? 'failed' : retryStatus,
        worker_action: null,
        lease_until: null,
        last_error: message.slice(0, 500),
        updated_at: new Date().toISOString(),
      }).eq('id', job.id).in('status', ['activating', 'pausing'])
      await db.from('instagram_ad_campaign_events').insert({
        campaign_id: job.id,
        event_type: exhausted ? 'scheduler_action_exhausted' : 'scheduler_action_retry',
        details: { action: job.action, attempt: job.attempt_count, error: message.slice(0, 500) },
      })
      console.error('[instagram campaign cron] action failed', { campaignId: job.id, action: job.action, attempt: job.attempt_count, error: message })
      results.push({ id: job.id, action: job.action, status: exhausted ? 'failed' : 'retry' })
    }
  }

  // Refresh active/completed campaign insights at most every six hours.
  // This runs on the existing external scheduler; no additional Vercel cron is created.
  const insightsCutoff = new Date(Date.now() - 6 * 60 * 60 * 1000).toISOString()
  const { data: insightsDue, error: insightsLookupError } = await db.from('instagram_ad_campaigns')
    .select('id,meta_ad_id')
    .in('status', ['active', 'completed'])
    .not('meta_ad_id', 'is', null)
    .or(`insights_synced_at.is.null,insights_synced_at.lt.${insightsCutoff}`)
    .order('insights_synced_at', { ascending: true, nullsFirst: true })
    .limit(10)
  const insightResults: Array<{ id: string; status: string }> = []
  if (insightsLookupError) {
    console.error('[instagram campaign cron] insights lookup failed', { code: insightsLookupError.code })
  } else {
    for (const campaign of insightsDue || []) {
      try {
        await syncMetaAdInsights(db, { id: campaign.id, meta_ad_id: String(campaign.meta_ad_id) })
        insightResults.push({ id: campaign.id, status: 'synced' })
      } catch (e) {
        const message = e instanceof Error ? e.message.slice(0, 300) : 'META_INSIGHTS_SYNC_FAILED'
        await db.from('instagram_ad_campaigns').update({ insights_error: message }).eq('id', campaign.id)
        insightResults.push({ id: campaign.id, status: 'retry' })
        console.error('[instagram campaign cron] insights sync failed', { campaignId: campaign.id, error: message })
      }
    }
  }

  return NextResponse.json({ ok: true, claimed: (jobs || []).length, results, insights: insightResults })
}

export async function GET(request: Request) { return dispatch(request) }
export async function POST(request: Request) { return dispatch(request) }
