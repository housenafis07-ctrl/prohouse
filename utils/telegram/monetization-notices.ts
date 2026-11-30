import type { SupabaseClient } from '@supabase/supabase-js'
import { deliverPendingTelegramNotifications } from '@/utils/telegram/notifications'

async function queueOnce(
  db: SupabaseClient,
  profileId: string | null | undefined,
  eventType: string,
  message: string,
  dedupeKey: string,
) {
  if (!profileId) return false
  try {
    const { data: link, error: linkError } = await db
      .from('telegram_user_links')
      .select('profile_id')
      .eq('profile_id', profileId)
      .maybeSingle()
    if (linkError) throw linkError
    if (!link) return false
    const { error } = await db.from('telegram_notification_queue').upsert({
      profile_id: profileId,
      event_type: eventType,
      message: message.slice(0, 3500),
      dedupe_key: dedupeKey,
    }, { onConflict: 'dedupe_key', ignoreDuplicates: true })
    if (error) throw error
    return true
  } catch (error) {
    // Notification failures must never reverse an already confirmed payment/publication.
    console.error('[RoyalHouse monetization Telegram notice] Queue failed', { eventType, error })
    return false
  }
}

function formatTashkentTime(value: unknown) {
  if (!value) return 'To‘lovdan so‘ng imkon qadar tez'
  const date = new Date(String(value))
  if (!Number.isFinite(date.getTime())) return 'Tanlangan vaqt'
  return new Intl.DateTimeFormat('uz-UZ', {
    timeZone: 'Asia/Tashkent', dateStyle: 'medium', timeStyle: 'short',
  }).format(date)
}

export async function notifyTelegramMonetizationPayment(db: SupabaseClient, orderId: string) {
  try {
    const { data: order, error: orderError } = await db.from('monetization_orders')
      .select('id,user_id,status,subtotal_uzs,currency')
      .eq('id', orderId).maybeSingle()
    if (orderError) throw orderError
    if (!order || order.status !== 'paid') return { sent: 0, failed: 0 }

    const { data: item, error: itemError } = await db.from('monetization_order_items')
      .select('id,product_code,listing_id,metadata')
      .eq('order_id', orderId).eq('product_code', 'telegram_channel_post').maybeSingle()
    if (itemError) throw itemError
    if (!item) return { sent: 0, failed: 0 }

    const { data: listing } = item.listing_id
      ? await db.from('listings').select('title').eq('id', item.listing_id).maybeSingle()
      : { data: null }
    const scheduledAt = item.metadata?.scheduled_at || null
    const amount = Number(order.subtotal_uzs || 0).toLocaleString('uz-UZ')
    const message = [
      '✅ To‘lov muvaffaqiyatli amalga oshirildi!',
      'RoyalHouse Telegram kanaliga e’lon joylashtirish xizmati uchun to‘lovingiz qabul qilindi.',
      '',
      '🏠 E’lon: ' + (listing?.title || 'Sizning e’loningiz'),
      '💳 To‘lov: ' + amount + ' ' + (order.currency === 'UZS' ? 'so‘m' : String(order.currency || '')),
      '🕒 Joylashtirish vaqti: ' + formatTashkentTime(scheduledAt),
      '📢 Kanal: https://t.me/royal_house_uz',
      '',
      'E’loningiz tanlangan vaqtda avtomatik joylashtiriladi.',
    ].join('\n')
    await queueOnce(db, order.user_id, 'monetization_payment_paid', message, 'monetization-payment:' + order.id)
    return await deliverPendingTelegramNotifications(db, 20)
  } catch (error) {
    console.error('[RoyalHouse monetization Telegram notice] Payment notice failed', { orderId, error })
    return { sent: 0, failed: 1 }
  }
}

export async function notifyTelegramMonetizationPublication(
  db: SupabaseClient,
  campaignId: string,
  status: 'sent' | 'failed',
  channelPostUrl?: string | null,
  errorText?: string | null,
) {
  try {
    const { data: campaign, error: campaignError } = await db.from('telegram_broadcast_campaigns')
      .select('id,monetization_order_item_id')
      .eq('id', campaignId).maybeSingle()
    if (campaignError) throw campaignError
    if (!campaign?.monetization_order_item_id) return { sent: 0, failed: 0 }

    const { data: item, error: itemError } = await db.from('monetization_order_items')
      .select('id,order_id,listing_id,metadata')
      .eq('id', campaign.monetization_order_item_id).maybeSingle()
    if (itemError) throw itemError
    if (!item) return { sent: 0, failed: 0 }

    const { data: order, error: orderError } = await db.from('monetization_orders')
      .select('id,user_id,status')
      .eq('id', item.order_id).maybeSingle()
    if (orderError) throw orderError
    if (!order || order.status !== 'paid') return { sent: 0, failed: 0 }

    const { data: listing } = item.listing_id
      ? await db.from('listings').select('title').eq('id', item.listing_id).maybeSingle()
      : { data: null }

    const message = status === 'sent'
      ? [
          '🎉 E’loningiz Telegram kanaliga muvaffaqiyatli joylashtirildi!',
          '',
          '🏠 E’lon: ' + (listing?.title || 'Sizning e’loningiz'),
          '📢 Kanal: @Royal_house_uz',
          channelPostUrl ? '🔗 Kanalda ko‘rish: ' + channelPostUrl : '🔗 Kanal: https://t.me/royal_house_uz',
          '🌐 Saytda ko‘rish: ' + (item.listing_id ? 'https://royalhouse.uz/listings/' + item.listing_id : 'https://royalhouse.uz'),
        ].join('\n')
      : [
          '⚠️ To‘lovingiz qabul qilingan, ammo e’lonni Telegram kanaliga joylashtirishda texnik muammo yuz berdi.',
          '',
          '🏠 E’lon: ' + (listing?.title || 'Sizning e’loningiz'),
          'To‘lovingiz bekor qilinmadi. Administrator muammoni tekshirmoqda.',
          'Administrator muammoni tekshirmoqda. Iltimos, birozdan so‘ng qayta urinib ko‘ring yoki qo‘llab-quvvatlash xizmatiga murojaat qiling.',
        ].filter(Boolean).join('\n')

    const eventType = status === 'sent' ? 'monetization_publication_sent' : 'monetization_publication_failed'
    await queueOnce(db, order.user_id, eventType, message,
      'monetization-publication:' + campaignId + ':' + status)
    return await deliverPendingTelegramNotifications(db, 20)
  } catch (error) {
    console.error('[RoyalHouse monetization Telegram notice] Publication notice failed', { campaignId, status, error })
    return { sent: 0, failed: 1 }
  }
}
