import { NextRequest, NextResponse } from 'next/server'
import { requireSuperAdmin, serviceClient } from '@/utils/admin/auth'
import { diagnoseMetaAssets } from '@/lib/meta/instagram-ads'

export const dynamic = 'force-dynamic'
export const revalidate = 0

export async function GET() {
  const { admin, error } = await requireSuperAdmin()
  if (error || !admin) return NextResponse.json({ error }, { status: error === 'Unauthorized' ? 401 : 403 })
  const db = serviceClient()
  const [{ data: config, error: configError }, { data: products, error: productsError }] = await Promise.all([
    db.from('instagram_promotion_pricing').select('daily_budget_usd,fx_rate_uzs,markup_multiplier,rounding_step_uzs,sales_enabled,updated_at').eq('id', true).maybeSingle(),
    db.from('monetization_products').select('code,name,price_uzs,duration_days,active,metadata').like('code', 'instagram_listing_%').order('duration_days'),
  ])
  if (configError || productsError) return NextResponse.json({ error: 'INSTAGRAM_PRICING_LOOKUP_FAILED' }, { status: 500 })
  return NextResponse.json({ config, products: products || [] }, { headers: { 'Cache-Control': 'no-store' } })
}

export async function PATCH(request: NextRequest) {
  const { admin, error } = await requireSuperAdmin()
  if (error || !admin) return NextResponse.json({ error }, { status: error === 'Unauthorized' ? 401 : 403 })
  try {
    const body = await request.json()
    const dailyBudgetUsd = Number(body.dailyBudgetUsd)
    const fxRateUzs = Number(body.fxRateUzs)
    const markupMultiplier = Number(body.markupMultiplier)
    const roundingStepUzs = Number(body.roundingStepUzs)
    const salesEnabled = body.salesEnabled
    if (![dailyBudgetUsd, fxRateUzs, markupMultiplier, roundingStepUzs].every(Number.isFinite) || typeof salesEnabled !== 'boolean') {
      return NextResponse.json({ error: 'SOZLAMALAR_NOTO‘G‘RI' }, { status: 400 })
    }
    if (salesEnabled) {
      const gatesReady = process.env.META_ADS_LIVE_ENABLED === 'true' &&
        process.env.META_ADS_SCHEDULER_ENABLED === 'true' &&
        process.env.META_ADS_BILLING_VERIFIED === 'true'
      if (!gatesReady) {
        return NextResponse.json({ error: 'Instagram sotuvini yoqish uchun Meta live, scheduler va billing tekshiruvlari serverda tasdiqlanishi kerak.' }, { status: 409 })
      }
      const diagnostics = await diagnoseMetaAssets()
      if (!diagnostics.adAccount.ok || !diagnostics.page.ok || !diagnostics.instagram.ok) {
        return NextResponse.json({ error: 'META_ASSET_PREFLIGHT_FAILED', diagnostics }, { status: 424 })
      }
    }
    const db = serviceClient()
    const { data, error: updateError } = await db.rpc('admin_update_instagram_promotion_pricing', {
      p_daily_budget_usd: dailyBudgetUsd,
      p_fx_rate_uzs: fxRateUzs,
      p_markup_multiplier: markupMultiplier,
      p_rounding_step_uzs: Math.trunc(roundingStepUzs),
      p_sales_enabled: salesEnabled,
      p_admin_user_id: admin.user.id,
    })
    if (updateError) throw updateError
    return NextResponse.json({ ok: true, result: data })
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'INSTAGRAM_PRICING_SAVE_FAILED' }, { status: 400 })
  }
}
