import { NextResponse } from 'next/server'
import { cookies } from 'next/headers'
import { serviceClient } from '@/utils/admin/auth'
import { ACCOUNT_SESSION_COOKIE, readAccountSession } from '@/utils/auth/account-session'

export const dynamic = 'force-dynamic'
export const revalidate = 0

export async function GET() {
  const cookieStore = await cookies()
  const userId = readAccountSession(cookieStore.get(ACCOUNT_SESSION_COOKIE)?.value)
  if (!userId) return NextResponse.json({ error: 'AUTH_REQUIRED' }, { status: 401 })

  const db = serviceClient()
  const { data: orders, error } = await db.from('monetization_orders')
    .select('id,status,subtotal_uzs,currency,provider,created_at,updated_at')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .limit(50)
  if (error) return NextResponse.json({ error: 'ORDERS_LOOKUP_FAILED' }, { status: 500 })

  const orderIds = (orders || []).map(order => order.id)
  if (!orderIds.length) return NextResponse.json({ orders: [] }, { headers: { 'Cache-Control': 'no-store' } })

  const { data: items, error: itemsError } = await db.from('monetization_order_items')
    .select('id,order_id,product_code,listing_id,quantity,unit_price_uzs,metadata')
    .in('order_id', orderIds)
  if (itemsError) return NextResponse.json({ error: 'ORDER_ITEMS_LOOKUP_FAILED' }, { status: 500 })

  const productCodes = [...new Set((items || []).map(item => item.product_code))]
  const listingIds = [...new Set((items || []).map(item => item.listing_id).filter(Boolean))]
  const [{ data: products, error: productsError }, { data: listings, error: listingsError }] = await Promise.all([
    productCodes.length ? db.from('monetization_products').select('code,name,name_ru,product_type').in('code', productCodes) : Promise.resolve({ data: [], error: null }),
    listingIds.length ? db.from('listings').select('id,title,title_ru').in('id', listingIds) : Promise.resolve({ data: [], error: null }),
  ])
  if (productsError || listingsError) return NextResponse.json({ error: 'ORDER_DETAILS_LOOKUP_FAILED' }, { status: 500 })

  const productMap = new Map((products || []).map(product => [product.code, product]))
  const listingMap = new Map((listings || []).map(listing => [listing.id, listing]))
  const itemsByOrder = new Map<string, any[]>()
  for (const item of items || []) {
    const list = itemsByOrder.get(item.order_id) || []
    list.push({
      ...item,
      product: productMap.get(item.product_code) || null,
      listing: item.listing_id ? listingMap.get(item.listing_id) || null : null,
    })
    itemsByOrder.set(item.order_id, list)
  }

  return NextResponse.json({
    orders: (orders || []).map(order => ({ ...order, items: itemsByOrder.get(order.id) || [] })),
  }, { headers: { 'Cache-Control': 'no-store' } })
}
