import { NextResponse } from 'next/server'
import { requireSuperAdmin, serviceClient } from '@/utils/admin/auth'

export const dynamic = 'force-dynamic'
export const revalidate = 0

export async function GET() {
  const { admin, error } = await requireSuperAdmin()
  if (error || !admin) return NextResponse.json({ error }, { status: error === 'Unauthorized' ? 401 : 403 })

  const db = serviceClient()
  const { data: items, error: itemsError } = await db.from('monetization_order_items')
    .select('id,order_id,product_code,listing_id,quantity,unit_price_uzs,metadata,created_at')
    .in('product_code', ['instagram_reels_single', 'instagram_listing_1d', 'instagram_listing_3d', 'instagram_listing_7d'])
    .order('created_at', { ascending: false })
    .limit(200)
  if (itemsError) return NextResponse.json({ error: 'INSTAGRAM_ORDERS_LOOKUP_FAILED' }, { status: 500 })

  const orderIds = [...new Set((items || []).map(item => item.order_id))]
  const listingIds = [...new Set((items || []).map(item => item.listing_id).filter(Boolean))]
  const itemIds = [...new Set((items || []).map(item => item.id))]
  const [{ data: orders, error: ordersError }, { data: listings, error: listingsError }, { data: campaigns, error: campaignsError }, { data: drafts, error: draftsError }] = await Promise.all([
    orderIds.length ? db.from('monetization_orders').select('id,user_id,status,subtotal_uzs,currency,provider,created_at,updated_at').in('id', orderIds) : Promise.resolve({ data: [], error: null }),
    listingIds.length ? db.from('listings').select('id,title,title_ru,status,owner_id').in('id', listingIds) : Promise.resolve({ data: [], error: null }),
    itemIds.length ? db.from('instagram_ad_campaigns').select('id,order_item_id,status,starts_at,ends_at,meta_campaign_id,meta_ad_id,last_error,created_at,updated_at').in('order_item_id', itemIds) : Promise.resolve({ data: [], error: null }),
    orderIds.length ? db.from('instagram_content_drafts').select('id,payment_order_id,status,creative,admin_note,created_at,reviewed_at').in('payment_order_id', orderIds) : Promise.resolve({ data: [], error: null }),
  ])
  if (ordersError || listingsError || campaignsError || draftsError) {
    return NextResponse.json({ error: 'INSTAGRAM_ORDER_DETAILS_LOOKUP_FAILED' }, { status: 500 })
  }

  const orderMap = new Map((orders || []).map(order => [order.id, order]))
  const listingMap = new Map((listings || []).map(listing => [listing.id, listing]))
  const campaignMap = new Map((campaigns || []).map(campaign => [campaign.order_item_id, campaign]))
  const draftMap = new Map((drafts || []).map(draft => [draft.payment_order_id, draft]))
  const rows = (items || []).map(item => ({
    ...item,
    order: orderMap.get(item.order_id) || null,
    listing: item.listing_id ? listingMap.get(item.listing_id) || null : null,
    campaign: campaignMap.get(item.id) || null,
    contentDraft: draftMap.get(item.order_id) || null,
  })).filter(item => item.order)

  return NextResponse.json({ orders: rows }, { headers: { 'Cache-Control': 'no-store' } })
}
