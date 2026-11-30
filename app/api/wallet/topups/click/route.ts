import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/utils/supabase/server'
import { serviceClient } from '@/utils/admin/auth'

function siteUrl(request: NextRequest) {
  return (process.env.NEXT_PUBLIC_SITE_URL || process.env.APP_URL || new URL(request.url).origin).replace(/\/$/, '')
}

export async function POST(request: NextRequest) {
  try {
    const supabase = await createClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return NextResponse.json({ error: 'AUTH_REQUIRED' }, { status: 401 })
    if (process.env.CLICK_ENABLED !== 'true') return NextResponse.json({ error: 'CLICK_DISABLED' }, { status: 503 })

    const serviceId = process.env.CLICK_SERVICE_ID?.trim()
    const merchantId = process.env.CLICK_MERCHANT_ID?.trim()
    const secretKey = process.env.CLICK_SECRET_KEY?.trim()
    if (!serviceId || !merchantId || !secretKey) return NextResponse.json({ error: 'CLICK_NOT_CONFIGURED' }, { status: 503 })

    const body = await request.json().catch(() => ({}))
    const amount = Number(body.amount)
    if (!Number.isSafeInteger(amount) || amount < 10000 || amount > 50000000) {
      return NextResponse.json({ error: 'INVALID_TOPUP_AMOUNT' }, { status: 400 })
    }

    const { data: topup, error } = await supabase.rpc('create_wallet_topup', { p_amount_uzs: amount, p_provider: 'click' })
    if (error) throw error
    if (!topup?.id) throw new Error('TOPUP_CREATE_FAILED')

    const checkoutUrl = `https://my.click.uz/services/pay?${new URLSearchParams({
      service_id: serviceId,
      merchant_id: merchantId,
      amount: String(amount),
      transaction_param: topup.id,
      return_url: `${siteUrl(request)}/account/wallet?topup=${encodeURIComponent(topup.id)}`,
    }).toString()}`

    const admin = serviceClient()
    const { error: updateError } = await admin.from('wallet_topup_payments')
      .update({ checkout_url: checkoutUrl, provider_payload: { mode: 'hosted_checkout' }, updated_at: new Date().toISOString() })
      .eq('id', topup.id).eq('user_id', user.id)
    if (updateError) throw updateError

    return NextResponse.json({ topupId: topup.id, checkoutUrl, amount })
  } catch (error) {
    console.error('[wallet-topup-click] failed', error)
    return NextResponse.json({ error: error instanceof Error ? error.message : 'CLICK_TOPUP_FAILED' }, { status: 500 })
  }
}
