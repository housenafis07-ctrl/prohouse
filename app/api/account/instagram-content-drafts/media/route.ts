import { NextResponse } from 'next/server'
import { cookies } from 'next/headers'
import { serviceClient } from '@/utils/admin/auth'
import { ACCOUNT_SESSION_COOKIE, readAccountSession } from '@/utils/auth/account-session'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const MAX_BYTES = 50 * 1024 * 1024
const BUCKET = 'instagram-content'

async function authorizedDraft(db: ReturnType<typeof serviceClient>, draftId: string, userId: string) {
  if (!UUID.test(draftId)) return { error: 'INVALID_INSTAGRAM_DRAFT_ID' as const }
  const { data: draft, error: draftError } = await db.from('instagram_content_drafts')
    .select('id,listing_id,created_by,status,creative,payment_order_id')
    .eq('id', draftId).eq('created_by', userId).maybeSingle()
  if (draftError || !draft) return { error: 'INSTAGRAM_DRAFT_NOT_FOUND' as const }
  if (!['draft','changes_requested','pending_review'].includes(draft.status)) return { error: 'INSTAGRAM_DRAFT_NOT_EDITABLE' as const }
  const { data: paidOrder, error: paidOrderError } = await db.from('monetization_orders')
    .select('id,user_id,status,subtotal_uzs').eq('id', draft.payment_order_id || '').eq('user_id', userId).maybeSingle()
  if (paidOrderError || !paidOrder || paidOrder.status !== 'paid') return { error: 'INSTAGRAM_REELS_PAYMENT_NOT_CONFIRMED' as const }
  const { data: paidItem, error: paidItemError } = await db.from('monetization_order_items')
    .select('product_code,listing_id,quantity,unit_price_uzs').eq('order_id', paidOrder.id).eq('product_code', 'instagram_reels_single').maybeSingle()
  if (paidItemError || !paidItem || paidItem.listing_id !== draft.listing_id || Number(paidItem.quantity) !== 1 || Number(paidOrder.subtotal_uzs) !== Number(paidItem.unit_price_uzs)) {
    return { error: 'INSTAGRAM_REELS_PAYMENT_MISMATCH' as const }
  }
  const { data: listing } = await db.from('listings').select('id,status,owner_id').eq('id', draft.listing_id).maybeSingle()
  if (!listing || listing.owner_id !== userId || listing.status !== 'active') return { error: 'INSTAGRAM_LISTING_NOT_ELIGIBLE' as const }
  return { draft, paidOrder }
}

export async function POST(request: Request) {
  const jar = await cookies()
  const userId = readAccountSession(jar.get(ACCOUNT_SESSION_COOKIE)?.value)
  if (!userId) return NextResponse.json({ error: 'AUTH_REQUIRED' }, { status: 401 })
  const body = await request.json().catch(() => null)
  if (!body || !['prepare','confirm'].includes(String(body.action))) {
    return NextResponse.json({ error: 'INVALID_INSTAGRAM_MEDIA_UPLOAD_REQUEST' }, { status: 400 })
  }
  const draftId = String(body.draftId || '')
  const db = serviceClient()
  const checked = await authorizedDraft(db, draftId, userId)
  if ('error' in checked) {
    const status = checked.error === 'INSTAGRAM_REELS_PAYMENT_NOT_CONFIRMED' ? 402
      : checked.error === 'INSTAGRAM_DRAFT_NOT_FOUND' ? 404
      : checked.error === 'INSTAGRAM_DRAFT_NOT_EDITABLE' || checked.error === 'INSTAGRAM_REELS_PAYMENT_MISMATCH' || checked.error === 'INSTAGRAM_LISTING_NOT_ELIGIBLE' ? 409 : 400
    return NextResponse.json({ error: checked.error }, { status })
  }

  const path = userId + '/' + checked.draft.listing_id + '/' + checked.draft.id + '.mp4'
  const folder = userId + '/' + checked.draft.listing_id
  const filename = checked.draft.id + '.mp4'

  if (body.action === 'prepare') {
    const size = Number(body.bytes)
    if (!Number.isSafeInteger(size) || size < 1 || size > MAX_BYTES || body.mimeType !== 'video/mp4') {
      return NextResponse.json({ error: 'INVALID_REELS_MP4_FILE' }, { status: 413 })
    }
    const { data, error } = await db.storage.from(BUCKET).createSignedUploadUrl(path, { upsert: true })
    if (error || !data?.signedUrl || !data?.token) {
      console.error('[instagram-content-upload] signed upload URL creation failed', { message: error?.message })
      return NextResponse.json({ error: 'INSTAGRAM_REELS_UPLOAD_URL_FAILED' }, { status: 503 })
    }
    return NextResponse.json({ ok: true, signedUrl: data.signedUrl, token: data.token, path, bytes: size }, {
      headers: { 'Cache-Control': 'no-store' },
    })
  }

  const expectedBytes = Number(body.bytes)
  if (!Number.isSafeInteger(expectedBytes) || expectedBytes < 1 || expectedBytes > MAX_BYTES) {
    return NextResponse.json({ error: 'INVALID_REELS_MP4_FILE' }, { status: 413 })
  }
  const { data: objects, error: listError } = await db.storage.from(BUCKET).list(folder, { search: filename, limit: 10 })
  const uploaded = (objects || []).find((item: any) => item.name === filename)
  if (listError || !uploaded) {
    console.error('[instagram-content-upload] uploaded object not found during confirmation', { message: listError?.message })
    return NextResponse.json({ error: 'INSTAGRAM_REELS_UPLOAD_NOT_FOUND' }, { status: 409 })
  }
  const storedBytes = Number((uploaded as any).metadata?.size)
  if (Number.isFinite(storedBytes) && storedBytes !== expectedBytes) {
    return NextResponse.json({ error: 'INSTAGRAM_REELS_UPLOAD_SIZE_MISMATCH' }, { status: 409 })
  }
  const creative = {
    ...(checked.draft.creative || {}),
    renderedVideoPath: path,
    renderedVideoMime: 'video/mp4',
    renderedVideoBytes: expectedBytes,
  }
  const { data: updated, error: updateError } = await db.from('instagram_content_drafts')
    .update({ creative, status: 'pending_review', updated_at: new Date().toISOString() })
    .eq('id', checked.draft.id).eq('created_by', userId)
    .in('status', ['draft','changes_requested','pending_review'])
    .select('id,status').maybeSingle()
  if (updateError || !updated) {
    console.error('[instagram-content-upload] draft metadata update failed', { message: updateError?.message })
    return NextResponse.json({ error: 'INSTAGRAM_REELS_METADATA_SAVE_FAILED' }, { status: 500 })
  }
  return NextResponse.json({ ok: true, uploaded: true, status: 'pending_review', bytes: expectedBytes }, {
    headers: { 'Cache-Control': 'no-store' },
  })
}
