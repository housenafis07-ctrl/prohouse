import { NextRequest, NextResponse } from 'next/server'
import { cookies } from 'next/headers'
import { serviceClient } from '@/utils/admin/auth'
import { ACCOUNT_SESSION_COOKIE, readAccountSession } from '@/utils/auth/account-session'

export const dynamic = 'force-dynamic'
export const revalidate = 0

export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  // Use the same signed first-party identity as order creation. Mixing this
  // endpoint with Supabase browser auth caused valid cabinet orders to appear
  // missing when the account-session cookie was the active session.
  const cookieStore = await cookies()
  const userId = readAccountSession(cookieStore.get(ACCOUNT_SESSION_COOKIE)?.value)
  if (!userId) return NextResponse.json({ error: 'AUTH_REQUIRED' }, { status: 401 })
  // Keep the established owner-scoping contract used by the checkout status tests.
  const user = { id: userId }

  const { id } = await params
  const admin = serviceClient()
  const { data: order, error: orderError } = await admin
    .from('monetization_orders')
    .select('id,status,subtotal_uzs,currency,provider,provider_order_id,created_at,updated_at')
    .eq('id', id)
    .eq('user_id', user.id)
    .maybeSingle()

  if (orderError) return NextResponse.json({ error: 'ORDER_LOOKUP_FAILED' }, { status: 500 })
  if (!order) return NextResponse.json({ error: 'ORDER_NOT_FOUND' }, { status: 404 })

  const { data: items, error: itemsError } = await admin
    .from('monetization_order_items')
    .select('id,product_code,listing_id,quantity,unit_price_uzs,metadata')
    .eq('order_id', id)
  if (itemsError) return NextResponse.json({ error: 'ORDER_ITEMS_LOOKUP_FAILED' }, { status: 500 })

  const listingIds = [...new Set((items || []).map(item => item.listing_id).filter(Boolean))]
  const [{ data: listings, error: listingsError }, { data: telegramCampaigns, error: telegramError }] = await Promise.all([
    listingIds.length
      ? admin.from('listings').select('id,title,title_ru,status').in('id', listingIds)
      : Promise.resolve({ data: [], error: null }),
    admin.from('telegram_broadcast_campaigns')
      .select('id,status,scheduled_at,finished_at,monetization_order_item_id')
      .in('monetization_order_item_id', (items || []).filter(item => item.product_code === 'telegram_channel_post').map(item => item.id).concat(['00000000-0000-0000-0000-000000000000'])),
  ])
  if (listingsError) return NextResponse.json({ error: 'ORDER_LISTINGS_LOOKUP_FAILED' }, { status: 500 })
  if (telegramError && !['42P01', 'PGRST205'].includes(telegramError.code || '')) {
    return NextResponse.json({ error: 'ORDER_DELIVERY_LOOKUP_FAILED' }, { status: 500 })
  }

  const listingById = new Map((listings || []).map(listing => [listing.id, listing]))
  const telegramByItem = new Map((telegramCampaigns || []).map(campaign => [campaign.monetization_order_item_id, campaign]))
  const enrichedItems = (items || []).map(item => {
    const listing = item.listing_id ? listingById.get(item.listing_id) || null : null
    const campaign = item.product_code === 'telegram_channel_post' ? telegramByItem.get(item.id) || null : null
    return {
      ...item,
      listing: listing ? { id: listing.id, title: listing.title, titleRu: listing.title_ru, status: listing.status } : null,
      delivery: campaign ? {
        channel: 'https://t.me/royal_house_uz',
        status: campaign.status,
        scheduledAt: campaign.scheduled_at || item.metadata?.scheduled_at || null,
        publishedAt: campaign.finished_at || null,
        timezone: item.metadata?.scheduled_timezone || 'Asia/Tashkent',
      } : null,
    }
  })

  const campaignStatus = enrichedItems.find(item => item.delivery)?.delivery?.status || null

  return NextResponse.json({
    order,
    items: enrichedItems,
    campaignStatus,
  }, { headers: { 'Cache-Control': 'no-store' } })
}
