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
    .select('id,title,title_ru,price,city,district,status,primary_image_url,listing_images(storage_path,image_url,sort_order)')
    .eq('owner_id', userId)
    .order('created_at', { ascending: false })

  if (error) {
    console.error('[monetization/listings] owner listings lookup failed', error)
    return NextResponse.json({ error: 'LISTINGS_LOAD_FAILED' }, { status: 500 })
  }

  const listingIds = (data ?? []).map((listing) => listing.id)
  let videoRows: Array<{listing_id:string;provider:string;processed_storage_path:string|null;playback_url:string|null;duration_seconds:number|null;sort_order:number}> = []
  if (listingIds.length) {
    const { data: rows, error: videoError } = await admin.from('listing_media')
      .select('listing_id,provider,processed_storage_path,playback_url,duration_seconds,sort_order')
      .in('listing_id', listingIds).eq('media_type', 'video').eq('status', 'ready')
      .order('sort_order', { ascending: true })
    if (videoError) console.error('[monetization/listings] listing videos lookup failed', videoError)
    else videoRows = rows ?? []
  }

  const listings = await Promise.all((data ?? []).map(async (listing) => {
    const images = Array.isArray(listing.listing_images) ? listing.listing_images : []
    const orderedImages = images
      .filter((image) => image && typeof image === 'object')
      .sort((a, b) => Number(a?.sort_order ?? 999) - Number(b?.sort_order ?? 999))
    const mediaUrls = await Promise.all(orderedImages.slice(0, 8).map(async (image) => {
      if (typeof image.storage_path === 'string' && image.storage_path) {
        const { data: signed, error: signError } = await admin.storage.from('listing-images').createSignedUrl(image.storage_path, 900)
        return !signError && signed?.signedUrl ? signed.signedUrl : null
      }
      const raw = String(image.image_url || '')
      try {
        const url = new URL(raw)
        const origin = process.env.NEXT_PUBLIC_SUPABASE_URL ? new URL(process.env.NEXT_PUBLIC_SUPABASE_URL).origin : ''
        return url.protocol === 'https:' && origin && url.origin === origin ? raw : null
      } catch { return null }
    }))
    const primaryImage = mediaUrls.find((url): url is string => Boolean(url))
    const video = videoRows.find((item) => item.listing_id === listing.id) ?? null
    let videoUrl: string | null = null
    if (video?.provider === 'supabase' && video.processed_storage_path) {
      const { data: signed, error: signError } = await admin.storage.from('listing-videos').createSignedUrl(video.processed_storage_path, 900)
      if (!signError) videoUrl = signed?.signedUrl ?? null
    } else if (video?.provider === 'cloudflare') {
      const uid = video.processed_storage_path
      videoUrl = video.playback_url || (uid ? `https://iframe.videodelivery.net/${uid}` : null)
    }
    return {
      id: listing.id,
      title: listing.title,
      title_ru: listing.title_ru,
      price: listing.price,
      city: listing.city,
      district: listing.district,
      status: listing.status,
      image_url: primaryImage ?? null,
      images: mediaUrls.filter((url): url is string => Boolean(url)),
      video_url: videoUrl,
      video_duration_seconds: video?.duration_seconds ?? null,
      is_promotable: listing.status === 'active',
    }
  }))

  return NextResponse.json(
    { listings },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}
