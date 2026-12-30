import { NextResponse } from 'next/server'
import { requireSuperAdmin, serviceClient } from '@/utils/admin/auth'
import { getPreviewDatabaseSafetyError, previewDatabaseSafetyResponse } from '@/lib/meta/preview-database-safety'

export const dynamic = 'force-dynamic'
export const revalidate = 0

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const FORMATS = new Set(['reel_storyboard', 'feed_portrait', 'story'])

function draftSchemaUnavailable(error: { code?: string } | null | undefined) {
  return error?.code === 'PGRST205' || error?.code === 'PGRST204' || error?.code === '42P01'
}

function draftSchemaUnavailableResponse() {
  return NextResponse.json({
    error: 'INSTAGRAM_DRAFT_SCHEMA_NOT_READY',
    message: 'instagram_content_drafts jadvali Preview test bazasida mavjud emas. Tegishli test bazasiga migratsiyani qo‘llang; Production bazasiga avtomatik migratsiya bajarilmaydi.',
  }, { status: 503, headers: { 'Cache-Control': 'no-store' } })
}

export async function GET(request: Request) {
  const { admin, error } = await requireSuperAdmin()
  const databaseSafetyError = getPreviewDatabaseSafetyError()
  if (databaseSafetyError) return NextResponse.json(previewDatabaseSafetyResponse(databaseSafetyError), { status: 503, headers: { 'Cache-Control': 'no-store' } })
  if (error || !admin) return NextResponse.json({ error }, { status: error === 'Unauthorized' ? 401 : 403 })

  const listingId = new URL(request.url).searchParams.get('listingId')?.trim() || ''
  const db = serviceClient()
  if (!listingId) {
    const { data: drafts, error: draftsError } = await db.from('instagram_content_drafts')
      .select('id,listing_id,status,format,media_kind,creative,admin_note,created_at,reviewed_at')
      .order('status', { ascending: true }).order('created_at', { ascending: false }).limit(100)
    if (draftSchemaUnavailable(draftsError)) return draftSchemaUnavailableResponse()
    if (draftsError) return NextResponse.json({ error: 'INSTAGRAM_DRAFT_QUEUE_LOOKUP_FAILED' }, { status: 500 })
    const ids = [...new Set((drafts || []).map(item => item.listing_id))]
    const { data: listings, error: listingsError } = ids.length
      ? await db.from('listings').select('id,title,status').in('id', ids)
      : { data: [], error: null }
    if (listingsError) return NextResponse.json({ error: 'INSTAGRAM_DRAFT_LISTING_LOOKUP_FAILED' }, { status: 500 })
    const listingMap = new Map((listings || []).map(item => [item.id, item]))
    const queue = await Promise.all((drafts || []).map(async item => {
      const storagePath = typeof item.creative?.renderedVideoPath === 'string' ? item.creative.renderedVideoPath : ''
      const { data: signed } = storagePath ? await db.storage.from('instagram-content').createSignedUrl(storagePath, 900) : { data: null }
      return { ...item, renderedVideoUrl: signed?.signedUrl || null, mediaReady: Boolean(storagePath && signed?.signedUrl), listing: listingMap.get(item.listing_id) || null }
    }))
    return NextResponse.json({ drafts: queue },
      { headers: { 'Cache-Control': 'private, no-store, max-age=0' } })
  }
  if (!UUID.test(listingId)) return NextResponse.json({ error: 'INVALID_LISTING_ID' }, { status: 400 })

  const [{ data: listing, error: listingError }, { data: images, error: imagesError }, { data: videos, error: videosError }] = await Promise.all([
    db.from('listings').select('id,title,title_ru,status,price,currency,city,district,primary_image_url').eq('id', listingId).maybeSingle(),
    db.from('listing_images').select('storage_path,image_url,sort_order').eq('listing_id', listingId).order('sort_order', { ascending: true }).limit(12),
    db.from('listing_media').select('id,provider,status,processed_storage_path,playback_url,thumbnail_storage_path,duration_seconds,width,height,sort_order').eq('listing_id', listingId).eq('media_type', 'video').eq('status', 'ready').order('sort_order', { ascending: true }).limit(1),
  ])
  if (listingError || imagesError || videosError) return NextResponse.json({ error: 'INSTAGRAM_STUDIO_LISTING_LOOKUP_FAILED' }, { status: 500 })
  if (!listing) return NextResponse.json({ error: 'LISTING_NOT_FOUND' }, { status: 404 })

  const media = await Promise.all((images || []).map(async (item, index) => {
    if (item.storage_path) {
      const { data, error: signError } = await db.storage.from('listing-images').createSignedUrl(item.storage_path, 900)
      return !signError && data?.signedUrl ? { id: String(index), url: data.signedUrl, source: 'listing_storage' } : null
    }
    const raw = String(item.image_url || '')
    try {
      const url = new URL(raw)
      const origin = process.env.NEXT_PUBLIC_SUPABASE_URL ? new URL(process.env.NEXT_PUBLIC_SUPABASE_URL).origin : ''
      return url.protocol === 'https:' && origin && url.origin === origin ? { id: String(index), url: raw, source: 'trusted_storage_url' } : null
    } catch { return null }
  }))
  const validMedia = media.filter(Boolean) as Array<{id:string;url:string;source:string}>
  let video: {id:string;url:string;thumbnailUrl:string|null;durationSeconds:number|null;provider:string}|null = null
  const sourceVideo = videos?.[0]
  if (sourceVideo?.provider === 'supabase' && sourceVideo.processed_storage_path) {
    const { data: signed, error: videoSignError } = await db.storage.from('listing-videos').createSignedUrl(sourceVideo.processed_storage_path, 900)
    if (!videoSignError && signed?.signedUrl) video = {
      id: sourceVideo.id, url: signed.signedUrl, thumbnailUrl: sourceVideo.thumbnail_storage_path || null,
      durationSeconds: sourceVideo.duration_seconds ? Number(sourceVideo.duration_seconds) : null, provider: 'supabase',
    }
  } else if (sourceVideo?.provider === 'cloudflare' && sourceVideo.processed_storage_path) {
    const uid = sourceVideo.processed_storage_path
    video = {
      id: sourceVideo.id,
      url: `https://videodelivery.net/${encodeURIComponent(uid)}/downloads/default.mp4`,
      thumbnailUrl: sourceVideo.thumbnail_storage_path || `https://videodelivery.net/${encodeURIComponent(uid)}/thumbnails/thumbnail.jpg`,
      durationSeconds: sourceVideo.duration_seconds ? Number(sourceVideo.duration_seconds) : null, provider: 'cloudflare',
    }
  }
  if (!validMedia.length && listing.primary_image_url) {
    try {
      const url = new URL(listing.primary_image_url)
      const origin = process.env.NEXT_PUBLIC_SUPABASE_URL ? new URL(process.env.NEXT_PUBLIC_SUPABASE_URL).origin : ''
      if (url.protocol === 'https:' && origin && url.origin === origin) validMedia.push({ id: 'primary', url: url.toString(), source: 'trusted_primary_image' })
    } catch { /* invalid primary image is omitted */ }
  }

  return NextResponse.json({
    listing: {
      id: listing.id, title: listing.title, titleRu: listing.title_ru, status: listing.status,
      price: listing.price, currency: listing.currency, city: listing.city, district: listing.district,
    },
    media: validMedia,
    video,
    mediaExpiresInSeconds: 900,
  }, { headers: { 'Cache-Control': 'private, no-store, max-age=0' } })
}

export async function POST(request: Request) {
  const { admin, error } = await requireSuperAdmin()
  const databaseSafetyError = getPreviewDatabaseSafetyError()
  if (databaseSafetyError) return NextResponse.json(previewDatabaseSafetyResponse(databaseSafetyError), { status: 503, headers: { 'Cache-Control': 'no-store' } })
  if (error || !admin) return NextResponse.json({ error }, { status: error === 'Unauthorized' ? 401 : 403 })

  const body = await request.json().catch(() => ({}))
  const listingId = String(body?.listingId || '').trim()
  const format = String(body?.format || '')
  const mediaKind = String(body?.mediaKind || 'photo_slideshow')
  const headline = String(body?.headline || '').trim()
  const caption = String(body?.caption || '').trim()
  const cta = String(body?.cta || 'Batafsil').trim()
  const selectedMedia = Array.isArray(body?.selectedMedia) ? body.selectedMedia.map(String).slice(0, 12) : []
  if (!UUID.test(listingId) || !FORMATS.has(format) || !['photo_slideshow','single_image','video'].includes(mediaKind)) {
    return NextResponse.json({ error: 'INVALID_INSTAGRAM_DRAFT_INPUT' }, { status: 400 })
  }
  if (!headline || headline.length > 90 || caption.length > 2200 || cta.length > 32 || !selectedMedia.length || selectedMedia.some(id => id.length > 80)) {
    return NextResponse.json({ error: 'INVALID_INSTAGRAM_CREATIVE_FIELDS' }, { status: 400 })
  }

  const db = serviceClient()
  const [{ data: listing, error: listingError }, { data: listingImages, error: mediaError }, { data: readyVideos, error: videoError }] = await Promise.all([
    db.from('listings').select('id,status,primary_image_url').eq('id', listingId).maybeSingle(),
    db.from('listing_images').select('storage_path,image_url,sort_order').eq('listing_id', listingId).order('sort_order', { ascending: true }).limit(12),
    db.from('listing_media').select('id').eq('listing_id', listingId).eq('media_type', 'video').eq('status', 'ready').limit(1),
  ])
  if (listingError || mediaError || videoError) return NextResponse.json({ error: 'INSTAGRAM_STUDIO_LISTING_LOOKUP_FAILED' }, { status: 500 })
  if (!listing || listing.status !== 'active') return NextResponse.json({ error: 'INSTAGRAM_LISTING_NOT_ACTIVE' }, { status: 409 })
  const validIds = new Set((listingImages || []).map((_, index) => String(index)))
  if (!listingImages?.length && listing.primary_image_url) validIds.add('primary')
  const selectedVideoId = selectedMedia.find(id => id.startsWith('video:'))?.slice(6)
  const videoIsValid = Boolean(selectedVideoId && readyVideos?.some(item => item.id === selectedVideoId))
  if (mediaKind === 'video' ? !videoIsValid || selectedMedia.length !== 1 : selectedMedia.some(id => !validIds.has(id))) {
    return NextResponse.json({ error: 'INSTAGRAM_MEDIA_NOT_IN_LISTING' }, { status: 400 })
  }

  const { data: draft, error: insertError } = await db.from('instagram_content_drafts').insert({
    listing_id: listingId,
    created_by: admin.user.id,
    status: 'pending_review',
    format,
    media_kind: mediaKind,
    selected_media: selectedMedia,
    creative: { headline, caption, cta, version: 1 },
  }).select('id,status,created_at').single()
  if (insertError || !draft) {
    if (draftSchemaUnavailable(insertError)) return draftSchemaUnavailableResponse()
    console.error('[instagram-content-studio] draft save failed', { code: insertError?.code })
    return NextResponse.json({ error: 'INSTAGRAM_DRAFT_SAVE_FAILED' }, { status: 500 })
  }
  return NextResponse.json({ ok: true, draft }, { status: 201, headers: { 'Cache-Control': 'no-store' } })
}

export async function PATCH(request: Request) {
  const { admin, error } = await requireSuperAdmin()
  const databaseSafetyError = getPreviewDatabaseSafetyError()
  if (databaseSafetyError) return NextResponse.json(previewDatabaseSafetyResponse(databaseSafetyError), { status: 503, headers: { 'Cache-Control': 'no-store' } })
  if (error || !admin) return NextResponse.json({ error }, { status: error === 'Unauthorized' ? 401 : 403 })
  const body = await request.json().catch(() => ({}))
  const draftId = String(body?.draftId || '').trim()
  const action = String(body?.action || '')
  if (!UUID.test(draftId) || !['approve','request_changes','reject'].includes(action)) {
    return NextResponse.json({ error: 'INVALID_INSTAGRAM_REVIEW_ACTION' }, { status: 400 })
  }
  const status = action === 'approve' ? 'approved' : action === 'reject' ? 'rejected' : 'changes_requested'
  const db = serviceClient()
  const { data: existingDraft, error: existingDraftError } = await db.from('instagram_content_drafts')
    .select('id,listing_id,created_by,payment_order_id,creative').eq('id', draftId).maybeSingle()
  if (existingDraftError) return NextResponse.json({ error: 'INSTAGRAM_DRAFT_LOOKUP_FAILED' }, { status: 500 })
  if (!existingDraft?.payment_order_id) return NextResponse.json({ error: 'INSTAGRAM_DRAFT_PAYMENT_REQUIRED' }, { status: 402 })
  const { data: paidOrder, error: paidOrderError } = await db.from('monetization_orders')
    .select('id,status,user_id,subtotal_uzs').eq('id', existingDraft.payment_order_id).maybeSingle()
  if (paidOrderError) return NextResponse.json({ error: 'INSTAGRAM_DRAFT_PAYMENT_LOOKUP_FAILED' }, { status: 500 })
  const expectedProducts = existingDraft.creative?.serviceType === 'reels_target'
    ? ['instagram_listing_1d', 'instagram_listing_3d', 'instagram_listing_7d']
    : ['instagram_reels_single']
  const { data: paidItem, error: paidItemError } = paidOrder ? await db.from('monetization_order_items')
    .select('product_code,listing_id,quantity,unit_price_uzs').eq('order_id', paidOrder.id).in('product_code', expectedProducts).maybeSingle() : { data: null, error: null }
  const validPaidAmount = !!paidOrder && !!paidItem && Number(paidItem.quantity) === 1 &&
    Number.isSafeInteger(Number(paidItem.unit_price_uzs)) && Number(paidItem.unit_price_uzs) > 0 &&
    Number(paidOrder.subtotal_uzs) === Number(paidItem.unit_price_uzs)
  if (paidItemError || !paidOrder || paidOrder.status !== 'paid' || paidOrder.user_id !== existingDraft.created_by || !validPaidAmount) {
    return NextResponse.json({ error: 'INSTAGRAM_DRAFT_PAYMENT_NOT_CONFIRMED' }, { status: 402 })
  }
  if (paidItem.listing_id !== existingDraft.listing_id) return NextResponse.json({ error: 'INSTAGRAM_DRAFT_PAYMENT_MISMATCH' }, { status: 409 })
  const { data, error: updateError } = await db.from('instagram_content_drafts')
    .update({ status, admin_note: String(body?.note || '').slice(0, 1000) || null, reviewed_by: admin.user.id, reviewed_at: new Date().toISOString(), updated_at: new Date().toISOString() })
    .eq('id', draftId).eq('status', 'pending_review')
    .select('id,status,reviewed_at').maybeSingle()
  if (draftSchemaUnavailable(updateError)) return draftSchemaUnavailableResponse()
  if (updateError) return NextResponse.json({ error: 'INSTAGRAM_DRAFT_REVIEW_FAILED' }, { status: 500 })
  if (!data) return NextResponse.json({ error: 'INSTAGRAM_DRAFT_NOT_PENDING_REVIEW' }, { status: 409 })
  return NextResponse.json({ ok: true, draft: data }, { headers: { 'Cache-Control': 'no-store' } })
}
