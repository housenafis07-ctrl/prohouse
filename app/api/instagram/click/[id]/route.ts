import { NextRequest, NextResponse } from 'next/server'
import { serviceClient } from '@/utils/admin/auth'
import { INSTAGRAM_ATTRIBUTION_COOKIE, signInstagramAttribution } from '@/lib/meta/instagram-attribution'

export const dynamic = 'force-dynamic'
export const revalidate = 0

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
    return NextResponse.redirect(new URL('/listings', request.url), 303)
  }

  const db = serviceClient()
  const { data: campaign, error } = await db.from('instagram_ad_campaigns')
    .select('id,listing_id,status')
    .eq('id', id)
    .maybeSingle()
  if (error || !campaign || campaign.status !== 'active') {
    return NextResponse.redirect(new URL('/listings', request.url), 303)
  }
  const { data: listing, error: listingError } = await db.from('listings')
    .select('id,status')
    .eq('id', campaign.listing_id)
    .maybeSingle()
  if (listingError || !listing || listing.status !== 'active') {
    return NextResponse.redirect(new URL('/listings', request.url), 303)
  }

  const response = NextResponse.redirect(new URL(`/listings/${encodeURIComponent(listing.id)}`, request.url), 302)
  try {
    const signed = signInstagramAttribution(campaign.id)
    response.cookies.set(INSTAGRAM_ATTRIBUTION_COOKIE, signed.value, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
      maxAge: signed.maxAge,
    })
  } catch {
    // Attribution is optional for navigation; never block the listing destination.
  }
  response.headers.set('Cache-Control', 'no-store')
  return response
}
