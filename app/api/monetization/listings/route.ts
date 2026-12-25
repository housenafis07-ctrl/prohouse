import { NextResponse } from 'next/server'
import { cookies } from 'next/headers'
import { serviceClient } from '@/utils/admin/auth'
import { ACCOUNT_SESSION_COOKIE, readAccountSession } from '@/utils/auth/account-session'

export async function GET() {
  // Match the identity source used by the account listings pages. RoyalHouse
  // accounts may use the signed first-party session without a Supabase Auth
  // browser session, so querying with auth.getUser() can return a different
  // identity (or no identity) and hide the owner's actual listing.
  const cookieStore = await cookies()
  const userId = readAccountSession(cookieStore.get(ACCOUNT_SESSION_COOKIE)?.value)
  if (!userId) {
    return NextResponse.json({ error: 'AUTH_REQUIRED' }, { status: 401 })
  }

  // The signed account cookie is verified before using the service client.
  // Always scope the query to that verified owner ID.
  const admin = serviceClient()
  const { data, error } = await admin
    .from('listings')
    .select('id,title,title_ru,price,city,district,status,primary_image_url,listing_images(image_url,sort_order)')
    .eq('owner_id', userId)
    .order('created_at', { ascending: false })

  if (error) {
    console.error('[monetization/listings] owner listings lookup failed', error)
    return NextResponse.json({ error: 'LISTINGS_LOAD_FAILED' }, { status: 500 })
  }

  const listings = (data ?? []).map((listing) => {
    const images = Array.isArray(listing.listing_images) ? listing.listing_images : []
    const orderedImages = images
      .filter((image) => image && typeof image === 'object' && typeof image.image_url === 'string' && image.image_url.startsWith('https://'))
      .sort((a, b) => Number(a?.sort_order ?? 999) - Number(b?.sort_order ?? 999))
    const primary = orderedImages[0]

    return {
      id: listing.id,
      title: listing.title,
      title_ru: listing.title_ru,
      price: listing.price,
      city: listing.city,
      district: listing.district,
      status: listing.status,
      image_url: primary?.image_url ?? listing.primary_image_url ?? null,\n      images: (orderedImages.length ? orderedImages.map((image) => image.image_url) : (typeof listing.primary_image_url === 'string' && listing.primary_image_url.startsWith('https://') ? [listing.primary_image_url] : [])).slice(0, 8),
      is_promotable: ['active', 'moderation'].includes(listing.status),
    }
  })

  return NextResponse.json(
    { listings },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}
