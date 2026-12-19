import { NextRequest, NextResponse } from 'next/server'
import { cookies } from 'next/headers'
import { serviceClient } from '@/utils/admin/auth'
import { ACCOUNT_SESSION_COOKIE, readAccountSession } from '@/utils/auth/account-session'
import { notifyTelegramMonetizationPayment } from '@/utils/telegram/monetization-notices'

export async function POST(request: NextRequest) {
  try {
    const cookieStore = await cookies()
    const userId = readAccountSession(cookieStore.get(ACCOUNT_SESSION_COOKIE)?.value)
    if (!userId) return NextResponse.json({ error: 'AUTH_REQUIRED' }, { status: 401 })

    const body = await request.json().catch(() => ({}))
    const orderId = typeof body.orderId === 'string' ? body.orderId : ''
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(orderId)) {
      return NextResponse.json({ error: 'INVALID_ORDER_ID' }, { status: 400 })
    }

    const admin = serviceClient()
    const { data, error } = await admin.rpc('pay_monetization_order_from_wallet', {
      p_order_id: orderId,
      p_user_id: userId,
    })
    if (error) {
      const message = error.message || 'WALLET_PAYMENT_FAILED'
      const status = /ORDER_NOT_FOUND|ORDER_NOT_PAYABLE|WALLET_NOT_FOUND|INSUFFICIENT_BALANCE|ORDER_PRODUCT_NOT_SUPPORTED|ORDER_ITEMS_NOT_FOUND|INSTAGRAM_LISTING_NOT_ELIGIBLE/.test(message) ? 400 : 500
      return NextResponse.json({ error: message }, { status })
    }
    if (!data?.paid) return NextResponse.json({ error: 'WALLET_PAYMENT_NOT_COMPLETED' }, { status: 409 })

    await notifyTelegramMonetizationPayment(admin, orderId)
    return NextResponse.json({ ok: true, paid: true, orderId, balance: Number(data.balance), alreadyPaid: Boolean(data.already_paid) })
  } catch (error) {
    console.error('[monetization/wallet-pay] failed', error)
    return NextResponse.json({ error: error instanceof Error ? error.message : 'WALLET_PAYMENT_FAILED' }, { status: 500 })
  }
}
