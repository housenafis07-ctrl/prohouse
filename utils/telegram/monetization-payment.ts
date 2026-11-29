import type { SupabaseClient } from '@supabase/supabase-js'
import { deliverPendingTelegramNotifications } from '@/utils/telegram/notifications'

/** Flush payment notices queued by the database paid-status trigger. */
export async function deliverMonetizationPaymentNotice(db: SupabaseClient) {
  try {
    return await deliverPendingTelegramNotifications(db, 20)
  } catch (error) {
    // Payment confirmation is already authoritative; notification delivery is best effort.
    console.error('[Monetization payment Telegram notice] Delivery failed', error)
    return { sent: 0, failed: 1 }
  }
}
