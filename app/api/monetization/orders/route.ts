import { NextRequest, NextResponse } from 'next/server'
import { cookies } from 'next/headers'
import { serviceClient } from '@/utils/admin/auth'
import { ACCOUNT_SESSION_COOKIE, readAccountSession } from '@/utils/auth/account-session'

export async function POST(request: NextRequest) {
  try {
    // The account cabinet uses the signed first-party session as its canonical
    // identity. Do not mix it with a potentially stale Supabase browser session.
    const cookieStore = await cookies()
    const userId = readAccountSession(cookieStore.get(ACCOUNT_SESSION_COOKIE)?.value)
    if (!userId) return NextResponse.json({ error: 'AUTH_REQUIRED' }, { status: 401 })

    const body = await request.json()
    const productCode = typeof body.productCode === 'string' ? body.productCode.trim() : ''
    const listingId = typeof body.listingId === 'string' && body.listingId.trim() ? body.listingId.trim() : null
    const quantity = Number.isInteger(body.quantity) ? body.quantity : 1
    const scheduledAtInput = typeof body.scheduledAt === 'string' ? body.scheduledAt : null
    const targetInput = body?.targeting && typeof body.targeting === 'object' ? body.targeting : null
    const instagramMediaId = typeof body.instagramMediaId === 'string' ? body.instagramMediaId.trim() : ''
    if (instagramMediaId && (!/^\\d{5,}$/.test(instagramMediaId) || !/^instagram_listing_(1|3|7)d$/.test(productCode))) {
      return NextResponse.json({ error: 'INVALID_INSTAGRAM_MEDIA_TARGET_ORDER' }, { status: 400 })
    }
    const targetScope = ['country','region','city','district'].includes(String(targetInput?.locationScope)) ? String(targetInput?.locationScope) : 'country'
    const targetLocation = targetScope === 'country' ? 'Uzbekistan' : String(targetInput?.locationName || '').trim().slice(0,100)
    if (/^instagram_listing_(1|3|7)d$/.test(productCode) && targetScope !== 'country' && !targetLocation) {
      return NextResponse.json({ error: 'TARGET_LOCATION_REQUIRED' }, { status: 400 })
    }
    const idempotencyKey = typeof body.idempotencyKey === 'string' && body.idempotencyKey.trim()
      ? body.idempotencyKey.trim().slice(0, 128)
      : crypto.randomUUID()

    if (!productCode) return NextResponse.json({ error: 'PRODUCT_REQUIRED' }, { status: 400 })
    if (quantity < 1 || quantity > 100) return NextResponse.json({ error: 'INVALID_QUANTITY' }, { status: 400 })

    const admin = serviceClient()
    if (instagramMediaId) {
      if (!listingId) return NextResponse.json({ error: 'LISTING_REQUIRED' }, { status: 400 })
      const { data: publishedDrafts, error: publishedDraftsError } = await admin.from('instagram_content_drafts')
        .select('id,listing_id,creative').eq('created_by', userId).eq('listing_id', listingId).eq('status', 'approved').limit(100)
      if (publishedDraftsError) return NextResponse.json({ error: 'INSTAGRAM_PUBLICATION_VERIFY_FAILED' }, { status: 500 })
      const ownsPublishedMedia = (publishedDrafts || []).some((draft: any) =>
        draft.creative?.instagramPublication?.status === 'published' &&
        String(draft.creative?.instagramPublication?.mediaId || '') === instagramMediaId
      )
      if (!ownsPublishedMedia) return NextResponse.json({ error: 'INSTAGRAM_PUBLISHED_REEL_NOT_OWNED' }, { status: 403 })
    }
    const { data: product, error: productError } = await admin
      .from('monetization_products')
      .select('code,product_type,active')
      .eq('code', productCode)
      .eq('active', true)
      .maybeSingle()

    if (productError) return NextResponse.json({ error: 'PRODUCT_LOOKUP_FAILED' }, { status: 500 })
    if (!product) return NextResponse.json({ error: 'PRODUCT_NOT_AVAILABLE' }, { status: 400 })

    const listingRequired = ['top', 'up', 'bump', 'highlight', 'premium', 'advertising'].includes(product.product_type || '') || productCode === 'instagram_reels_single'
    if (listingRequired && !listingId) {
      return NextResponse.json({ error: 'LISTING_REQUIRED' }, { status: 400 })
    }
    if (listingRequired && listingId) {
      const { data: listing, error: listingError } = await admin
        .from('listings')
        .select('id,status')
        .eq('id', listingId)
        .eq('owner_id', userId)
        .maybeSingle()
      if (listingError) return NextResponse.json({ error: 'LISTING_CHECK_FAILED' }, { status: 500 })
      if (!listing) return NextResponse.json({ error: 'LISTING_NOT_OWNED' }, { status: 400 })
      if (product.product_type === 'advertising' || productCode === 'instagram_reels_single' ? listing.status !== 'active' : !['active', 'moderation'].includes(listing.status)) {
        return NextResponse.json({ error: 'LISTING_NOT_PROMOTABLE' }, { status: 400 })
      }
    }



    if (productCode === 'telegram_channel_post' && scheduledAtInput) {
      const scheduledMs = Date.parse(scheduledAtInput)
      const now = Date.now()
      if (!Number.isFinite(scheduledMs) || scheduledMs < now + 5 * 60 * 1000 || scheduledMs > now + 30 * 24 * 60 * 60 * 1000) {
        return NextResponse.json({ error: 'INVALID_TELEGRAM_SCHEDULE' }, { status: 400 })
      }
    }

    // This RPC accepts the already-verified account ID and is executable only
    // by service_role. It applies the same ownership/status checks atomically.
    const { data: orderId, error: orderError } = await admin.rpc('create_monetization_order_for_account', {
      p_user_id: userId,
      p_product_code: productCode,
      p_listing_id: listingId,
      p_quantity: quantity,
      p_idempotency_key: idempotencyKey,
    })
    if (orderError) {
      const status = /PRODUCT_NOT_AVAILABLE|PRODUCT_NOT_ALLOWED|LISTING_NOT_OWNED|LISTING_NOT_PURCHASABLE|LISTING_REQUIRED/.test(orderError.message) ? 400 : 500
      return NextResponse.json({ error: orderError.message }, { status })
    }

    if (/^instagram_listing_(1|3|7)d$/.test(productCode)) {
      const { data: item, error: itemError } = await admin.from('monetization_order_items')
        .select('id,metadata').eq('order_id', orderId).eq('product_code', productCode).maybeSingle()
      if (itemError) throw itemError
      if (!item) return NextResponse.json({ error: 'ORDER_ITEM_NOT_FOUND' }, { status: 500 })
      const { error: targetError } = await admin.from('monetization_order_items').update({ metadata: {
        ...(item.metadata || {}), instagram_targeting: {
          location_scope: targetScope, location_name: targetLocation,
          min_age: 18, gender: 'all', publisher_platform: 'instagram',
          placements: ['stream','story','reels'], special_ad_category: 'HOUSING',
        },
        ...(instagramMediaId ? { instagram_media_id: instagramMediaId } : {}),
      } }).eq('id', item.id).eq('order_id', orderId)
      if (targetError) throw targetError
    }

    if (productCode === 'telegram_channel_post' && scheduledAtInput) {
      const scheduledMs = Date.parse(scheduledAtInput)
      const { data: item, error: itemError } = await admin.from('monetization_order_items')
        .select('id,metadata').eq('order_id', orderId).eq('product_code', productCode).maybeSingle()
      if (itemError) throw itemError
      if (!item) return NextResponse.json({ error: 'ORDER_ITEM_NOT_FOUND' }, { status: 500 })
      const { error: metadataError } = await admin.from('monetization_order_items')
        .update({ metadata: { ...(item.metadata || {}), scheduled_at: new Date(scheduledMs).toISOString(), scheduled_timezone: 'Asia/Tashkent' } })
        .eq('id', item.id).eq('order_id', orderId)
      if (metadataError) throw metadataError
    }

    const { data: order, error: fetchError } = await admin.from('monetization_orders')
      .select('id,status,subtotal_uzs,currency,provider,provider_order_id,idempotency_key,created_at,updated_at')
      .eq('id', orderId)
      .eq('user_id', userId)
      .maybeSingle()
    if (fetchError) throw fetchError
    if (!order) return NextResponse.json({ error: 'ORDER_NOT_FOUND' }, { status: 404 })

    return NextResponse.json({
      order,
      payment: { status: order.status, provider: order.provider === 'unconfigured' ? null : order.provider },
    }, { status: 201 })
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'ORDER_CREATE_FAILED' }, { status: 500 })
  }
}
