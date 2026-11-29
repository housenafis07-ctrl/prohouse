import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/utils/supabase/server'
import { serviceClient } from '@/utils/admin/auth'

export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'AUTH_REQUIRED' }, { status: 401 })

  const { id } = await params
  const { data, error } = await supabase
    .from('monetization_orders')
    .select('id,status,subtotal_uzs,currency,provider,provider_order_id,created_at,updated_at')
    .eq('id', id)
    .eq('user_id', user.id)
    .maybeSingle()

  if (error) return NextResponse.json({ error: error.message }, { status: 400 })
  if (!data) return NextResponse.json({ error: 'ORDER_NOT_FOUND' }, { status: 404 })

  const admin = serviceClient()
  const { data: item } = await admin
    .from('monetization_order_items')
    .select('id,product_code,listing_id,metadata')
    .eq('order_id', id)
    .eq('product_code', 'telegram_channel_post')
    .maybeSingle()

  let publication: Record<string, unknown> | null = null
  if (item) {
    const [{ data: listing }, { data: campaign }] = await Promise.all([
      item.listing_id
        ? admin.from('listings').select('id,title').eq('id', item.listing_id).maybeSingle()
        : Promise.resolve({ data: null }),
      admin.from('telegram_broadcast_campaigns')
        .select('id,status,scheduled_at,finished_at')
        .eq('monetization_order_item_id', item.id)
        .maybeSingle(),
    ])
    const scheduledAt = item.metadata?.scheduled_at || campaign?.scheduled_at || null
    publication = {
      listingTitle: listing?.title || null,
      scheduledAt,
      timezone: item.metadata?.scheduled_timezone || 'Asia/Tashkent',
      campaignStatus: campaign?.status || (data.status === 'paid' ? 'queued' : null),
      publishedAt: campaign?.finished_at || null,
      channelUrl: 'https://t.me/royal_house_uz',
    }
  }

  return NextResponse.json({ order: data, publication }, { headers: { 'Cache-Control': 'no-store' } })
}
