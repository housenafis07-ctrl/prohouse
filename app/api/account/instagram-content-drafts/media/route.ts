import { NextResponse } from 'next/server'
import { cookies } from 'next/headers'
import { serviceClient } from '@/utils/admin/auth'
import { ACCOUNT_SESSION_COOKIE, readAccountSession } from '@/utils/auth/account-session'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const MAX_BYTES = 50 * 1024 * 1024

export async function POST(request: Request) {
  const jar = await cookies()
  const userId = readAccountSession(jar.get(ACCOUNT_SESSION_COOKIE)?.value)
  if (!userId) return NextResponse.json({ error: 'AUTH_REQUIRED' }, { status: 401 })
  const form = await request.formData().catch(() => null)
  const draftId = String(form?.get('draftId') || '')
  const file = form?.get('video')
  if (!UUID.test(draftId) || !(file instanceof File)) return NextResponse.json({ error: 'INVALID_INSTAGRAM_MEDIA_UPLOAD' }, { status: 400 })
  if (file.type !== 'video/mp4' || file.size < 1 || file.size > MAX_BYTES) return NextResponse.json({ error: 'INVALID_REELS_MP4_FILE' }, { status: 413 })
  const db = serviceClient()
  const { data: draft, error: draftError } = await db.from('instagram_content_drafts')
    .select('id,listing_id,created_by,status,creative')
    .eq('id', draftId).eq('created_by', userId).maybeSingle()
  if (draftError || !draft) return NextResponse.json({ error: 'INSTAGRAM_DRAFT_NOT_FOUND' }, { status: 404 })
  if (!['draft','pending_review'].includes(draft.status)) return NextResponse.json({ error: 'INSTAGRAM_DRAFT_NOT_EDITABLE' }, { status: 409 })
  const path = userId + '/' + draft.listing_id + '/' + draft.id + '.mp4'
  const { error: uploadError } = await db.storage.from('instagram-content').upload(path, file, {
    contentType: 'video/mp4', upsert: true, cacheControl: '3600',
  })
  if (uploadError) {
    console.error('[instagram-content-upload] storage upload failed', { message: uploadError.message })
    return NextResponse.json({ error: 'INSTAGRAM_REELS_UPLOAD_FAILED' }, { status: 503 })
  }
  const creative = { ...(draft.creative || {}), renderedVideoPath: path, renderedVideoMime: 'video/mp4', renderedVideoBytes: file.size }
  const { error: updateError } = await db.from('instagram_content_drafts')
    .update({ creative, updated_at: new Date().toISOString() })
    .eq('id', draft.id).eq('created_by', userId)
  if (updateError) return NextResponse.json({ error: 'INSTAGRAM_REELS_METADATA_SAVE_FAILED' }, { status: 500 })
  return NextResponse.json({ ok: true, uploaded: true, bytes: file.size }, { headers: { 'Cache-Control': 'no-store' } })
}
