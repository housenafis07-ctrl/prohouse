import { NextResponse } from 'next/server'
import { requireSuperAdmin } from '@/utils/admin/auth'
import { diagnoseMetaAssets, discoverMetaPages, discoverMetaPermissions } from '@/lib/meta/instagram-ads'

export const dynamic = 'force-dynamic'
export const revalidate = 0

export async function GET() {
  const { admin, error } = await requireSuperAdmin()
  if (error || !admin) {
    return NextResponse.json({ error: error || 'FORBIDDEN' }, { status: error === 'Unauthorized' ? 401 : 403 })
  }

  try {
    const [diagnostics, pageDiscovery, permissionDiscovery] = await Promise.all([diagnoseMetaAssets(), discoverMetaPages(), discoverMetaPermissions()])
    const allOk = diagnostics.adAccount.ok && diagnostics.page.ok && diagnostics.instagram.ok
    return NextResponse.json(
      { ok: allOk, diagnostics, pageDiscovery, permissionDiscovery },
      { status: allOk ? 200 : 424, headers: { 'Cache-Control': 'no-store' } },
    )
  } catch (error) {
    console.error('[admin/meta-instagram/diagnostics] failed', error)
    return NextResponse.json({ error: 'META_DIAGNOSTICS_FAILED' }, { status: 500 })
  }
}
