import { NextResponse } from 'next/server'
import { cookies } from 'next/headers'
import { serviceClient } from '@/utils/admin/auth'
import { ACCOUNT_SESSION_COOKIE, readAccountSession } from '@/utils/auth/account-session'

export const dynamic = 'force-dynamic'
export const revalidate = 0

export async function GET(request: Request) {
  const cookieStore = await cookies()
  const userId = readAccountSession(cookieStore.get(ACCOUNT_SESSION_COOKIE)?.value)
  if (!userId) return NextResponse.json({ error: 'AUTH_REQUIRED' }, { status: 401 })

  const listingId = new URL(request.url).searchParams.get('listingId')
  const db = serviceClient()
  let campaignQuery = db.from('instagram_ad_campaigns')
    .select('id,listing_id,status,starts_at,ends_at,created_at')
    .eq('user_id', userId)
  if (listingId) campaignQuery = campaignQuery.eq('listing_id', listingId)
  const { data: campaigns, error } = await campaignQuery.order('created_at', { ascending: false }).limit(100)
  if (error) return NextResponse.json({ error: 'INSTAGRAM_CAMPAIGNS_LOOKUP_FAILED' }, { status: 500 })
  const ids = (campaigns || []).map(campaign => campaign.id)
  if (!ids.length) return NextResponse.json({ campaigns: [] }, { headers: { 'Cache-Control': 'private, no-store' } })

  const { data: insights, error: insightsError } = await db.from('instagram_ad_insights')
    .select('campaign_id,date_start,date_stop,impressions,reach,clicks,spend,actions,synced_at')
    .in('campaign_id', ids)
    .order('date_start', { ascending: false })
  if (insightsError) return NextResponse.json({ error: 'INSTAGRAM_INSIGHTS_LOOKUP_FAILED' }, { status: 500 })

  const grouped = new Map<string, any[]>()
  for (const row of insights || []) {
    const rows = grouped.get(row.campaign_id) || []
    rows.push(row)
    grouped.set(row.campaign_id, rows)
  }
  return NextResponse.json({
    campaigns: (campaigns || []).map(campaign => ({
      ...campaign,
      metaInsights: grouped.get(campaign.id) || [],
      metricsSource: 'Meta Ads Insights',
    })),
  }, { headers: { 'Cache-Control': 'private, no-store, max-age=0' } })
}
