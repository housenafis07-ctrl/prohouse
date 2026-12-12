import 'server-only'

type InsightRow = {
  date_start?: string
  date_stop?: string
  impressions?: string | number
  reach?: string | number
  clicks?: string | number
  spend?: string | number
  actions?: Array<{ action_type?: string; value?: string | number }>
}

function graphVersion() {
  return process.env.META_GRAPH_API_VERSION?.trim() || 'v27.0'
}

export async function syncInstagramAdInsights(db: any, campaign: {
  id: string
  meta_ad_id: string
}, days = 30) {
  const token = process.env.META_SYSTEM_USER_ACCESS_TOKEN?.trim()
  if (!token) throw new Error('META_CONFIGURATION_INCOMPLETE')
  if (!campaign.meta_ad_id) throw new Error('META_AD_ID_MISSING')

  const safeDays = Math.max(1, Math.min(90, Math.trunc(days)))
  const until = new Date()
  until.setUTCDate(until.getUTCDate() - 1)
  const since = new Date(until)
  since.setUTCDate(since.getUTCDate() - safeDays + 1)
  const isoDate = (value: Date) => value.toISOString().slice(0, 10)

  const url = new URL(`https://graph.facebook.com/${graphVersion()}/${encodeURIComponent(campaign.meta_ad_id)}/insights`)
  url.searchParams.set('fields', 'date_start,date_stop,impressions,reach,clicks,spend,actions')
  url.searchParams.set('time_range', JSON.stringify({ since: isoDate(since), until: isoDate(until) }))
  url.searchParams.set('time_increment', '1')
  url.searchParams.set('limit', '100')
  url.searchParams.set('access_token', token)

  let nextUrl: string | null = url.toString()
  let saved = 0
  while (nextUrl) {
    const response = await fetch(nextUrl, {
      method: 'GET',
      cache: 'no-store',
      signal: AbortSignal.timeout(20_000),
    })
    const payload = await response.json().catch(() => ({}))
    if (!response.ok || payload?.error) {
      const code = Number(payload?.error?.code) || 'API'
      const message = String(payload?.error?.message || 'Meta Insights request failed').slice(0, 220)
      throw new Error(`META_INSIGHTS_${code}: ${message}`)
    }

    const rows = Array.isArray(payload?.data) ? payload.data as InsightRow[] : []
    for (const row of rows) {
      if (!row.date_start || !row.date_stop) continue
      const values = {
        campaign_id: campaign.id,
        date_start: row.date_start,
        date_stop: row.date_stop,
        impressions: Math.max(0, Math.trunc(Number(row.impressions) || 0)),
        reach: Math.max(0, Math.trunc(Number(row.reach) || 0)),
        clicks: Math.max(0, Math.trunc(Number(row.clicks) || 0)),
        spend: Math.max(0, Number(row.spend) || 0),
        actions: Array.isArray(row.actions) ? row.actions : [],
        synced_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      }
      const { error } = await db.from('instagram_ad_insights')
        .upsert(values, { onConflict: 'campaign_id,date_start,date_stop' })
      if (error) throw new Error('INSTAGRAM_INSIGHTS_PERSIST_FAILED')
      saved += 1
    }
    const next = typeof payload?.paging?.next === 'string' ? payload.paging.next : ''
    nextUrl = next || null
  }

  return { saved, since: isoDate(since), until: isoDate(until) }
}
