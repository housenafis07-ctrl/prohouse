import { NextResponse } from 'next/server'
import { requireSuperAdmin, serviceClient } from '@/utils/admin/auth'

export const dynamic = 'force-dynamic'
export const revalidate = 0

export async function GET() {
  const { admin, error } = await requireSuperAdmin()
  if (error || !admin) return NextResponse.json({ error }, { status: error === 'Unauthorized' ? 401 : 403 })

  try {
    const db = serviceClient()
    const { data: rows, error: queryError } = await db.from('wallet_topup_payments')
      .select('id,user_id,wallet_id,amount_uzs,provider,provider_payment_id,provider_prepare_id,status,provider_payload,paid_at,created_at,updated_at')
      .eq('status', 'refund_review')
      .order('updated_at', { ascending: false })
      .limit(200)
    if (queryError) {
      if (queryError.code === '42P01' || queryError.code === 'PGRST205') {
        return NextResponse.json({ items: [], migrationReady: false, message: 'Wallet top-up migratsiyasi Production bazasiga hali qo‘llanmagan.' }, { headers: { 'Cache-Control': 'no-store' } })
      }
      throw queryError
    }

    const userIds = [...new Set((rows || []).map(row => row.user_id).filter(Boolean))]
    const profiles: any[] = []
    for (let offset = 0; offset < userIds.length; offset += 200) {
      const { data, error: profileError } = await db.from('profiles')
        .select('id,full_name,company_name,phone')
        .in('id', userIds.slice(offset, offset + 200))
      if (profileError) throw profileError
      profiles.push(...(data || []))
    }
    const profileMap = new Map(profiles.map(profile => [profile.id, profile]))
    const items = (rows || []).map(row => {
      const profile: any = profileMap.get(row.user_id)
      const payload = (row.provider_payload || {}) as Record<string, any>
      const payme = payload.payme || {}
      return {
        id: row.id, user_id: row.user_id, wallet_id: row.wallet_id,
        customer_name: profile?.full_name || profile?.company_name || 'Noma’lum foydalanuvchi',
        customer_phone: profile?.phone || null,
        amount_uzs: Number(row.amount_uzs), provider: row.provider,
        provider_payment_id: row.provider_payment_id, provider_prepare_id: row.provider_prepare_id,
        cancel_reason: payme.cancel_reason ?? payload.cancel_reason ?? null,
        cancel_time: payme.cancel_time ?? null,
        paid_at: row.paid_at, created_at: row.created_at, updated_at: row.updated_at,
      }
    })
    return NextResponse.json({ items, migrationReady: true }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (e) {
    console.error('[admin/wallet-refund-review] failed', e)
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Refund review ro‘yxatini yuklab bo‘lmadi' }, { status: 500 })
  }
}
