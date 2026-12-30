import { NextResponse } from 'next/server'
import { requireSuperAdmin, serviceClient } from '@/utils/admin/auth'
import { getPreviewDatabaseSafetyError, previewDatabaseSafetyResponse } from '@/lib/meta/preview-database-safety'
import { diagnoseMetaAssets, discoverMetaPermissions } from '@/lib/meta/instagram-ads'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60
export const revalidate = 0

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const VERSION = process.env.META_GRAPH_API_VERSION?.trim() || 'v27.0'

async function graph(path: string, token: string, fields: Record<string,string>) {
  const body = new URLSearchParams({ ...fields, access_token: token })
  const response = await fetch(`https://graph.facebook.com/${VERSION}/${path}`, {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body, cache: 'no-store', signal: AbortSignal.timeout(20000),
  })
  const payload = await response.json().catch(() => ({}))
  if (!response.ok || payload?.error) {
    const error = payload?.error || {}
    throw new Error(`META_REELS_${Number(error.code) || 'API'}: ${String(error.message || 'Instagram publishing failed').slice(0,240)}`)
  }
  return payload
}

export async function POST(request: Request) {
  const { admin, error } = await requireSuperAdmin()
  const safety = getPreviewDatabaseSafetyError()
  if (safety) return NextResponse.json(previewDatabaseSafetyResponse(safety), { status: 503 })
  if (error || !admin) return NextResponse.json({ error }, { status: error === 'Unauthorized' ? 401 : 403 })
  if (process.env.META_INSTAGRAM_PUBLISH_ENABLED !== 'true') {
    return NextResponse.json({ error: 'INSTAGRAM_PUBLISH_RELEASE_GATE_CLOSED' }, { status: 409 })
  }

  const body = await request.json().catch(() => ({}))
  const draftId = String(body?.draftId || '')
  if (!UUID.test(draftId)) return NextResponse.json({ error: 'INVALID_DRAFT_ID' }, { status: 400 })

  const token = process.env.META_SYSTEM_USER_ACCESS_TOKEN?.trim() || ''
  const instagramId = process.env.META_INSTAGRAM_USER_ID?.trim() || ''
  if (!token || !instagramId) return NextResponse.json({ error: 'META_INSTAGRAM_CONFIGURATION_INCOMPLETE' }, { status: 409 })

  const [assets, permissions] = await Promise.all([diagnoseMetaAssets(), discoverMetaPermissions()])
  if (!assets.instagram.ok || assets.instagram.id !== instagramId || assets.instagram.username?.toLowerCase() !== 'royal.houseuz') {
    return NextResponse.json({ error: 'META_INSTAGRAM_ACCOUNT_MISMATCH', expectedUsername: 'royal.houseuz', actualUsername: assets.instagram.username || null }, { status: 424 })
  }
  const granted = new Set(permissions.permissions.filter(item => item.status === 'granted').map(item => item.permission))
  if (!permissions.ok || !granted.has('instagram_content_publish')) {
    return NextResponse.json({ error: 'META_INSTAGRAM_CONTENT_PUBLISH_PERMISSION_MISSING', permission: 'instagram_content_publish' }, { status: 424 })
  }

  const db = serviceClient()
  const { data: draft, error: draftError } = await db.from('instagram_content_drafts')
    .select('id,listing_id,created_by,status,format,media_kind,creative,payment_order_id')
    .eq('id', draftId).maybeSingle()
  if (draftError || !draft) return NextResponse.json({ error: 'INSTAGRAM_DRAFT_NOT_FOUND' }, { status: 404 })
  if (draft.status !== 'approved') return NextResponse.json({ error: 'INSTAGRAM_DRAFT_NOT_APPROVED' }, { status: 409 })
  if (!draft.payment_order_id) return NextResponse.json({ error: 'INSTAGRAM_DRAFT_PAYMENT_REQUIRED' }, { status: 402 })
  const { data: paidOrder, error: paidOrderError } = await db.from('monetization_orders')
    .select('id,status,subtotal_uzs,user_id').eq('id', draft.payment_order_id).maybeSingle()
  const { data: paidItem, error: paidItemError } = paidOrder ? await db.from('monetization_order_items')
    .select('product_code,listing_id,quantity,unit_price_uzs').eq('order_id', paidOrder.id).eq('product_code', 'instagram_reels_single').maybeSingle() : { data: null, error: null }
  const validPaidAmount = !!paidOrder && !!paidItem && Number(paidItem.quantity) === 1 &&
    Number.isSafeInteger(Number(paidItem.unit_price_uzs)) && Number(paidItem.unit_price_uzs) > 0 &&
    Number(paidOrder.subtotal_uzs) === Number(paidItem.unit_price_uzs)
  if (paidOrderError || paidItemError || !paidOrder || paidOrder.status !== 'paid' || paidOrder.user_id !== draft.created_by || !validPaidAmount) {
    return NextResponse.json({ error: 'INSTAGRAM_DRAFT_PAYMENT_NOT_CONFIRMED' }, { status: 402 })
  }
  if (paidItem.listing_id !== draft.listing_id) {
    return NextResponse.json({ error: 'INSTAGRAM_DRAFT_PAYMENT_MISMATCH' }, { status: 409 })
  }
  if (draft.format !== 'reel_storyboard') return NextResponse.json({ error: 'INSTAGRAM_DRAFT_IS_NOT_REEL' }, { status: 409 })

  const { data: listing, error: listingError } = await db.from('listings')
    .select('id,owner_id,status').eq('id', draft.listing_id).maybeSingle()
  if (listingError || !listing || listing.owner_id !== draft.created_by || listing.status !== 'active') {
    return NextResponse.json({ error: 'INSTAGRAM_LISTING_NOT_ELIGIBLE' }, { status: 409 })
  }

  const creative = draft.creative || {}
  const existing = creative.instagramPublication || {}
  if (existing.status === 'published' && existing.mediaId) {
    return NextResponse.json({ ok: true, alreadyPublished: true, mediaId: existing.mediaId, permalink: existing.permalink || null })
  }
  if (existing.status === 'publishing') return NextResponse.json({ error: 'INSTAGRAM_REEL_PUBLISH_IN_PROGRESS' }, { status: 409 })
  const storagePath = typeof creative.renderedVideoPath === 'string' ? creative.renderedVideoPath : ''
  const expectedStoragePath = String(draft.created_by) + '/' + draft.listing_id + '/' + draft.id + '.mp4'
  if (!storagePath || storagePath !== expectedStoragePath) {
    return NextResponse.json({ error: 'INSTAGRAM_REELS_MP4_NOT_FOUND' }, { status: 409 })
  }
  const { data: signed, error: signError } = await db.storage.from('instagram-content').createSignedUrl(storagePath, 24 * 60 * 60)
  if (signError || !signed?.signedUrl) return NextResponse.json({ error: 'INSTAGRAM_REELS_SIGNED_URL_FAILED' }, { status: 503 })

  const caption = [String(creative.caption || '').trim(), ...(Array.isArray(creative.hashtags) ? creative.hashtags.slice(0,5).map((tag: string) => '#' + String(tag).replace(/^#/,'')) : [])].filter(Boolean).join('\n\n').slice(0,2200)
  if (!caption) return NextResponse.json({ error: 'INSTAGRAM_REELS_CAPTION_REQUIRED' }, { status: 400 })

  const { error: claimError } = await db.from('instagram_content_drafts')
    .update({ creative: { ...creative, instagramPublication: { status: 'publishing', startedAt: new Date().toISOString() } }, updated_at: new Date().toISOString() })
    .eq('id', draftId).eq('status', 'approved')
  if (claimError) return NextResponse.json({ error: 'INSTAGRAM_REELS_PUBLISH_CLAIM_FAILED' }, { status: 500 })

  try {
    const container = await graph(`${instagramId}/media`, token, {
      media_type: 'REELS', video_url: signed.signedUrl, caption, share_to_feed: 'true',
    })
    const creationId = String(container.id || '')
    if (!creationId) throw new Error('META_REELS_CONTAINER_ID_MISSING')

    let ready = false
    let lastStatus = ''
    // Meta may need longer than the previous fixed 8 x 3s polling window to
    // finish transcoding a Reels video. Keep the wait bounded below the
    // function's 60s execution limit and leave time for media_publish + save.
    const processingDeadline = Date.now() + 32_000
    while (Date.now() < processingDeadline) {
      const remainingMs = processingDeadline - Date.now()
      const url = new URL(`https://graph.facebook.com/${VERSION}/${creationId}`)
      url.searchParams.set('fields', 'status_code,status')
      url.searchParams.set('access_token', token)
      const response = await fetch(url, {
        cache: 'no-store',
        signal: AbortSignal.timeout(Math.min(8_000, Math.max(1_000, remainingMs))),
      })
      const state = await response.json().catch(() => ({}))
      if (!response.ok || state?.error) {
        const metaError = state?.error || {}
        const code = Number(metaError.code)
        const reason = String(metaError.message || 'Meta container status request failed').slice(0, 180)
        throw new Error(`META_REELS_CONTAINER_STATUS_FAILED:${Number.isFinite(code) && code ? code + ':' : ''}${reason}`)
      }
      lastStatus = String(state.status_code || state.status || '')
      if (lastStatus === 'FINISHED') { ready = true; break }
      if (lastStatus === 'ERROR' || lastStatus === 'EXPIRED') {
        throw new Error('META_REELS_CONTAINER_' + lastStatus)
      }
      const waitMs = Math.min(2500, Math.max(0, processingDeadline - Date.now()))
      if (waitMs > 0) await new Promise(resolve => setTimeout(resolve, waitMs))
    }
    if (!ready) throw new Error('META_REELS_PROCESSING_TIMEOUT:' + (lastStatus || 'UNKNOWN'))

    const published = await graph(`${instagramId}/media_publish`, token, { creation_id: creationId })
    const mediaId = String(published.id || '')
    if (!mediaId) throw new Error('META_REELS_PUBLISHED_MEDIA_ID_MISSING')
    const permalinkUrl = new URL(`https://graph.facebook.com/${VERSION}/${mediaId}`)
    permalinkUrl.searchParams.set('fields', 'id,permalink,timestamp')
    permalinkUrl.searchParams.set('access_token', token)
    const permalinkResponse = await fetch(permalinkUrl, { cache: 'no-store', signal: AbortSignal.timeout(15000) })
    const media = await permalinkResponse.json().catch(() => ({}))
    const publication = { status: 'published', mediaId, creationId, permalink: typeof media.permalink === 'string' ? media.permalink : null, publishedAt: new Date().toISOString(), instagramUsername: 'royal.houseuz' }
    const { error: saveError } = await db.from('instagram_content_drafts')
      .update({ creative: { ...creative, instagramPublication: publication }, updated_at: new Date().toISOString() })
      .eq('id', draftId).eq('status', 'approved')
    if (saveError) throw new Error('INSTAGRAM_REELS_PUBLICATION_SAVE_FAILED')
    return NextResponse.json({ ok: true, publication })
  } catch (publishError) {
    const message = publishError instanceof Error ? publishError.message : 'INSTAGRAM_REELS_PUBLISH_FAILED'
    await db.from('instagram_content_drafts')
      .update({ creative: { ...creative, instagramPublication: { status: 'failed', error: message.slice(0,400), failedAt: new Date().toISOString() } }, updated_at: new Date().toISOString() })
      .eq('id', draftId).eq('status', 'approved')
    return NextResponse.json({ error: 'INSTAGRAM_REELS_PUBLISH_FAILED', detail: message }, { status: 424 })
  }
}
