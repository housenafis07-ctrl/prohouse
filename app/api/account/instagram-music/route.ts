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
  const { data, error } = await db.from('instagram_music_tracks')
    .select('id,title,mood,mime_type,duration_seconds,storage_path')
    .eq('active', true).eq('commercial_use_confirmed', true).order('mood').order('title')
  if (error) return NextResponse.json({ error: 'MUSIC_LIBRARY_NOT_READY' }, { status: 503 })
  const tracks = await Promise.all((data || []).map(async track => {
    const { data: signed } = await db.storage.from('instagram-music-library').createSignedUrl(track.storage_path, 900)
    return signed?.signedUrl ? { id: track.id, title: track.title, mood: track.mood, mimeType: track.mime_type, durationSeconds: track.duration_seconds, url: signed.signedUrl } : null
  }))
  return NextResponse.json({ tracks: tracks.filter(Boolean) }, { headers: { 'Cache-Control': 'private, no-store' } })
}
