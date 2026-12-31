import { NextRequest, NextResponse } from 'next/server'
import { requireSuperAdmin, serviceClient } from '@/utils/admin/auth'
import { diagnoseMetaAssets } from '@/lib/meta/instagram-ads'
import { preparePausedInstagramAd } from '@/lib/meta/instagram-campaigns'

export const dynamic = 'force-dynamic'
export const revalidate = 0

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { admin, error } = await requireSuperAdmin()
  if (error || !admin) return NextResponse.json({ error }, { status: error === 'Unauthorized' ? 401 : 403 })

  const { id } = await params
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
    return NextResponse.json({ error: 'INVALID_CAMPAIGN_ID' }, { status: 400 })
  }

  const body = await request.json().catch(() => ({}))
  const action = body?.action
  if (action !== 'approve' && action !== 'prepare') {
    return NextResponse.json({ error: 'INVALID_ACTION' }, { status: 400 })
  }

  const db = serviceClient()
  const { data: campaign, error: campaignError } = await db.from('instagram_ad_campaigns')
    .select('id,order_id,order_item_id,user_id,listing_id,duration_days,status,starts_at,ends_at,meta_campaign_id,meta_adset_id,meta_creative_id,meta_ad_id,attempt_count,instagram_media_id')
    .eq('id', id).maybeSingle()
  if (campaignError) return NextResponse.json({ error: 'CAMPAIGN_LOOKUP_FAILED' }, { status: 500 })
  if (!campaign) return NextResponse.json({ error: 'CAMPAIGN_NOT_FOUND' }, { status: 404 })

  const { data: orderItem, error: orderItemError } = await db.from('monetization_order_items')
    .select('metadata').eq('id', campaign.order_item_id).maybeSingle()
  if (orderItemError || !orderItem) return NextResponse.json({ error: 'CAMPAIGN_ORDER_TARGET_LOOKUP_FAILED' }, { status: 500 })
  const storedTarget = orderItem.metadata?.instagram_targeting || null
  const campaignForMeta = { ...campaign, targeting: storedTarget }

  if (action === 'approve') {
    if (campaign.status !== 'paid_pending_review') return NextResponse.json({ error: 'CAMPAIGN_NOT_AWAITING_REVIEW' }, { status: 409 })
    const { data: order, error: orderError } = await db.from('monetization_orders')
      .select('status').eq('id', campaign.order_id).eq('user_id', campaign.user_id).maybeSingle()
    const { data: listing, error: listingError } = await db.from('listings')
      .select('status,owner_id').eq('id', campaign.listing_id).maybeSingle()
    const { data: pricing, error: pricingError } = await db.from('instagram_promotion_pricing')
      .select('sales_enabled').eq('id', true).maybeSingle()
    if (orderError || listingError || pricingError) return NextResponse.json({ error: 'CAMPAIGN_APPROVAL_CHECK_FAILED' }, { status: 500 })
    if (order?.status !== 'paid') return NextResponse.json({ error: 'PAYMENT_NOT_CONFIRMED' }, { status: 409 })
    if (listing?.owner_id !== campaign.user_id || listing.status !== 'active') return NextResponse.json({ error: 'INSTAGRAM_LISTING_NOT_ELIGIBLE' }, { status: 409 })
    if (!pricing?.sales_enabled || process.env.META_ADS_LIVE_ENABLED !== 'true' || process.env.META_ADS_SCHEDULER_ENABLED !== 'true' || process.env.META_ADS_BILLING_VERIFIED !== 'true') {
      return NextResponse.json({ error: 'INSTAGRAM_ADS_RELEASE_GATE_CLOSED' }, { status: 409 })
    }
    const diagnostics = await diagnoseMetaAssets()
    if (!diagnostics.adAccount.ok || !diagnostics.page.ok || !diagnostics.instagram.ok) {
      return NextResponse.json({ error: 'META_ASSET_PREFLIGHT_FAILED', diagnostics }, { status: 424 })
    }
    const startsAt = new Date(Date.now() + 5 * 60 * 1000)
    const endsAt = new Date(startsAt.getTime() + campaign.duration_days * 24 * 60 * 60 * 1000)
    const { data: updated, error: updateError } = await db.from('instagram_ad_campaigns')
      .update({ status: 'approved_scheduled', starts_at: startsAt.toISOString(), ends_at: endsAt.toISOString(), updated_at: startsAt.toISOString() })
      .eq('id', id).eq('status', 'paid_pending_review').select('id').maybeSingle()
    if (updateError) return NextResponse.json({ error: 'CAMPAIGN_APPROVAL_SAVE_FAILED' }, { status: 500 })
    if (!updated) return NextResponse.json({ error: 'CAMPAIGN_STATE_CHANGED_RELOAD' }, { status: 409 })
    await db.from('instagram_ad_campaign_events').insert({
      campaign_id: id, actor_user_id: admin.user.id, event_type: 'approved',
      details: { starts_at: startsAt.toISOString(), ends_at: endsAt.toISOString(), timezone: 'Asia/Tashkent' },
    })
    return NextResponse.json({ ok: true, status: 'approved_scheduled', startsAt: startsAt.toISOString(), endsAt: endsAt.toISOString() })
  }

  const retryablePartialFailure = campaign.status === 'failed' && Boolean(campaign.meta_campaign_id) && !campaign.meta_ad_id
  if (campaign.status !== 'approved_scheduled' && !retryablePartialFailure) {
    return NextResponse.json({ error: 'CAMPAIGN_NOT_APPROVED_FOR_PREPARATION' }, { status: 409 })
  }
  if (process.env.META_ADS_LIVE_ENABLED !== 'true' || process.env.META_ADS_SCHEDULER_ENABLED !== 'true' || process.env.META_ADS_BILLING_VERIFIED !== 'true') {
    return NextResponse.json({ error: 'INSTAGRAM_ADS_RELEASE_GATE_CLOSED' }, { status: 409 })
  }

  const { data: claimed, error: claimError } = await db.from('instagram_ad_campaigns')
    .update({ status: 'preparing', attempt_count: Number((campaign as any).attempt_count || 0) + 1, last_error: null, updated_at: new Date().toISOString() })
    .eq('id', id).eq('status', campaign.status).select('id').maybeSingle()
  if (claimError) return NextResponse.json({ error: 'CAMPAIGN_PREPARATION_CLAIM_FAILED' }, { status: 500 })
  if (!claimed) return NextResponse.json({ error: 'CAMPAIGN_ALREADY_CLAIMED' }, { status: 409 })

  try {
    const result = await preparePausedInstagramAd(db, campaignForMeta)
    await db.from('instagram_ad_campaign_events').insert({
      campaign_id: id, actor_user_id: admin.user.id, event_type: 'prepared_paused',
      details: { meta_ad_id: result.metaAdId, starts_at: result.startsAt, ends_at: result.endsAt },
    })
    return NextResponse.json({ ok: true, ...result })
  } catch (e) {
    const message = e instanceof Error ? e.message : 'INSTAGRAM_PREPARATION_FAILED'
    await db.from('instagram_ad_campaigns').update({
      status: 'failed', last_error: message.slice(0, 500), lease_until: null, updated_at: new Date().toISOString(),
    }).eq('id', id).eq('status', 'preparing')
    await db.from('instagram_ad_campaign_events').insert({
      campaign_id: id, actor_user_id: admin.user.id, event_type: 'preparation_failed',
      details: { error: message.slice(0, 500) },
    })
    console.error('[admin/instagram-promotions] paused preparation failed', { campaignId: id, error: message })
    return NextResponse.json({ error: 'INSTAGRAM_PREPARATION_FAILED', detail: message }, { status: 424 })
  }
}
