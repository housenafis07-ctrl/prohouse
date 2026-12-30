import { NextResponse } from 'next/server'
import { cookies } from 'next/headers'
import { serviceClient } from '@/utils/admin/auth'
import { ACCOUNT_SESSION_COOKIE, readAccountSession } from '@/utils/auth/account-session'

export const dynamic = 'force-dynamic'
export const revalidate = 0

export async function GET() {
  const jar = await cookies()
  const userId = readAccountSession(jar.get(ACCOUNT_SESSION_COOKIE)?.value)
  if (!userId) return NextResponse.json({ error: 'AUTH_REQUIRED' }, { status: 401 })
  const db = serviceClient()
  const { data, error } = await db.from('instagram_content_drafts')
    .select('id,listing_id,creative,created_at')
    .eq('created_by', userId).eq('status', 'approved')
    .order('created_at', { ascending: false }).limit(100)
  if (error) return NextResponse.json({ error: 'INSTAGRAM_PUBLICATIONS_LOOKUP_FAILED' }, { status: 500 })

  const unique = new Map<string, any>()
  for (const draft of data || []) {
    const publication = draft.creative?.instagramPublication
    const mediaId = typeof publication?.mediaId === 'string' ? publication.mediaId.trim() : ''
    if (publication?.status !== 'published' || !/^\d{5,}$/.test(mediaId) || unique.has(mediaId)) continue
    unique.set(mediaId, {
      draftId: draft.id, listingId: draft.listing_id, mediaId,
      permalink: typeof publication.permalink === 'string' ? publication.permalink : null,
      publishedAt: publication.publishedAt || draft.created_at,
      title: String(draft.creative?.headline || 'Instagram Reels').slice(0, 90),
    })
  }
  const rows = [...unique.values()]
  const listingIds = [...new Set(rows.map(row => row.listingId))]
  const { data: listings, error: listingsError } = listingIds.length
    ? await db.from('listings').select('id,title,status,city,district').in('id', listingIds).eq('owner_id', userId)
    : { data: [], error: null }
  if (listingsError) return NextResponse.json({ error: 'INSTAGRAM_LISTINGS_LOOKUP_FAILED' }, { status: 500 })
  const owned = new Map((listings || []).map(item => [item.id, item]))
  const publications = rows.filter(row => {
    const listing = owned.get(row.listingId)
    return listing && listing.status !== 'deleted'
  }).map(row => ({ ...row, listing: owned.get(row.listingId) }))
  return NextResponse.json({ publications }, { headers: { 'Cache-Control': 'private, no-store' } })
}
