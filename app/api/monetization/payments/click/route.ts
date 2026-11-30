import { NextRequest, NextResponse } from 'next/server'
import { cookies } from 'next/headers'
import { serviceClient } from '@/utils/admin/auth'
import { ACCOUNT_SESSION_COOKIE, readAccountSession } from '@/utils/auth/account-session'

function getSiteUrl(request: NextRequest) {
  return (process.env.NEXT_PUBLIC_SITE_URL || process.env.APP_URL || new URL(request.url).origin).replace(/\/$/, '')
}

function safeErrorDetails(error: unknown) {
  if (error instanceof Error) return { name: error.name, message: error.message }
  if (error && typeof error === 'object') {
    const value = error as Record<string, unknown>
    return {
      name: typeof value.name === 'string' ? value.name : undefined,
      message: typeof value.message === 'string' ? value.message : undefined,
      code: typeof value.code === 'string' ? value.code : undefined,
      details: typeof value.details === 'string' ? value.details : undefined,
      hint: typeof value.hint === 'string' ? value.hint : undefined,
    }
  }
  return { message: typeof error === 'string' ? error : 'Unknown checkout error' }
}

export async function POST(request: NextRequest) {
  try {
    const cookieStore = await cookies()
    const userId = readAccountSession(cookieStore.get(ACCOUNT_SESSION_COOKIE)?.value)
    if (!userId) return NextResponse.json({ error: 'AUTH_REQUIRED' }, { status: 401 })

    const body = await request.json().catch(() => ({}))
    const orderId = typeof body.orderId === 'string' ? body.orderId.trim() : ''
    const idempotencyKey = typeof body.idempotencyKey === 'string' && body.idempotencyKey.trim()
      ? body.idempotencyKey.trim().slice(0, 128)
      : crypto.randomUUID()
    if (!orderId) return NextResponse.json({ error: 'ORDER_REQUIRED' }, { status: 400 })

    if (process.env.CLICK_ENABLED !== 'true') {
      return NextResponse.json({ error: 'CLICK_DISABLED' }, { status: 503 })
    }

    const serviceId = process.env.CLICK_SERVICE_ID?.trim()
    const merchantId = process.env.CLICK_MERCHANT_ID?.trim()
    const secretKey = process.env.CLICK_SECRET_KEY?.trim()
    if (!serviceId || !merchantId || !secretKey) {
      return NextResponse.json({ error: 'CLICK_NOT_CONFIGURED' }, { status: 503 })
    }

    const admin = serviceClient()
    // Orders are created from the signed RoyalHouse account session. Use that
    // same verified identity for payment attempts instead of Supabase auth.uid().
    const { data: attemptId, error: attemptError } = await admin.rpc('create_monetization_payment_attempt_for_account', {
      p_user_id: userId,
      p_order_id: orderId,
      p_provider: 'click',
      p_idempotency_key: idempotencyKey,
    })
    if (attemptError) {
      console.error('[Click checkout] Payment attempt creation failed', {
        code: attemptError.code,
        message: attemptError.message,
        details: attemptError.details,
        hint: attemptError.hint,
      })
      const status = /ORDER_NOT_FOUND|ORDER_NOT_PAYABLE|AUTH_REQUIRED|PAYMENT_PROVIDER_MISMATCH|INVALID_PAYMENT_IDEMPOTENCY_KEY/.test(attemptError.message) ? 400 : 500
      return NextResponse.json({ error: attemptError.message }, { status })
    }
    if (typeof attemptId !== 'string' || !attemptId) {
      console.error('[Click checkout] Payment attempt RPC returned no ID')
      return NextResponse.json({ error: 'PAYMENT_ATTEMPT_ID_MISSING' }, { status: 500 })
    }

    const { data: attempt, error: fetchError } = await admin.from('monetization_payment_attempts')
      .select('id,order_id,user_id,provider,provider_prepare_id,status,amount_uzs,currency,checkout_url')
      .eq('id', attemptId)
      .eq('user_id', userId)
      .maybeSingle()
    if (fetchError) {
      console.error('[Click checkout] Payment attempt lookup failed', {
        code: fetchError.code,
        message: fetchError.message,
        details: fetchError.details,
        hint: fetchError.hint,
      })
      return NextResponse.json({ error: 'CLICK_ATTEMPT_LOOKUP_FAILED' }, { status: 500 })
    }
    if (!attempt) return NextResponse.json({ error: 'PAYMENT_ATTEMPT_NOT_FOUND' }, { status: 404 })
    if (attempt.provider !== 'click' || attempt.currency !== 'UZS' || Number(attempt.amount_uzs) <= 0) {
      return NextResponse.json({ error: 'INVALID_CLICK_PAYMENT_ATTEMPT' }, { status: 400 })
    }
    if (attempt.status === 'paid') return NextResponse.json({ error: 'ORDER_ALREADY_PAID' }, { status: 409 })

    if (attempt.checkout_url) {
      return NextResponse.json({ attempt, checkoutUrl: attempt.checkout_url })
    }

    const params = new URLSearchParams({
      service_id: serviceId,
      merchant_id: merchantId,
      amount: String(attempt.amount_uzs),
      transaction_param: attempt.id,
      return_url: `${getSiteUrl(request)}/account/monetization/checkout?orderId=${encodeURIComponent(attempt.order_id)}`,
    })
    const checkoutUrl = `https://my.click.uz/services/pay?${params.toString()}`

    const { error: updateError } = await admin.from('monetization_payment_attempts')
      .update({ checkout_url: checkoutUrl, provider_payload: { mode: 'hosted_checkout', provider_prepare_id: attempt.provider_prepare_id } })
      .eq('id', attempt.id)
      .eq('user_id', userId)
    if (updateError) {
      console.error('[Click checkout] Failed to save checkout URL', {
        code: updateError.code,
        message: updateError.message,
        details: updateError.details,
        hint: updateError.hint,
      })
      return NextResponse.json({ error: 'CLICK_CHECKOUT_METADATA_SAVE_FAILED' }, { status: 500 })
    }

    return NextResponse.json({ attempt: { ...attempt, checkout_url: checkoutUrl }, checkoutUrl })
  } catch (error) {
    const details = safeErrorDetails(error)
    console.error('[Click checkout] Request failed', details)
    return NextResponse.json({ error: 'CLICK_CHECKOUT_FAILED', diagnostic: details.message || details.code || 'Unknown server error' }, { status: 500 })
  }
}
