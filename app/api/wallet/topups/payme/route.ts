import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/utils/supabase/server'
import { serviceClient } from '@/utils/admin/auth'

function siteUrl(request: NextRequest) {
  return (process.env.NEXT_PUBLIC_SITE_URL || process.env.APP_URL || new URL(request.url).origin).replace(/\/$/, '')
}

function checkoutUrl(params: Record<string, string>) {
  const raw = Object.entries(params).map(([key, value]) => `${key}=${value}`).join(';')
  return `https://checkout.paycom.uz/${Buffer.from(raw, 'utf8').toString('base64')}`
}

export async function POST(request: NextRequest) {
  try {
    const supabase = await createClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return NextResponse.json({ error: 'AUTH_REQUIRED' }, { status: 401 })

    const merchantId = process.env.PAYME_MERCHANT_ID?.trim()
    if (!merchantId || !process.env.PAYME_MERCHANT_KEY) return NextResponse.json({ error: 'PAYME_NOT_CONFIGURED' }, { status: 503 })

    const body = await request.json().catch(() => ({}))
    const amount = Number(body.amount)
    if (!Number.isSafeInteger(amount) || amount < 10000 || amount > 50000000) {
      return NextResponse.json({ error: 'INVALID_TOPUP_AMOUNT' }, { status: 400 })
    }

    const { data: topup, error } = await supabase.rpc('create_wallet_topup', { p_amount_uzs: amount, p_provider: 'payme' })
    if (error) throw error
    if (!topup?.id) throw new Error('TOPUP_CREATE_FAILED')

    const callback = `${siteUrl(request)}/account/wallet?topup=${encodeURIComponent(topup.id)}`
    const url = checkoutUrl({
      m: merchantId,
      'ac.wallet_topup_id': topup.id,
      a: String(amount * 100),
      l: 'uz',
      c: callback,
      ct: '15000',
      cr: '860',
    })

    const admin = serviceClient()
    const { error: updateError } = await admin.from('wallet_topup_payments')
      .update({ checkout_url: url, provider_payload: { mode: 'hosted_checkout_get', callback }, updated_at: new Date().toISOString() })
      .eq('id', topup.id).eq('user_id', user.id)
    if (updateError) throw updateError

    return NextResponse.json({ topupId: topup.id, checkoutUrl: url, amount })
  } catch (error) {
    console.error('[wallet-topup-payme] failed', error)
    return NextResponse.json({ error: error instanceof Error ? error.message : 'PAYME_TOPUP_FAILED' }, { status: 500 })
  }
}
