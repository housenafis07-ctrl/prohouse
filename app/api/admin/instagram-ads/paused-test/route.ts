import { randomUUID } from 'node:crypto'
import { NextRequest, NextResponse } from 'next/server'
import { requireSuperAdmin, serviceClient } from '@/utils/admin/auth'
import { getPreviewDatabaseSafetyError, previewDatabaseSafetyResponse } from '@/lib/meta/preview-database-safety'
import { diagnoseMetaAssets, discoverMetaPermissions } from '@/lib/meta/instagram-ads'
import { preparePausedInstagramAd } from '@/lib/meta/instagram-campaigns'

export const dynamic = 'force-dynamic'
export const revalidate = 0

const REQUIRED_PERMISSIONS = ['ads_management', 'ads_read', 'business_management', 'instagram_basic']
// Owner-approved existing Reel for the isolated one-off PAUSED ad test.
const TEST_INSTAGRAM_MEDIA_ID = '18103656305654200'

export async function POST(request: NextRequest) {
  const { admin, error } = await requireSuperAdmin()
  const databaseSafetyError = getPreviewDatabaseSafetyError()
  if (databaseSafetyError) return NextResponse.json(previewDatabaseSafetyResponse(databaseSafetyError), { status: 503, headers: { 'Cache-Control': 'no-store' } })
  if (error || !admin) return NextResponse.json({ error }, { status: error === 'Unauthorized' ? 401 : 403 })

  const body = await request.json().catch(() => ({}))
  const listingId = String(body?.listingId || '').trim()
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(listingId)) {
    return NextResponse.json({ error: 'INVALID_LISTING_ID' }, { status: 400 })
  }

  // This endpoint is an isolated administrator test path. It never approves
  // a customer order, enables sales, schedules activation, or calls ACTIVE.
  const db = serviceClient()
  const [{ data: listing, error: listingError }, { data: pricing, error: pricingError }] = await Promise.all([
    db.from('listings').select('id,owner_id,status').eq('id', listingId).maybeSingle(),
    db.from('instagram_promotion_pricing').select('daily_budget_usd').eq('id', true).maybeSingle(),
  ])
  if (listingError || pricingError) return NextResponse.json({ error: 'PAUSED_TEST_PREFLIGHT_LOOKUP_FAILED' }, { status: 500 })
  if (!listing) return NextResponse.json({ error: 'LISTING_NOT_FOUND' }, { status: 404 })
  if (listing.status !== 'active' || !listing.owner_id) return NextResponse.json({ error: 'INSTAGRAM_LISTING_NOT_ELIGIBLE' }, { status: 409 })
  if (!pricing || Number(pricing.daily_budget_usd) < 2.5) return NextResponse.json({ error: 'INSTAGRAM_META_BUDGET_BELOW_MINIMUM' }, { status: 409 })

  const [assets, permissionResult] = await Promise.all([diagnoseMetaAssets(), discoverMetaPermissions()])
  if (!assets.adAccount.ok || !assets.page.ok || !assets.instagram.ok) {
    return NextResponse.json({ error: 'META_ASSET_PREFLIGHT_FAILED', assets }, { status: 424 })
  }
  if (assets.adAccount.currency !== 'USD' || assets.adAccount.timezone_name !== 'Asia/Tashkent') {
    return NextResponse.json({ error: 'META_AD_ACCOUNT_CURRENCY_OR_TIMEZONE_MISMATCH' }, { status: 409 })
  }
  if (!permissionResult.ok) return NextResponse.json({ error: 'META_PERMISSION_PREFLIGHT_FAILED', detail: permissionResult.error }, { status: 424 })
  const granted = new Set(permissionResult.permissions.filter(item => item.status === 'granted').map(item => item.permission))
  const missingPermissions = REQUIRED_PERMISSIONS.filter(permission => !granted.has(permission))
  if (missingPermissions.length) return NextResponse.json({ error: 'META_REQUIRED_PERMISSIONS_MISSING', missingPermissions }, { status: 424 })

  const { data: previous, error: previousError } = await db.from('instagram_ad_test_runs')
    .select('id,user_id,listing_id,duration_days,status,starts_at,ends_at,meta_campaign_id,meta_adset_id,meta_creative_id,meta_ad_id,attempt_count')
    .eq('listing_id', listingId).order('created_at', { ascending: false }).limit(1).maybeSingle()
  if (previousError) return NextResponse.json({ error: 'PAUSED_TEST_HISTORY_LOOKUP_FAILED' }, { status: 500 })
  if (previous?.status === 'prepared_paused') {
    return NextResponse.json({ ok: true, reused: true, status: previous.status, testRunId: previous.id, metaAdId: previous.meta_ad_id })
  }
  if (previous?.status === 'preparing') return NextResponse.json({ error: 'PAUSED_TEST_ALREADY_RUNNING' }, { status: 409 })

  const startsAt = new Date(Date.now() + 5 * 60 * 1000)
  const endsAt = new Date(startsAt.getTime() + 24 * 60 * 60 * 1000)
  let testRun = previous
  if (previous?.status === 'failed') {
    const { data: retried, error: retryError } = await db.from('instagram_ad_test_runs')
      .update({ status: 'preparing', starts_at: startsAt.toISOString(), ends_at: endsAt.toISOString(), attempt_count: Number(previous.attempt_count || 0) + 1, last_error: null, updated_at: new Date().toISOString() })
      .eq('id', previous.id).eq('status', 'failed')
      .select('id,user_id,listing_id,duration_days,status,starts_at,ends_at,meta_campaign_id,meta_adset_id,meta_creative_id,meta_ad_id,attempt_count').maybeSingle()
    if (retryError || !retried) return NextResponse.json({ error: 'PAUSED_TEST_RETRY_CLAIM_FAILED' }, { status: 409 })
    testRun = retried
  } else {
    const { data: created, error: createError } = await db.from('instagram_ad_test_runs').insert({
      listing_id: listingId,
      user_id: listing.owner_id,
      admin_user_id: admin.user.id,
      duration_days: 1,
      status: 'preparing',
      starts_at: startsAt.toISOString(),
      ends_at: endsAt.toISOString(),
      idempotency_key: randomUUID(),
    }).select('id,user_id,listing_id,duration_days,status,starts_at,ends_at,meta_campaign_id,meta_adset_id,meta_creative_id,meta_ad_id,attempt_count').single()
    if (createError || !created) return NextResponse.json({ error: 'PAUSED_TEST_CREATE_FAILED' }, { status: 500 })
    testRun = created
  }

  try {
    const result = await preparePausedInstagramAd(db, {
      id: testRun.id,
      order_id: '',
      user_id: testRun.user_id,
      listing_id: testRun.listing_id,
      instagram_media_id: TEST_INSTAGRAM_MEDIA_ID,
      duration_days: testRun.duration_days,
      starts_at: testRun.starts_at,
      ends_at: testRun.ends_at,
      meta_campaign_id: testRun.meta_campaign_id,
      meta_adset_id: testRun.meta_adset_id,
      meta_creative_id: testRun.meta_creative_id,
      meta_ad_id: testRun.meta_ad_id,
    }, { table: 'instagram_ad_test_runs', allowSalesDisabled: true })
    return NextResponse.json({ ok: true, reused: false, testRunId: testRun.id, ...result })
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : 'INSTAGRAM_PAUSED_TEST_FAILED'
    await db.from('instagram_ad_test_runs').update({
      status: 'failed',
      last_error: message.slice(0, 500),
      updated_at: new Date().toISOString(),
    }).eq('id', testRun.id).eq('status', 'preparing')
    console.error('[instagram paused test] preparation failed', { testRunId: testRun.id, error: message })
    return NextResponse.json({ error: 'INSTAGRAM_PAUSED_TEST_FAILED', detail: message }, { status: 424 })
  }
}
