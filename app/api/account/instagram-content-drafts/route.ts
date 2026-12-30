import { NextResponse } from 'next/server'
import { cookies } from 'next/headers'
import { serviceClient } from '@/utils/admin/auth'
import { ACCOUNT_SESSION_COOKIE, readAccountSession } from '@/utils/auth/account-session'

export const dynamic = 'force-dynamic'
export const revalidate = 0
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const FORMATS = new Set(['reel_storyboard','feed_portrait','story'])

async function currentUser() {
  const jar = await cookies()
  return readAccountSession(jar.get(ACCOUNT_SESSION_COOKIE)?.value)
}

export async function GET(request: Request) {
  const userId = await currentUser()
  if (!userId) return NextResponse.json({ error: 'AUTH_REQUIRED' }, { status: 401 })
  const listingId = new URL(request.url).searchParams.get('listingId')
  const db = serviceClient()
  let query = db.from('instagram_content_drafts')
    .select('id,listing_id,status,format,media_kind,selected_media,creative,admin_note,payment_order_id,created_at,reviewed_at')
    .eq('created_by', userId)
  if (listingId) {
    if (!UUID.test(listingId)) return NextResponse.json({ error: 'INVALID_LISTING_ID' }, { status: 400 })
    query = query.eq('listing_id', listingId)
  }
  const { data, error } = await query.order('created_at', { ascending: false }).limit(50)
  if (error) {
    if (error.code === '42P01' || error.code === 'PGRST205') return NextResponse.json({ error: 'INSTAGRAM_DRAFT_SCHEMA_NOT_READY' }, { status: 503 })
    return NextResponse.json({ error: 'INSTAGRAM_DRAFTS_LOAD_FAILED' }, { status: 500 })
  }
  return NextResponse.json({ drafts: data || [] }, { headers: { 'Cache-Control': 'private, no-store' } })
}

export async function POST(request: Request) {
  const userId = await currentUser()
  if (!userId) return NextResponse.json({ error: 'AUTH_REQUIRED' }, { status: 401 })
  const body = await request.json().catch(() => ({}))
  const listingId = String(body?.listingId || '').trim()
  const format = String(body?.format || 'reel_storyboard')
  const selectedMedia = Array.isArray(body?.selectedMedia) ? body.selectedMedia.map(String).slice(0, 8) : []
  const headline = String(body?.headline || '').trim()
  const caption = String(body?.caption || '').trim()
  const hashtags = Array.isArray(body?.hashtags) ? body.hashtags.map((x: unknown) => String(x).replace(/^#/, '').trim()).filter(Boolean).slice(0, 5) : []
  const cta = String(body?.cta || 'Batafsil').trim()
  const requestedServiceType = String(body?.serviceType || 'reels')
  if (!['reels', 'reels_target'].includes(requestedServiceType)) {
    return NextResponse.json({ error: 'INVALID_INSTAGRAM_SERVICE_TYPE' }, { status: 400 })
  }
  const serviceType = requestedServiceType
  const selectedVideoId = typeof body?.selectedVideoId === 'string' ? body.selectedVideoId : null
  const targeting = body?.targeting && typeof body.targeting === 'object' ? body.targeting : {}
  const audioInput = body?.audio && typeof body.audio === 'object' ? body.audio : {}
  const audio = { musicFileName: typeof audioInput.musicFileName === 'string' ? audioInput.musicFileName.slice(0, 180) : null, musicGenre: ['calm','modern','premium','dynamic'].includes(String(audioInput.musicGenre)) ? String(audioInput.musicGenre) : 'calm', musicVolume: Math.max(0, Math.min(100, Number(audioInput.musicVolume ?? 22))), originalAudioVolume: Math.max(0, Math.min(100, Number(audioInput.originalAudioVolume ?? 0))), musicRightsConfirmed: audioInput.musicRightsConfirmed === true }
  if (!UUID.test(listingId) || !FORMATS.has(format)) return NextResponse.json({ error: 'INVALID_INSTAGRAM_DRAFT_INPUT' }, { status: 400 })
  if (!headline || headline.length > 90 || caption.length > 1800 || cta.length > 32 || (!selectedMedia.length && !selectedVideoId) || selectedMedia.some(id => !/^([0-7]|primary)$/.test(id))) {
    return NextResponse.json({ error: 'INVALID_INSTAGRAM_CREATIVE_FIELDS' }, { status: 400 })
  }
  const locationScope = ['country','region','city','district'].includes(String(targeting.locationScope)) ? String(targeting.locationScope) : 'country'
  const locationName = locationScope === 'country' ? 'Uzbekistan' : String(targeting.locationName || '').trim().slice(0, 100)
  if (serviceType === 'reels_target' && locationScope !== 'country' && !locationName) {
    return NextResponse.json({ error: 'TARGET_LOCATION_REQUIRED' }, { status: 400 })
  }
  const paymentOrderId = String(body?.paymentOrderId || '').trim()
  if (!UUID.test(paymentOrderId)) return NextResponse.json({ error: 'INSTAGRAM_REELS_PAYMENT_REQUIRED' }, { status: 402 })

  const db = serviceClient()
  const { data: paidOrder, error: paidOrderError } = await db.from('monetization_orders')
    .select('id,user_id,status,provider,subtotal_uzs')
    .eq('id', paymentOrderId).eq('user_id', userId).eq('status', 'paid').maybeSingle()
  if (paidOrderError) return NextResponse.json({ error: 'INSTAGRAM_REELS_PAYMENT_LOOKUP_FAILED' }, { status: 500 })
  if (!paidOrder) return NextResponse.json({ error: 'INSTAGRAM_REELS_PAYMENT_NOT_CONFIRMED' }, { status: 402 })
  const allowedProductCodes = serviceType === 'reels_target'
    ? ['instagram_listing_1d', 'instagram_listing_3d', 'instagram_listing_7d']
    : ['instagram_reels_single']
  const { data: paidItem, error: paidItemError } = await db.from('monetization_order_items')
    .select('id,product_code,listing_id,quantity,unit_price_uzs,metadata,duration_days')
    .eq('order_id', paymentOrderId).in('product_code', allowedProductCodes).maybeSingle()
  if (paidItemError) return NextResponse.json({ error: 'INSTAGRAM_REELS_PAYMENT_ITEM_LOOKUP_FAILED' }, { status: 500 })
  const paidQuantity = Number(paidItem?.quantity || 0)
  const paidUnitPrice = Number(paidItem?.unit_price_uzs || 0)
  const paidSubtotal = Number(paidOrder.subtotal_uzs || 0)
  const storedTarget = paidItem?.metadata?.instagram_targeting || null
  const targetReady = serviceType !== 'reels_target' || (
    !!storedTarget &&
    ['country', 'region', 'city', 'district'].includes(String(storedTarget.location_scope || '')) &&
    (storedTarget.location_scope === 'country' || Boolean(String(storedTarget.location_name || '').trim()))
  )
  if (!paidItem || paidItem.listing_id !== listingId || paidQuantity !== 1 ||
      !Number.isSafeInteger(paidUnitPrice) || paidUnitPrice <= 0 ||
      !Number.isSafeInteger(paidSubtotal) || paidSubtotal !== paidUnitPrice * paidQuantity ||
      !targetReady) {
    return NextResponse.json({ error: 'INSTAGRAM_REELS_PAYMENT_MISMATCH' }, { status: 409 })
  }
  const canonicalTargeting = serviceType === 'reels_target' ? {
    locationScope: storedTarget.location_scope,
    locationName: storedTarget.location_name || 'Uzbekistan',
    minAge: 18,
    maxAge: null,
    gender: 'all',
    publisherPlatform: 'instagram',
    placements: ['stream', 'story', 'reels'],
    specialAdCategory: 'HOUSING',
  } : null
  const requestedDraftId = String(body?.draftId || '').trim()
  if (requestedDraftId && !UUID.test(requestedDraftId)) return NextResponse.json({ error: 'INVALID_INSTAGRAM_DRAFT_ID' }, { status: 400 })
  const { data: existingDraft, error: existingDraftError } = await db.from('instagram_content_drafts')
    .select('id,status,created_at,payment_order_id').eq('payment_order_id', paymentOrderId).eq('created_by', userId).maybeSingle()
  if (existingDraftError) return NextResponse.json({ error: 'INSTAGRAM_DRAFT_LOOKUP_FAILED' }, { status: 500 })
  if (existingDraft) {
    if (requestedDraftId && requestedDraftId !== existingDraft.id) return NextResponse.json({ error: 'INSTAGRAM_DRAFT_PAYMENT_MISMATCH' }, { status: 409 })
    if (existingDraft.status === 'pending_review' || existingDraft.status === 'approved') {
      return NextResponse.json({ ok: true, draft: existingDraft, alreadySubmitted: true }, { status: 200 })
    }
    if (!['draft', 'changes_requested'].includes(existingDraft.status)) {
      return NextResponse.json({ error: 'INSTAGRAM_DRAFT_NOT_EDITABLE' }, { status: 409 })
    }
    const [{ data: ownedListing, error: ownedListingError }, { data: existingImages, error: existingImagesError }] = await Promise.all([
      db.from('listings').select('id,owner_id,status,primary_image_url').eq('id', listingId).eq('owner_id', userId).maybeSingle(),
      db.from('listing_images').select('image_url,sort_order').eq('listing_id', listingId).order('sort_order', { ascending: true }).limit(8),
    ])
    if (ownedListingError || existingImagesError) return NextResponse.json({ error: 'INSTAGRAM_LISTING_LOOKUP_FAILED' }, { status: 500 })
    if (!ownedListing || ownedListing.status !== 'active') return NextResponse.json({ error: 'INSTAGRAM_LISTING_NOT_ELIGIBLE' }, { status: 409 })
    const existingValidIds = new Set((existingImages || []).map((_, index) => String(index)))
    if (!existingImages?.length && ownedListing.primary_image_url) existingValidIds.add('primary')
    if (selectedMedia.some(id => !existingValidIds.has(id))) return NextResponse.json({ error: 'INSTAGRAM_MEDIA_NOT_IN_LISTING' }, { status: 400 })
    if (selectedVideoId) {
      if (!UUID.test(selectedVideoId)) return NextResponse.json({ error: 'INVALID_INSTAGRAM_VIDEO_ID' }, { status: 400 })
      const { data: video, error: videoError } = await db.from('listing_media').select('id')
        .eq('id', selectedVideoId).eq('listing_id', listingId).eq('media_type', 'video').eq('status', 'ready').maybeSingle()
      if (videoError || !video) return NextResponse.json({ error: 'INSTAGRAM_VIDEO_NOT_AVAILABLE' }, { status: 400 })
    }
    const { data: updatedDraft, error: updateError } = await db.from('instagram_content_drafts')
      .update({
        status: 'draft',
        format,
        media_kind: selectedVideoId ? 'video' : 'photo_slideshow',
        selected_media: selectedMedia,
        creative: {
          headline, caption, cta, hashtags, version: 1, selectedVideoId, serviceType, audio,
          targeting: canonicalTargeting,
          customerSubmittedAt: new Date().toISOString(),
        },
        admin_note: null,
        reviewed_by: null,
        reviewed_at: null,
        updated_at: new Date().toISOString(),
      })
      .eq('id', existingDraft.id).eq('created_by', userId)
      .in('status', ['draft', 'changes_requested'])
      .select('id,status,created_at').maybeSingle()
    if (updateError) return NextResponse.json({ error: 'INSTAGRAM_DRAFT_UPDATE_FAILED' }, { status: 500 })
    if (!updatedDraft) return NextResponse.json({ error: 'INSTAGRAM_DRAFT_NOT_EDITABLE' }, { status: 409 })
    return NextResponse.json({ ok: true, draft: updatedDraft, resubmission: true }, { status: 200, headers: { 'Cache-Control': 'no-store' } })
  }

  const [{ data: listing, error: listingError }, { data: images, error: imagesError }] = await Promise.all([
    db.from('listings').select('id,owner_id,status,primary_image_url').eq('id', listingId).eq('owner_id', userId).maybeSingle(),
    db.from('listing_images').select('image_url,sort_order').eq('listing_id', listingId).order('sort_order', { ascending: true }).limit(8),
  ])
  if (listingError || imagesError) return NextResponse.json({ error: 'INSTAGRAM_LISTING_LOOKUP_FAILED' }, { status: 500 })
  if (!listing || listing.status !== 'active') return NextResponse.json({ error: 'INSTAGRAM_LISTING_NOT_ELIGIBLE' }, { status: 409 })
  const validIds = new Set((images || []).map((_, index) => String(index)))
  if (!images?.length && listing.primary_image_url) validIds.add('primary')
  if (selectedMedia.some(id => !validIds.has(id))) return NextResponse.json({ error: 'INSTAGRAM_MEDIA_NOT_IN_LISTING' }, { status: 400 })
  if (selectedVideoId) {
    if (!UUID.test(selectedVideoId)) return NextResponse.json({ error: 'INVALID_INSTAGRAM_VIDEO_ID' }, { status: 400 })
    const { data: video, error: videoError } = await db.from('listing_media').select('id')
      .eq('id', selectedVideoId).eq('listing_id', listingId).eq('media_type', 'video').eq('status', 'ready').maybeSingle()
    if (videoError || !video) return NextResponse.json({ error: 'INSTAGRAM_VIDEO_NOT_AVAILABLE' }, { status: 400 })
  }
  const { data: draft, error } = await db.from('instagram_content_drafts').insert({
    listing_id: listingId,
    created_by: userId,
    payment_order_id: paymentOrderId,
    status: 'draft',
    format,
    media_kind: selectedVideoId ? 'video' : 'photo_slideshow',
    selected_media: selectedMedia,
    creative: {
      headline, caption, cta, hashtags, version: 1, selectedVideoId,
      serviceType,
      audio,
      targeting: canonicalTargeting,
      customerSubmittedAt: new Date().toISOString(),
    },
  }).select('id,status,created_at').single()
  if (error || !draft) {
    if (error?.code === '42P01' || error?.code === 'PGRST205') return NextResponse.json({ error: 'INSTAGRAM_DRAFT_SCHEMA_NOT_READY' }, { status: 503 })
    console.error('[account/instagram-content-drafts] insert failed', { code: error?.code })
    return NextResponse.json({ error: 'INSTAGRAM_DRAFT_SAVE_FAILED' }, { status: 500 })
  }
  return NextResponse.json({ ok: true, draft }, { status: 201, headers: { 'Cache-Control': 'no-store' } })
}
