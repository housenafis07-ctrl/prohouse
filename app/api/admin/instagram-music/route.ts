import { NextRequest, NextResponse } from 'next/server'
import { requireSuperAdmin, serviceClient } from '@/utils/admin/auth'

export const dynamic = 'force-dynamic'
export const revalidate = 0
const MOODS = new Set(['calm','modern','premium','dynamic'])
const MAX_BYTES = 20 * 1024 * 1024
const TYPES = new Set(['audio/mpeg','audio/mp4','audio/aac','audio/wav','audio/x-wav','audio/ogg'])

export async function GET() {
  const { admin, error } = await requireSuperAdmin()
  if (error || !admin) return NextResponse.json({ error }, { status: error === 'Unauthorized' ? 401 : 403 })
  const db = serviceClient()
  const { data, error: lookupError } = await db.from('instagram_music_tracks')
    .select('id,title,mood,mime_type,duration_seconds,license_name,license_reference,commercial_use_confirmed,active,created_at')
    .order('created_at', { ascending: false })
  if (lookupError) return NextResponse.json({ error: 'MUSIC_LIBRARY_LOOKUP_FAILED' }, { status: 503 })
  return NextResponse.json({ tracks: data || [] }, { headers: { 'Cache-Control': 'no-store' } })
}

export async function POST(request: NextRequest) {
  const { admin, error } = await requireSuperAdmin()
  if (error || !admin) return NextResponse.json({ error }, { status: error === 'Unauthorized' ? 401 : 403 })
  const form = await request.formData().catch(() => null)
  const file = form?.get('audio')
  const title = String(form?.get('title') || '').trim().slice(0, 120)
  const mood = String(form?.get('mood') || '')
  const licenseName = String(form?.get('licenseName') || '').trim().slice(0, 180)
  const licenseReference = String(form?.get('licenseReference') || '').trim().slice(0, 500)
  const confirmed = form?.get('commercialUseConfirmed') === 'true'
  if (!(file instanceof File) || !title || !MOODS.has(mood) || !licenseName || !licenseReference || !confirmed || !TYPES.has(file.type) || file.size < 1 || file.size > MAX_BYTES) {
    return NextResponse.json({ error: 'INVALID_MUSIC_TRACK_OR_LICENSE' }, { status: 400 })
  }
  const db = serviceClient()
  const id = crypto.randomUUID()
  const ext = file.name.split('.').pop()?.toLowerCase().replace(/[^a-z0-9]/g, '') || 'audio'
  const path = id + '.' + ext
  const { error: uploadError } = await db.storage.from('instagram-music-library').upload(path, file, { contentType: file.type, upsert: false })
  if (uploadError) return NextResponse.json({ error: 'MUSIC_UPLOAD_FAILED' }, { status: 503 })
  const { data, error: insertError } = await db.from('instagram_music_tracks').insert({
    id, title, mood, storage_path: path, mime_type: file.type,
    license_name: licenseName, license_reference: licenseReference || null,
    commercial_use_confirmed: true, active: false, created_by: admin.user.id,
  }).select('id,title,mood,license_name,active').single()
  if (insertError) {
    await db.storage.from('instagram-music-library').remove([path])
    return NextResponse.json({ error: 'MUSIC_METADATA_SAVE_FAILED' }, { status: 503 })
  }
  return NextResponse.json({ track: data }, { status: 201 })
}

export async function PATCH(request: NextRequest) {
  const { admin, error } = await requireSuperAdmin()
  if (error || !admin) return NextResponse.json({ error }, { status: error === 'Unauthorized' ? 401 : 403 })
  const body = await request.json().catch(() => ({}))
  if (typeof body.id !== 'string' || typeof body.active !== 'boolean') return NextResponse.json({ error: 'INVALID_MUSIC_TRACK_STATUS' }, { status: 400 })
  const db = serviceClient()
  const { error: updateError } = await db.from('instagram_music_tracks').update({ active: body.active, updated_at: new Date().toISOString() }).eq('id', body.id)
  if (updateError) return NextResponse.json({ error: 'MUSIC_TRACK_UPDATE_FAILED' }, { status: 503 })
  return NextResponse.json({ ok: true })
}

export async function DELETE(request: NextRequest) {
  const { admin, error } = await requireSuperAdmin()
  if (error || !admin) return NextResponse.json({ error }, { status: error === 'Unauthorized' ? 401 : 403 })
  const body = await request.json().catch(() => ({}))
  if (typeof body.id !== 'string' || !/^[0-9a-f-]{36}$/i.test(body.id)) {
    return NextResponse.json({ error: 'INVALID_MUSIC_TRACK_ID' }, { status: 400 })
  }
  const db = serviceClient()
  const { data: track, error: lookupError } = await db.from('instagram_music_tracks')
    .select('id,storage_path').eq('id', body.id).maybeSingle()
  if (lookupError) return NextResponse.json({ error: 'MUSIC_TRACK_LOOKUP_FAILED' }, { status: 503 })
  if (!track) return NextResponse.json({ error: 'MUSIC_TRACK_NOT_FOUND' }, { status: 404 })
  const { error: removeError } = await db.storage.from('instagram-music-library').remove([track.storage_path])
  if (removeError) return NextResponse.json({ error: 'MUSIC_FILE_DELETE_FAILED' }, { status: 503 })
  const { error: deleteError } = await db.from('instagram_music_tracks').delete().eq('id', track.id)
  if (deleteError) return NextResponse.json({ error: 'MUSIC_METADATA_DELETE_FAILED' }, { status: 503 })
  return NextResponse.json({ ok: true, deletedId: track.id })
}
