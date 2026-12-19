import { NextResponse } from 'next/server'
import { requireSuperAdmin } from '@/utils/admin/auth'
import { diagnoseMetaAssets, discoverMetaPages, discoverMetaPermissions } from '@/lib/meta/instagram-ads'

export const dynamic = 'force-dynamic'
export const revalidate = 0

export async function GET() {
  const { admin, error } = await requireSuperAdmin()
  if (error || !admin) return NextResponse.json({ error }, { status: error === 'Unauthorized' ? 401 : 403 })

  const [assets, pages, permissions] = await Promise.all([
    diagnoseMetaAssets(),
    discoverMetaPages(),
    discoverMetaPermissions(),
  ])

  const requiredPermissions = ['ads_management', 'ads_read', 'business_management', 'instagram_basic']
  const granted = new Set(permissions.permissions.filter(item => item.status === 'granted').map(item => item.permission))
  const permissionChecks = requiredPermissions.map(permission => ({ permission, granted: granted.has(permission) }))

  return NextResponse.json({
    checkedAt: new Date().toISOString(),
    assets,
    pageDiscovery: pages,
    permissions: {
      ok: permissions.ok,
      required: permissionChecks,
      missing: permissionChecks.filter(item => !item.granted).map(item => item.permission),
      error: permissions.error || null,
    },
    appMode: {
      liveConfirmed: process.env.META_APP_LIVE_CONFIRMED === 'true',
    },
    releaseGates: {
      live: process.env.META_ADS_LIVE_ENABLED === 'true',
      scheduler: process.env.META_ADS_SCHEDULER_ENABLED === 'true',
      billingVerified: process.env.META_ADS_BILLING_VERIFIED === 'true',
    },
  }, { headers: { 'Cache-Control': 'private, no-store, max-age=0' } })
}
