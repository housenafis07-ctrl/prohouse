import { NextRequest, NextResponse } from 'next/server'
import { timingSafeEqual } from 'node:crypto'
import { serviceClient } from '@/utils/admin/auth'
import { notifyTelegramMonetizationPayment } from '@/utils/telegram/monetization-notices'
import { deliverPendingTelegramNotifications, queueTelegramNotification } from '@/utils/telegram/notifications'

type RpcRequest = {
  method?: string
  params?: Record<string, unknown>
  id?: number | string | null
}

function rpcResult(id: RpcRequest['id'], result: unknown) {
  return NextResponse.json({ jsonrpc: '2.0', id: id ?? null, result }, { status: 200 })
}

function localizedMessage(code: number, message?: string) {
  const byMessage: Record<string, { ru: string; uz: string; en: string }> = {
    'Insufficient privileges': {
      ru: 'Недостаточно привилегий для выполнения метода',
      uz: 'Metodni bajarish uchun yetarli huquq yo‘q',
      en: 'Insufficient privileges to perform the method'
    },
    'Parse error': {
      ru: 'Ошибка разбора JSON',
      uz: 'JSONni tahlil qilishda xatolik',
      en: 'JSON parse error'
    },
    'Invalid params': {
      ru: 'Неверные параметры',
      uz: 'Noto‘g‘ri parametrlar',
      en: 'Invalid parameters'
    },
    'Method not found': {
      ru: 'Метод не найден',
      uz: 'Metod topilmadi',
      en: 'Method not found'
    },
    'Payme is not configured': {
      ru: 'Payme не настроен',
      uz: 'Payme sozlanmagan',
      en: 'Payme is not configured'
    },
    'Incorrect amount': {
      ru: 'Неверная сумма',
      uz: 'Noto‘g‘ri summa',
      en: 'Incorrect amount'
    },
    'Order not found': {
      ru: 'Номер заказа не найден',
      uz: 'Buyurtma raqami topilmadi',
      en: 'Order number not found'
    },
    'Operation is not allowed': {
      ru: 'Невозможно выполнить операцию',
      uz: 'Operatsiyani bajarib bo‘lmaydi',
      en: 'Unable to perform the operation'
    },
    'Other transaction for this order is in progress': {
      ru: 'По этому заказу уже выполняется другая транзакция',
      uz: 'Bu buyurtma uchun boshqa tranzaksiya allaqachon bajarilmoqda',
      en: 'Another transaction for this order is already in progress'
    },
    'Transaction not found': {
      ru: 'Транзакция не найдена',
      uz: 'Tranzaksiya topilmadi',
      en: 'Transaction not found'
    },
    'Order has already been completed': {
      ru: 'Заказ выполнен. Невозможно отменить транзакцию',
      uz: 'Buyurtma bajarilgan. Tranzaksiyani bekor qilib bo‘lmaydi',
      en: 'Order has already been completed. The transaction cannot be cancelled'
    },
    'Payme merchant error': {
      ru: 'Внутренняя ошибка мерчанта',
      uz: 'Merchant ichki xatosi',
      en: 'Internal merchant error'
    }
  }

  if (message && byMessage[message]) return byMessage[message]

  switch (code) {
    case -32300:
      return { ru: 'Метод запроса должен быть POST', uz: 'So‘rov metodi POST bo‘lishi kerak', en: 'Request method must be POST' }
    case -32600:
      return { ru: 'Неверный RPC-запрос', uz: 'RPC so‘rovi noto‘g‘ri', en: 'Invalid RPC request' }
    case -32601:
      return { ru: 'Метод не найден', uz: 'Metod topilmadi', en: 'Method not found' }
    case -32700:
      return { ru: 'Ошибка разбора JSON', uz: 'JSONni tahlil qilishda xatolik', en: 'JSON parse error' }
    case -32504:
      return { ru: 'Недостаточно привилегий для выполнения метода', uz: 'Metodni bajarish uchun yetarli huquq yo‘q', en: 'Insufficient privileges to perform the method' }
    case -32400:
      return { ru: 'Системная ошибка', uz: 'Tizim xatosi', en: 'System error' }
    case -31001:
      return { ru: 'Неверная сумма', uz: 'Noto‘g‘ri summa', en: 'Incorrect amount' }
    case -31003:
      return { ru: 'Транзакция не найдена', uz: 'Tranzaksiya topilmadi', en: 'Transaction not found' }
    case -31007:
      return { ru: 'Заказ выполнен. Невозможно отменить транзакцию', uz: 'Buyurtma bajarilgan. Tranzaksiyani bekor qilib bo‘lmaydi', en: 'Order has already been completed. The transaction cannot be cancelled' }
    case -31008:
      return { ru: 'Невозможно выполнить операцию', uz: 'Operatsiyani bajarib bo‘lmaydi', en: 'Unable to perform the operation' }
    case -31050:
      return { ru: 'Номер заказа не найден', uz: 'Buyurtma raqami topilmadi', en: 'Order number not found' }
    default:
      return { ru: 'Внутренняя ошибка мерчанта', uz: 'Merchant ichki xatosi', en: 'Internal merchant error' }
  }
}

function rpcError(id: RpcRequest['id'], code: number, message?: string, data?: unknown) {
  return NextResponse.json({
    jsonrpc: '2.0',
    id: id ?? null,
    error: {
      code,
      message: localizedMessage(code, message),
      ...(data === undefined ? {} : { data })
    }
  }, { status: 200 })
}

function constantTimeEqual(a: string, b: string) {
  const aa = Buffer.from(a)
  const bb = Buffer.from(b)
  if (aa.length !== bb.length) return false
  return timingSafeEqual(aa, bb)
}

function authorized(request: NextRequest) {
  const configured = process.env.PAYME_MERCHANT_KEY
  if (!configured) return false
  const header = request.headers.get('authorization') || ''
  if (!header.startsWith('Basic ')) return false
  let decoded = ''
  try {
    decoded = Buffer.from(header.slice(6).trim(), 'base64').toString('utf8')
  } catch {
    return false
  }
  const separator = decoded.indexOf(':')
  if (separator < 0) return false
  const username = decoded.slice(0, separator)
  const password = decoded.slice(separator + 1)
  return username === 'Paycom' && constantTimeEqual(password, configured)
}

function errorCode(message: string) {
  if (message === 'TRANSACTION_NOT_FOUND') return -31003
  if (message === 'AMOUNT_MISMATCH') return -31001
  if (message === 'WALLET_REFUND_INSUFFICIENT_BALANCE') return -31007
  if (message === 'TRANSACTION_NOT_ALLOWED') return -31008
  if (message === 'ORDER_NOT_FOUND') return -31050
  // Supabase/Postgres can raise 22P02 when a malformed UUID reaches a UUID column.
  // Treat that as an invalid/non-existent order instead of exposing a generic
  // merchant error to Payme.
  if (message.includes('invalid input syntax for type uuid')) return -31050
  return -32400
}

function isUuid(value: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)
}

export async function POST(request: NextRequest) {
  if (!process.env.PAYME_MERCHANT_KEY) return rpcError(null, -32400, 'Payme is not configured')
  if (!authorized(request)) return rpcError(null, -32504, 'Insufficient privileges')

  let body: RpcRequest
  try {
    body = await request.json()
  } catch {
    return rpcError(null, -32700, 'Parse error')
  }

  const method = typeof body.method === 'string' ? body.method : ''
  const params = body.params || {}
  // Safe diagnostic fields only: never log Authorization, card data, or the full RPC payload.
  const diagnosticTransactionId = typeof params.id === 'string' ? params.id : undefined
  const diagnosticAccount = params.account && typeof params.account === 'object'
    ? params.account as Record<string, unknown>
    : undefined
  console.info('[payme-callback] request', {
    method,
    requestId: body.id ?? null,
    transactionId: diagnosticTransactionId,
    orderId: typeof diagnosticAccount?.order_id === 'string' ? diagnosticAccount.order_id : undefined,
    amount: Number.isFinite(Number(params.amount)) ? Number(params.amount) : undefined,
    reason: Number.isFinite(Number(params.reason)) ? Number(params.reason) : undefined,
  })
  const admin = serviceClient()

  try {
    if (method === 'CheckPerformTransaction') {
      const amount = Number(params.amount)
      const account = params.account as Record<string, unknown> | undefined
      const explicitTopupId = typeof account?.wallet_topup_id === 'string' ? account.wallet_topup_id : ''
      const orderId = typeof account?.order_id === 'string' ? account.order_id : ''
      const walletTopupId = explicitTopupId || orderId
      if (walletTopupId && isUuid(walletTopupId)) {
        const { data: topup, error: topupError } = await admin.from('wallet_topup_payments')
          .select('id,status,amount_uzs,provider').eq('id', walletTopupId).eq('provider', 'payme').maybeSingle()
        if (topupError) throw topupError
        if (topup) {
          if (Math.round(Number(topup.amount_uzs) * 100) !== amount) return rpcError(body.id, -31001, 'Incorrect amount')
          if (!['pending','processing'].includes(topup.status)) return rpcError(body.id, -31008, 'Operation is not allowed')
          return rpcResult(body.id, { allow: true })
        }
        if (explicitTopupId) return rpcError(body.id, -31050, 'Order not found', 'wallet_topup_id')
      }
      if (!orderId || !isUuid(orderId)) return rpcError(body.id, -31050, 'Order not found', 'order_id')
      const { data: rentalBooking, error: rentalError } = await admin.from('rental_bookings').select('id,status,payment_status,deposit_amount,currency,payment_expires_at').eq('id', orderId).maybeSingle()
      if (rentalError) throw rentalError
      if (rentalBooking) {
        if (rentalBooking.currency !== 'UZS' || Math.round(Number(rentalBooking.deposit_amount) * 100) !== amount) return rpcError(body.id, -31001, 'Incorrect amount')
        if (rentalBooking.status !== 'pending_payment' || rentalBooking.payment_status !== 'pending' || (rentalBooking.payment_expires_at && new Date(rentalBooking.payment_expires_at).getTime() < Date.now())) return rpcError(body.id, -31008, 'Operation is not allowed')
        return rpcResult(body.id, { allow: true })
      }
      const { data: order, error } = await admin.from('monetization_orders').select('id,status,subtotal_uzs,currency').eq('id', orderId).maybeSingle()
      if (error) throw error
      if (!order) return rpcError(body.id, -31050, 'Order not found', 'order_id')
      if (order.currency !== 'UZS' || Math.round(Number(order.subtotal_uzs) * 100) !== amount) return rpcError(body.id, -31001, 'Incorrect amount')
      if (!['pending', 'awaiting_payment'].includes(order.status)) return rpcError(body.id, -31008, 'Operation is not allowed')
      return rpcResult(body.id, { allow: true })
    }

    if (method === 'CreateTransaction') {
      const transactionId = typeof params.id === 'string' ? params.id : ''
      const time = Number(params.time)
      const amount = Number(params.amount)
      const account = params.account as Record<string, unknown> | undefined
      const explicitTopupId = typeof account?.wallet_topup_id === 'string' ? account.wallet_topup_id : ''
      const orderId = typeof account?.order_id === 'string' ? account.order_id : ''
      const walletTopupId = explicitTopupId || orderId
      if (walletTopupId && isUuid(walletTopupId)) {
        const { data: topup, error: topupError } = await admin.from('wallet_topup_payments')
          .select('id,status,amount_uzs,provider,provider_payment_id,provider_payload,created_at')
          .eq('id', walletTopupId).eq('provider', 'payme').maybeSingle()
        if (topupError) throw topupError
        if (topup) {
          if (!transactionId || !Number.isFinite(time)) return rpcError(body.id, -31008, 'Operation is not allowed')
          if (Math.round(Number(topup.amount_uzs) * 100) !== amount) return rpcError(body.id, -31001, 'Incorrect amount')
          if (topup.provider_payment_id) {
            if (topup.provider_payment_id !== transactionId) return rpcError(body.id, -31099, 'Other transaction for this order is in progress', 'order_id')
            const priorPayload = (topup.provider_payload || {}) as Record<string, any>
            const priorPayme = priorPayload.payme || {}
            return rpcResult(body.id, { create_time: Number(priorPayme.create_time || Date.now()), transaction: topup.id, state: topup.status === 'paid' ? 2 : ['cancelled', 'refund_review'].includes(topup.status) ? Number(priorPayme.state || -1) : 1 })
          }
          if (topup.status !== 'pending') return rpcError(body.id, -31008, 'Operation is not allowed')
          const createTime = Date.now()
          const providerPayload = { ...(topup.provider_payload || {}), payme: { id: transactionId, time, amount, account, create_time: createTime, state: 1 } }
          const { data: bound, error: bindError } = await admin.from('wallet_topup_payments')
            .update({ provider_payment_id: transactionId, status: 'processing', provider_payload: providerPayload, updated_at: new Date().toISOString() })
            .eq('id', topup.id).eq('status', 'pending').is('provider_payment_id', null).select('id').maybeSingle()
          if (bindError) throw bindError
          if (!bound) return rpcError(body.id, -31099, 'Other transaction for this order is in progress', 'order_id')
          return rpcResult(body.id, { create_time: createTime, transaction: topup.id, state: 1 })
        }
        if (explicitTopupId) return rpcError(body.id, -31050, 'Order not found', 'wallet_topup_id')
      }
      if (!transactionId || !orderId || !Number.isFinite(time)) return rpcError(body.id, -31008, 'Operation is not allowed')
      if (!isUuid(orderId)) return rpcError(body.id, -31050, 'Order not found', 'order_id')

      const { data: rentalBooking, error: rentalError } = await admin.from('rental_bookings').select('id,status,payment_status,deposit_amount,currency,payment_expires_at,provider_payment_id,provider_payload,created_at').eq('id', orderId).maybeSingle()
      if (rentalError) throw rentalError
      if (rentalBooking) {
        if (rentalBooking.currency !== 'UZS' || Math.round(Number(rentalBooking.deposit_amount) * 100) !== amount) return rpcError(body.id, -31001, 'Incorrect amount')
        if (rentalBooking.status !== 'pending_payment' || !['pending','processing'].includes(rentalBooking.payment_status) || (rentalBooking.payment_expires_at && new Date(rentalBooking.payment_expires_at).getTime() < Date.now())) return rpcError(body.id, -31008, 'Operation is not allowed')
        const prior = (rentalBooking.provider_payload || {}) as Record<string, any>
        const priorPayme = (prior.payme || {}) as Record<string, any>
        if (rentalBooking.provider_payment_id) {
          if (rentalBooking.provider_payment_id !== transactionId || Number(priorPayme.amount) !== amount) return rpcError(body.id, -31099, 'Other transaction for this order is in progress', 'order_id')
          return rpcResult(body.id, { create_time: Number(priorPayme.create_time || Date.now()), transaction: rentalBooking.id, state: rentalBooking.payment_status === 'paid' ? 2 : 1 })
        }
        const createTime = Date.now()
        const providerPayload = { payme: { id: transactionId, time, amount, account, create_time: createTime, state: 1 } }
        const { data: bound, error: bindError } = await admin.from('rental_bookings').update({ provider_payment_id: transactionId, payment_status: 'processing', provider_payload: providerPayload, updated_at: new Date().toISOString() }).eq('id', rentalBooking.id).eq('payment_status', 'pending').is('provider_payment_id', null).select('id').maybeSingle()
        if (bindError) throw bindError
        if (!bound) return rpcError(body.id, -31099, 'Other transaction for this order is in progress', 'order_id')
        return rpcResult(body.id, { create_time: createTime, transaction: rentalBooking.id, state: 1 })
      }

      const { data: order, error: orderError } = await admin.from('monetization_orders').select('id,user_id,status,subtotal_uzs,currency,provider').eq('id', orderId).maybeSingle()
      if (orderError) throw orderError
      if (!order) return rpcError(body.id, -31050, 'Order not found', 'order_id')
      if (order.currency !== 'UZS' || Math.round(Number(order.subtotal_uzs) * 100) !== amount) return rpcError(body.id, -31001, 'Incorrect amount')
      if (!['pending', 'awaiting_payment'].includes(order.status)) return rpcError(body.id, -31008, 'Operation is not allowed')
      if (order.provider && !['unconfigured', 'payme'].includes(order.provider)) return rpcError(body.id, -31008, 'Operation is not allowed')

      const { data: existing, error: existingError } = await admin.from('monetization_payment_attempts').select('id,order_id,user_id,provider_payment_id,status,amount_uzs,provider_payload').eq('provider', 'payme').eq('provider_payment_id', transactionId).maybeSingle()
      if (existingError) throw existingError
      if (existing) {
        const payload = (existing.provider_payload || {}) as Record<string, unknown>
        const payme = (payload.payme || {}) as Record<string, unknown>
        const originalAccount = (payme.account || {}) as Record<string, unknown>
        const originalOrderId = typeof originalAccount.order_id === 'string' ? originalAccount.order_id : ''
        const originalAmount = Number(payme.amount)

        // Payme retries CreateTransaction with the same transaction id only when
        // the request is identical. Never acknowledge a replay whose order or
        // amount differs from the transaction that was originally created.
        if (
          existing.order_id !== orderId ||
          originalOrderId !== orderId ||
          !Number.isFinite(originalAmount) ||
          originalAmount !== amount
        ) {
          return rpcError(body.id, -31001, 'Incorrect amount')
        }

        return rpcResult(body.id, {
          create_time: Number(payme.create_time || Date.now()),
          transaction: existing.id,
          state: existing.status === 'paid' ? 2 : existing.status === 'cancelled' ? Number(payme.state || -1) : 1
        })
      }

      const { data: active, error: activeError } = await admin.from('monetization_payment_attempts').select('id,status,provider_payment_id,provider_payload').eq('provider', 'payme').eq('order_id', orderId).in('status', ['pending', 'processing', 'paid']).order('created_at', { ascending: false }).limit(1).maybeSingle()
      if (activeError) throw activeError

      const createTime = Date.now()

      // Checkout creates a pending payment attempt before Payme calls
      // CreateTransaction. That attempt has no provider transaction id yet.
      // Bind the first Payme transaction to that reserved attempt instead of
      // inserting a second row (the active order/provider index intentionally
      // allows only one pending/processing attempt).
      if (active && !active.provider_payment_id) {
        const nextPayload = {
          payme: {
            id: transactionId,
            time,
            amount,
            account,
            create_time: createTime,
            state: 1
          }
        }

        const { data: bound, error: bindError } = await admin
          .from('monetization_payment_attempts')
          .update({
            provider_payment_id: transactionId,
            status: 'processing',
            provider_payload: nextPayload,
            updated_at: new Date().toISOString()
          })
          .eq('id', active.id)
          .eq('provider', 'payme')
          .eq('status', 'pending')
          .is('provider_payment_id', null)
          .select('id,provider_payment_id,status,provider_payload')
          .maybeSingle()

        if (bindError) {
          // A concurrent CreateTransaction may have claimed the pending
          // attempt first. Re-read the winner and apply normal idempotency.
          const message = bindError.message || ''
          if (!message.includes('monetization_payment_attempts_provider_payment_key')) {
            throw bindError
          }
        }

        if (bound?.provider_payment_id === transactionId) {
          return rpcResult(body.id, {
            create_time: Number((bound.provider_payload as any)?.payme?.create_time || createTime),
            transaction: bound.id,
            state: 1
          })
        }

        const { data: claimed, error: claimedError } = await admin
          .from('monetization_payment_attempts')
          .select('id,provider_payment_id,status,provider_payload')
          .eq('id', active.id)
          .maybeSingle()
        if (claimedError) throw claimedError

        if (claimed?.provider_payment_id === transactionId) {
          const claimedPayload = (claimed.provider_payload || {}) as Record<string, unknown>
          const claimedPayme = (claimedPayload.payme || {}) as Record<string, unknown>
          return rpcResult(body.id, {
            create_time: Number(claimedPayme.create_time || createTime),
            transaction: claimed.id,
            state: 1
          })
        }

        return rpcError(body.id, -31008, 'Operation is not allowed')
      }

      if (active && active.provider_payment_id && active.provider_payment_id !== transactionId) {
        return rpcError(body.id, -31008, 'Operation is not allowed')
      }

      const { error: reserveError } = await admin.from('monetization_orders')
        .update({ status: 'awaiting_payment', provider: 'payme', updated_at: new Date().toISOString() })
        .eq('id', order.id)
        .in('status', ['pending', 'awaiting_payment'])
        .in('provider', ['unconfigured', 'payme'])
      if (reserveError) throw reserveError

      const { data: attempt, error: insertError } = await admin.from('monetization_payment_attempts').insert({
        order_id: order.id,
        user_id: order.user_id,
        provider: 'payme',
        provider_payment_id: transactionId,
        status: 'processing',
        amount_uzs: order.subtotal_uzs,
        currency: order.currency,
        idempotency_key: `payme:${transactionId}`,
        provider_payload: { payme: { id: transactionId, time, amount, account, create_time: createTime, state: 1 } },
      }).select('id').single()
      if (insertError) {
        // The partial unique index reserves one active Payme transaction per
        // order. Under Payme's repeated/concurrent CreateTransaction requests,
        // the pre-check above can race and the second insert can hit that
        // unique constraint. Re-read the winner and make the retry idempotent.
        const message = insertError.message || ''
        if (message.includes('monetization_payment_attempts_active_order_provider_key')) {
          const { data: raced, error: racedError } = await admin
            .from('monetization_payment_attempts')
            .select('id,provider_payment_id,status,provider_payload')
            .eq('provider', 'payme')
            .eq('order_id', order.id)
            .in('status', ['pending', 'processing'])
            .order('created_at', { ascending: false })
            .limit(1)
            .maybeSingle()
          if (racedError) throw racedError

          if (raced?.provider_payment_id === transactionId) {
            const racedPayload = (raced.provider_payload || {}) as Record<string, unknown>
            const racedPayme = (racedPayload.payme || {}) as Record<string, unknown>
            return rpcResult(body.id, {
              create_time: Number(racedPayme.create_time || createTime),
              transaction: raced.id,
              state: 1
            })
          }

          return rpcError(body.id, -31008, 'Operation is not allowed')
        }

        throw insertError
      }

      return rpcResult(body.id, { create_time: createTime, transaction: attempt.id, state: 1 })
    }

    if (method === 'PerformTransaction') {
      const transactionId = typeof params.id === 'string' ? params.id : ''
      if (!transactionId) return rpcError(body.id, -31003, 'Transaction not found')
      const { data: rentalBooking, error: rentalError } = await admin.from('rental_bookings').select('id,listing_id,guest_id,check_in,check_out,total_amount,deposit_amount,status,payment_status,provider_payment_id,provider_payload,payment_expires_at').eq('provider_payment_id', transactionId).maybeSingle()
      if (rentalError) throw rentalError
      if (rentalBooking) {
        const payload = (rentalBooking.provider_payload || {}) as Record<string, any>
        const payme = (payload.payme || {}) as Record<string, any>
        if (rentalBooking.payment_status === 'paid') return rpcResult(body.id, { transaction: rentalBooking.id, perform_time: Number(payme.perform_time || Date.now()), state: 2 })
        if (rentalBooking.payment_status !== 'processing' || rentalBooking.status !== 'pending_payment') return rpcError(body.id, -31008, 'Operation is not allowed')
        const now = new Date()
        const nowIso = now.toISOString()
        if (rentalBooking.payment_expires_at && new Date(rentalBooking.payment_expires_at).getTime() <= now.getTime()) {
          const expiredPayload = { ...payload, expired_at: nowIso, payme: { ...payme, cancel_time: payme.cancel_time || now.getTime(), state: Number(payme.perform_time || 0) > 0 ? -2 : -1 } }
          const { error: expireError } = await admin.from('rental_bookings').update({ status: 'cancelled', payment_status: 'cancelled', provider_payload: expiredPayload, updated_at: nowIso }).eq('id', rentalBooking.id).eq('payment_status', 'processing').lte('payment_expires_at', nowIso)
          if (expireError) throw expireError
          return rpcError(body.id, -31008, 'Operation is not allowed')
        }
        const performTime = now.getTime()
        let update = admin.from('rental_bookings').update({ payment_status: 'paid', status: 'confirmed', paid_at: nowIso, provider_payload: { ...payload, payme: { ...payme, perform_time: performTime, state: 2 } }, updated_at: nowIso }).eq('id', rentalBooking.id).eq('payment_status', 'processing')
        if (rentalBooking.payment_expires_at) update = update.gt('payment_expires_at', nowIso)
        const { data: updated, error: updateError } = await update.select('id').maybeSingle()
        if (updateError) throw updateError
        if (!updated) return rpcError(body.id, -31008, 'Operation is not allowed')
        const { data: paidListing } = await admin.from('listings').select('owner_id,title').eq('id', rentalBooking.listing_id).maybeSingle()
        const paidMessage = `✅ Royalhouse — dacha avansi to‘landi\nSanalar: ${rentalBooking.check_in} — ${rentalBooking.check_out}\nTo‘langan avans: ${Number(rentalBooking.deposit_amount).toLocaleString('uz-UZ')} so‘m\nBron summasi: ${Number(rentalBooking.total_amount).toLocaleString('uz-UZ')} so‘m\nHolat: tasdiqlandi.`
        await Promise.all([
          queueTelegramNotification(admin, rentalBooking.guest_id, 'booking_paid', paidMessage),
          queueTelegramNotification(admin, paidListing?.owner_id, 'booking_paid', `✅ Royalhouse — ${paidListing?.title || 'Dacha'} uchun avans to‘landi\nSanalar: ${rentalBooking.check_in} — ${rentalBooking.check_out}\nAvans: ${Number(rentalBooking.deposit_amount).toLocaleString('uz-UZ')} so‘m\nBron tasdiqlandi.`)
        ])
        await deliverPendingTelegramNotifications(admin)
        return rpcResult(body.id, { transaction: rentalBooking.id, perform_time: performTime, state: 2 })
      }
      const { data: walletTopup, error: walletTopupError } = await admin.from('wallet_topup_payments')
        .select('id,amount_uzs,status,provider,provider_payment_id,provider_payload').eq('provider', 'payme').eq('provider_payment_id', transactionId).maybeSingle()
      if (walletTopupError) throw walletTopupError
      if (walletTopup) {
        const topupPayload = (walletTopup.provider_payload || {}) as Record<string, any>
        const payme = topupPayload.payme || {}
        if (walletTopup.status === 'paid') return rpcResult(body.id, { transaction: walletTopup.id, perform_time: Number(payme.perform_time || Date.now()), state: 2 })
        if (walletTopup.status !== 'processing' || Number(payme.amount) !== Math.round(Number(walletTopup.amount_uzs) * 100)) return rpcError(body.id, -31008, 'Operation is not allowed')
        const performTime = Date.now()
        const { data: completed, error: completeError } = await admin.rpc('complete_wallet_topup', {
          p_topup_id: walletTopup.id,
          p_provider: 'payme',
          p_provider_transaction_id: transactionId,
          p_amount_uzs: Number(walletTopup.amount_uzs),
          p_provider_payload: { ...topupPayload, payme: { ...payme, perform_time: performTime, state: 2 } },
        })
        if (completeError) throw completeError
        if (!completed?.paid) return rpcError(body.id, -31008, 'Operation is not allowed')
        return rpcResult(body.id, { transaction: walletTopup.id, perform_time: performTime, state: 2 })
      }
      const { data: attempt, error } = await admin.from('monetization_payment_attempts').select('id,order_id,status,provider_payment_id,provider_payload').eq('provider', 'payme').eq('provider_payment_id', transactionId).maybeSingle()
      if (error) throw error
      if (!attempt) return rpcError(body.id, -31003, 'Transaction not found')
      if (attempt.status === 'paid') {
        const payload = (attempt.provider_payload || {}) as Record<string, unknown>
        const payme = (payload.payme || {}) as Record<string, unknown>
        const performTime = Number(payme.perform_time || Date.now())

        // A previous PerformTransaction may have persisted the payment before
        // activation completed. Retry the idempotent activation on subsequent
        // Payme retries instead of acknowledging an unfulfilled paid order.
        const { error: orderError } = await admin.from('monetization_orders')
          .update({ status: 'paid', provider: 'payme', provider_order_id: transactionId, updated_at: new Date().toISOString() })
          .eq('id', attempt.order_id)
          .in('status', ['pending', 'awaiting_payment', 'paid'])
        if (orderError) throw orderError

        const { error: activationError } = await admin.rpc('activate_monetization_order', { p_order_id: attempt.order_id })
        if (activationError) throw activationError
        await notifyTelegramMonetizationPayment(admin, attempt.order_id)

        return rpcResult(body.id, { transaction: attempt.id, perform_time: performTime, state: 2 })
      }
      if (attempt.status !== 'processing') return rpcError(body.id, -31008, 'Operation is not allowed')

      const performTime = Date.now()
      const payload = (attempt.provider_payload || {}) as Record<string, unknown>
      const payme = (payload.payme || {}) as Record<string, unknown>
      const nextPayload = { ...payload, payme: { ...payme, perform_time: performTime, state: 2 } }
      const paidAt = new Date().toISOString()
      const { data: paidAttempt, error: updateError } = await admin.from('monetization_payment_attempts')
        .update({
          status: 'paid',
          paid_at: paidAt,
          provider_payload: nextPayload,
          updated_at: paidAt
        })
        .eq('id', attempt.id)
        .eq('status', 'processing')
        .select('id,status,provider_payload,paid_at')
        .maybeSingle()
      if (updateError) throw updateError

      // Another Payme retry may have won the processing race. In that case,
      // return the exact persisted result instead of generating a new
      // perform_time. Payme requires duplicate PerformTransaction responses
      // to match the first response.
      if (!paidAttempt) {
        const { data: current, error: currentError } = await admin
          .from('monetization_payment_attempts')
          .select('id,status,provider_payload,paid_at')
          .eq('id', attempt.id)
          .maybeSingle()
        if (currentError) throw currentError
        if (!current || current.status !== 'paid') {
          return rpcError(body.id, -31008, 'Operation is not allowed')
        }

        const currentPayload = (current.provider_payload || {}) as Record<string, unknown>
        const currentPayme = (currentPayload.payme || {}) as Record<string, unknown>
        const currentPerformTime = Number(currentPayme.perform_time || 0)

        const { error: retryOrderError } = await admin.from('monetization_orders')
          .update({
            status: 'paid',
            provider: 'payme',
            provider_order_id: transactionId,
            updated_at: new Date().toISOString()
          })
          .eq('id', attempt.order_id)
          .in('status', ['pending', 'awaiting_payment', 'paid'])
        if (retryOrderError) throw retryOrderError

        const { error: retryActivationError } = await admin.rpc('activate_monetization_order', { p_order_id: attempt.order_id })
        if (retryActivationError) throw retryActivationError

        return rpcResult(body.id, {
          transaction: current.id,
          perform_time: currentPerformTime,
          state: 2
        })
      }

      const { error: orderError } = await admin.from('monetization_orders')
        .update({
          status: 'paid',
          provider: 'payme',
          provider_order_id: transactionId,
          updated_at: new Date().toISOString()
        })
        .eq('id', attempt.order_id)
        .in('status', ['pending', 'awaiting_payment', 'paid'])
      if (orderError) throw orderError

      const { error: activationError } = await admin.rpc('activate_monetization_order', { p_order_id: attempt.order_id })
      if (activationError) throw activationError
        await notifyTelegramMonetizationPayment(admin, attempt.order_id)

      return rpcResult(body.id, { transaction: attempt.id, perform_time: performTime, state: 2 })
    }

    if (method === 'CancelTransaction') {
      const transactionId = typeof params.id === 'string' ? params.id : ''
      const reason = Number.isFinite(Number(params.reason)) ? Number(params.reason) : -1
      const { data: rentalBooking, error: rentalError } = await admin.from('rental_bookings').select('id,status,payment_status,provider_payload').eq('provider_payment_id', transactionId).maybeSingle()
      if (rentalError) throw rentalError
      if (rentalBooking) {
        const payload = (rentalBooking.provider_payload || {}) as Record<string, any>
        const payme = (payload.payme || {}) as Record<string, any>
        if (rentalBooking.payment_status === 'cancelled') return rpcResult(body.id, { transaction: rentalBooking.id, cancel_time: Number(payme.cancel_time || Date.now()), state: Number(payme.state || -1) })
        const alreadyPerformed = rentalBooking.payment_status === 'paid' || Number(payme.perform_time || 0) > 0
        const cancelTime = Date.now()
        const state = alreadyPerformed ? -2 : -1
        const { data: cancelledBooking, error: updateError } = await admin.from('rental_bookings').update({ status: 'cancelled', payment_status: 'cancelled', provider_payload: { ...payload, payme: { ...payme, cancel_reason: reason, cancel_time: cancelTime, state } }, updated_at: new Date().toISOString() }).eq('id', rentalBooking.id).in('payment_status', ['pending','processing','paid']).select('id,listing_id,guest_id,check_in,check_out,deposit_amount,total_amount').maybeSingle()
        if (updateError) throw updateError
        // Payme CancelTransaction reasons 1–4 describe technical/debit/timeout failures,
        // not a customer explicitly cancelling the booking. Reason 5 is a refund.
        // Do not send a false "customer cancelled" notification for failed payments.
        if (cancelledBooking && reason === 5) {
          const [{ data: listing }, { data: guest }] = await Promise.all([
            admin.from('listings').select('owner_id,title').eq('id', cancelledBooking.listing_id).maybeSingle(),
            admin.from('profiles').select('full_name').eq('id', cancelledBooking.guest_id).maybeSingle(),
          ])
          const dates = `${cancelledBooking.check_in} — ${cancelledBooking.check_out}`
          const amount = Number(cancelledBooking.deposit_amount).toLocaleString('uz-UZ')
          await Promise.all([
            queueTelegramNotification(admin, cancelledBooking.guest_id, 'booking_cancelled', `↩️ Royalhouse — Payme avansi qaytarildi yoki to‘lov bekor qilindi\nDacha: ${listing?.title || 'Dacha'}\nSanalar: ${dates}\nAvans: ${amount} so‘m\nHolat: Payme qaytarish/bekor qilish amali.`),
            queueTelegramNotification(admin, listing?.owner_id, 'booking_cancelled', `↩️ Royalhouse — Payme bron to‘lovi qaytarildi yoki bekor qilindi\nDacha: ${listing?.title || 'Dacha'}\nMijoz: ${guest?.full_name || 'Mijoz'}\nSanalar: ${dates}\nAvans: ${amount} so‘m\nHolat: Payme qaytarish/bekor qilish amali.`),
          ])
          await deliverPendingTelegramNotifications(admin)
        }
        return rpcResult(body.id, { transaction: rentalBooking.id, cancel_time: cancelTime, state })
      }
      const { data: walletTopup, error: walletTopupError } = await admin.from('wallet_topup_payments')
        .select('id,status,amount_uzs,provider_payload').eq('provider', 'payme').eq('provider_payment_id', transactionId).maybeSingle()
      if (walletTopupError) throw walletTopupError
      if (walletTopup) {
        const payload = (walletTopup.provider_payload || {}) as Record<string, any>
        const payme = payload.payme || {}
        if (walletTopup.status === 'cancelled' || walletTopup.status === 'refund_review') {
          if (walletTopup.status === 'refund_review') {
            console.error('[payme-wallet-refund-review] top-up requires manual review', { topupId: walletTopup.id, transactionId, amountUzs: Number(walletTopup.amount_uzs) })
          }
          return rpcResult(body.id, { transaction: walletTopup.id, cancel_time: Number(payme.cancel_time || Date.now()), state: Number(payme.state || -1) })
        }
        const cancelTime = Date.now()
        const alreadyPerformed = walletTopup.status === 'paid' || Number(payme.perform_time || 0) > 0
        const state = alreadyPerformed ? -2 : -1
        const nextPayload = { ...payload, payme: { ...payme, cancel_reason: reason, cancel_time: cancelTime, state } }
        const { data: cancelled, error: cancelError } = await admin.rpc('cancel_wallet_topup', {
          p_topup_id: walletTopup.id,
          p_provider: 'payme',
          p_provider_transaction_id: transactionId,
          p_cancel_reason: reason,
          p_provider_payload: nextPayload,
        })
        if (cancelError) throw cancelError
        if (!cancelled?.cancelled) return rpcError(body.id, -31008, 'Operation is not allowed')
        if (cancelled.requires_admin_review) {
          console.error('[payme-wallet-refund-review] top-up funds were already spent; balance left unchanged for admin review', {
            topupId: walletTopup.id,
            transactionId,
            cancelReason: reason,
          })
        }
        return rpcResult(body.id, { transaction: walletTopup.id, cancel_time: cancelTime, state })
      }
      const { data: attempt, error } = await admin.from('monetization_payment_attempts').select('id,order_id,status,provider_payload,paid_at').eq('provider', 'payme').eq('provider_payment_id', transactionId).maybeSingle()
      if (error) throw error
      if (!attempt) return rpcError(body.id, -31003, 'Transaction not found')
      const payload = (attempt.provider_payload || {}) as Record<string, unknown>
      const payme = (payload.payme || {}) as Record<string, unknown>

      // Payme has two cancellation states:
      // -1 = cancelled before PerformTransaction
      // -2 = cancelled after PerformTransaction.
      // The sandbox explicitly verifies the latter and expects CheckTransaction
      // to expose cancel_time, state=-2 and the original cancellation reason.
      const alreadyPerformed = Number(payme.perform_time || 0) > 0 || attempt.status === 'paid'

      // Payme may retry CancelTransaction. Return the same persisted values.
      if (attempt.status === 'cancelled') {
        const cancelTime = Number(payme.cancel_time || 0)
        const state = Number(payme.state || -1)
        return rpcResult(body.id, {
          transaction: attempt.id,
          cancel_time: cancelTime,
          state,
        })
      }

      const cancelTime = Date.now()
      const state = alreadyPerformed ? -2 : -1
      const nextPayload = {
        ...payload,
        payme: {
          ...payme,
          cancel_reason: reason,
          cancel_time: cancelTime,
          state,
        }
      }

      const { data: cancelledAttempt, error: updateError } = await admin.from('monetization_payment_attempts')
        .update({
          status: 'cancelled',
          provider_payload: nextPayload,
          updated_at: new Date().toISOString()
        })
        .eq('id', attempt.id)
        .in('status', ['pending', 'processing', 'paid'])
        .select('id,status,provider_payload,paid_at')
        .maybeSingle()
      if (updateError) throw updateError

      // Another Payme retry may have won the race. Return the persisted
      // cancellation result instead of generating a second cancel_time.
      if (!cancelledAttempt) {
        const { data: current, error: currentError } = await admin
          .from('monetization_payment_attempts')
          .select('id,status,provider_payload,paid_at')
          .eq('id', attempt.id)
          .maybeSingle()
        if (currentError) throw currentError
        if (!current || current.status !== 'cancelled') {
          return rpcError(body.id, -31008, 'Operation is not allowed')
        }

        const currentPayload = (current.provider_payload || {}) as Record<string, unknown>
        const currentPayme = (currentPayload.payme || {}) as Record<string, unknown>
        return rpcResult(body.id, {
          transaction: current.id,
          cancel_time: Number(currentPayme.cancel_time || 0),
          state: Number(currentPayme.state || -1),
        })
      }

      if (alreadyPerformed) {
        // A performed Payme transaction has already activated the order.
        // Cancellation must revoke that activation as well as the payment state.
        const { error: orderError } = await admin.from('monetization_orders')
          .update({
            status: 'cancelled',
            updated_at: new Date().toISOString()
          })
          .eq('id', attempt.order_id)
          .eq('status', 'paid')
        if (orderError) throw orderError

        const { data: items, error: itemsError } = await admin
          .from('monetization_order_items')
          .select('id,listing_id,product_code')
          .eq('order_id', attempt.order_id)
        if (itemsError) throw itemsError

        for (const item of items || []) {
          const { error: entitlementError } = await admin.from('monetization_entitlements')
            .update({
              // Entitlements do not allow a `cancelled` status; revoked is the
              // schema-supported terminal state for a performed entitlement.
              status: 'revoked',
              quantity_remaining: 0,
              updated_at: new Date().toISOString()
            })
            .eq('order_item_id', item.id)
            .eq('status', 'active')
          if (entitlementError) throw entitlementError

          if (item.listing_id) {
            const paidAt = attempt.status === 'paid' ? (attempt as any).paid_at : null
            const startFloor = paidAt ? new Date(paidAt).getTime() - 60_000 : Date.now() - 60_000
            const { error: promotionError } = await admin.from('listing_promotions')
              .update({ status: 'cancelled' })
              .eq('listing_id', item.listing_id)
              .eq('product_code', item.product_code)
              .eq('status', 'active')
              .gte('starts_at', new Date(startFloor).toISOString())
            if (promotionError) throw promotionError

            const { error: listingError } = await admin.from('listings')
              .update({
                promoted_until: null,
                promotion_rank: 0,
                promotion_badge: null,
                is_featured: false
              })
              .eq('id', item.listing_id)
            if (listingError) throw listingError
          }
        }
      }

      return rpcResult(body.id, { transaction: attempt.id, cancel_time: cancelTime, state })
    }

    if (method === 'GetStatement') {
      const from = Number(params.from)
      const to = Number(params.to)
      if (!Number.isFinite(from) || !Number.isFinite(to) || from > to) {
        return rpcError(body.id, -32602, 'Invalid params')
      }

      const { data: attempts, error } = await admin
        .from('monetization_payment_attempts')
        .select('id,provider_payment_id,status,amount_uzs,provider_payload,created_at')
        .eq('provider', 'payme')
        .order('created_at', { ascending: true })

      if (error) throw error

      const { data: topups, error: topupError } = await admin.from('wallet_topup_payments')
        .select('id,provider_payment_id,status,amount_uzs,provider_payload,created_at')
        .eq('provider', 'payme').order('created_at', { ascending: true })
      if (topupError) throw topupError

      const transactions = (attempts || [])
        .map((attempt: any) => {
          const payload = (attempt.provider_payload || {}) as Record<string, unknown>
          const payme = (payload.payme || {}) as Record<string, unknown>
          const time = Number(payme.time || payme.create_time || new Date(attempt.created_at).getTime())
          const state = attempt.status === 'paid'
            ? 2
            : attempt.status === 'cancelled'
              ? Number(payme.state || (Number(payme.perform_time || 0) > 0 ? -2 : -1))
              : 1

          return {
            id: attempt.provider_payment_id,
            time,
            amount: Number(payme.amount || Math.round(Number(attempt.amount_uzs) * 100)),
            account: payme.account || {},
            create_time: Number(payme.create_time || new Date(attempt.created_at).getTime()),
            perform_time: Number(payme.perform_time || 0),
            cancel_time: Number(payme.cancel_time || 0),
            transaction: attempt.id,
            state,
            reason: payme.cancel_reason ?? null,
          }
        })
        .filter((transaction: any) => transaction.id && transaction.time >= from && transaction.time <= to)

      const walletTransactions = (topups || []).map((topup: any) => {
        const payload = (topup.provider_payload || {}) as Record<string, any>
        const payme = payload.payme || {}
        const time = Number(payme.time || payme.create_time || new Date(topup.created_at).getTime())
        return {
          id: topup.provider_payment_id,
          time,
          amount: Number(payme.amount || Math.round(Number(topup.amount_uzs) * 100)),
          account: payme.account || { order_id: topup.id },
          create_time: Number(payme.create_time || new Date(topup.created_at).getTime()),
          perform_time: Number(payme.perform_time || 0),
          cancel_time: Number(payme.cancel_time || 0),
          transaction: topup.id,
          state: topup.status === 'paid' ? 2 : ['cancelled', 'refund_review'].includes(topup.status) ? Number(payme.state || -1) : 1,
          reason: payme.cancel_reason ?? null,
        }
      }).filter((transaction: any) => transaction.id && transaction.time >= from && transaction.time <= to)

      return rpcResult(body.id, { transactions: [...transactions, ...walletTransactions].sort((a, b) => a.time - b.time) })
    }

    if (method === 'CheckTransaction') {
      const transactionId = typeof params.id === 'string' ? params.id : ''
      const { data: rentalBooking, error: rentalError } = await admin.from('rental_bookings').select('id,status,payment_status,provider_payload,created_at').eq('provider_payment_id', transactionId).maybeSingle()
      if (rentalError) throw rentalError
      if (rentalBooking) {
        const payload = (rentalBooking.provider_payload || {}) as Record<string, any>
        const payme = (payload.payme || {}) as Record<string, any>
        const state = rentalBooking.payment_status === 'paid' ? 2 : rentalBooking.payment_status === 'cancelled' ? Number(payme.state || -1) : 1
        return rpcResult(body.id, { create_time: Number(payme.create_time || new Date(rentalBooking.created_at).getTime()), perform_time: Number(payme.perform_time || 0), cancel_time: Number(payme.cancel_time || 0), transaction: rentalBooking.id, state, reason: payme.cancel_reason ?? null })
      }
      const { data: walletTopup, error: walletTopupError } = await admin.from('wallet_topup_payments')
        .select('id,status,provider_payload,created_at').eq('provider', 'payme').eq('provider_payment_id', transactionId).maybeSingle()
      if (walletTopupError) throw walletTopupError
      if (walletTopup) {
        const payload = (walletTopup.provider_payload || {}) as Record<string, any>
        const payme = payload.payme || {}
        const state = walletTopup.status === 'paid' ? 2 : ['cancelled', 'refund_review'].includes(walletTopup.status) ? Number(payme.state || -1) : 1
        return rpcResult(body.id, { create_time: Number(payme.create_time || new Date(walletTopup.created_at).getTime()), perform_time: Number(payme.perform_time || 0), cancel_time: Number(payme.cancel_time || 0), transaction: walletTopup.id, state, reason: payme.cancel_reason ?? null })
      }
      const { data: attempt, error } = await admin.from('monetization_payment_attempts').select('id,status,provider_payload,created_at').eq('provider', 'payme').eq('provider_payment_id', transactionId).maybeSingle()
      if (error) throw error
      if (!attempt) return rpcError(body.id, -31003, 'Transaction not found')
      const payload = (attempt.provider_payload || {}) as Record<string, unknown>
      const payme = (payload.payme || {}) as Record<string, unknown>
      const state = attempt.status === 'paid' ? 2 : attempt.status === 'cancelled' ? Number(payme.state || -1) : 1
      return rpcResult(body.id, { create_time: Number(payme.create_time || new Date(attempt.created_at).getTime()), perform_time: Number(payme.perform_time || 0), cancel_time: Number(payme.cancel_time || 0), transaction: attempt.id, state, reason: payme.cancel_reason ?? null })
    }

    return rpcError(body.id, -32601, 'Method not found', method)
  } catch (e) {
    const message = e instanceof Error ? e.message : 'Payme merchant error'
    // Keep the internal cause in server logs for diagnosis, but never expose it to Payme.
    console.error('[payme-callback] handler error', {
      method: typeof body.method === 'string' ? body.method : 'unknown',
      requestId: body.id ?? null,
      transactionId: body.params && typeof body.params.id === 'string' ? body.params.id : undefined,
      error: message,
    })
    return rpcError(body.id, errorCode(message), undefined)
  }
}

export async function GET() {
  return rpcError(null, -32300, 'Request method must be POST')
}
