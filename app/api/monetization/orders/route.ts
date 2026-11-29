import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/utils/supabase/server'
import { serviceClient } from '@/utils/admin/auth'

export async function POST(request: NextRequest) {
  try {
    const supabase = await createClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return NextResponse.json({ error: 'AUTH_REQUIRED' }, { status: 401 })

    const body = await request.json()
    const productCode = typeof body.productCode === 'string' ? body.productCode.trim() : ''
    const listingId = typeof body.listingId === 'string' && body.listingId.trim() ? body.listingId.trim() : null
    const quantity = Number.isInteger(body.quantity) ? body.quantity : 1
    const scheduledAtInput = typeof body.scheduledAt === 'string' ? body.scheduledAt : null
    const idempotencyKey = typeof body.idempotencyKey === 'string' && body.idempotencyKey.trim()
      ? body.idempotencyKey.trim().slice(0, 128)
      : crypto.randomUUID()

    if (!productCode) return NextResponse.json({ error: 'PRODUCT_REQUIRED' }, { status: 400 })
    if (quantity < 1 || quantity > 100) return NextResponse.json({ error: 'INVALID_QUANTITY' }, { status: 400 })

    const { data: product, error: productError } = await supabase
      .from('monetization_products')
      .select('code,product_type,active')
      .eq('code', productCode)
      .eq('active', true)
      .maybeSingle()

    if (productError) return NextResponse.json({ error: productError.message }, { status: 500 })
    if (!product) return NextResponse.json({ error: 'PRODUCT_NOT_AVAILABLE' }, { status: 400 })

    const listingRequired = ['top', 'up', 'bump', 'highlight', 'premium', 'advertising'].includes(product.product_type || '')
    if (listingRequired && !listingId) {
      return NextResponse.json({ error: 'LISTING_REQUIRED' }, { status: 400 })
    }
    if (listingRequired && listingId) {
      const { data: listing, error: listingError } = await supabase
        .from('listings')
        .select('id,status')
        .eq('id', listingId)
        .eq('owner_id', user.id)
        .maybeSingle()
      if (listingError) return NextResponse.json({ error: 'LISTING_CHECK_FAILED' }, { status: 500 })
      if (!listing) return NextResponse.json({ error: 'LISTING_NOT_OWNED' }, { status: 400 })
      if (product.product_type === 'advertising' ? listing.status !== 'active' : !['active', 'moderation'].includes(listing.status)) {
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

    const { data: orderId, error: orderError } = await supabase.rpc('create_monetization_order', {
      p_product_code: productCode,
      p_listing_id: listingId,
      p_quantity: quantity,
      p_idempotency_key: idempotencyKey,
    })
    if (orderError) {
      const status = /PRODUCT_NOT_AVAILABLE|PRODUCT_NOT_ALLOWED|LISTING_NOT_OWNED|LISTING_NOT_PURCHASABLE/.test(orderError.message) ? 400 : 500
      return NextResponse.json({ error: orderError.message }, { status })
    }

    const admin = serviceClient()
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
      .eq('user_id', user.id)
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
