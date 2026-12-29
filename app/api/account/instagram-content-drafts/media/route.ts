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
    .select('id,listing_id,created_by,status,creative,payment_order_id')
    .eq('id', draftId).eq('created_by', userId).maybeSingle()
  if (draftError || !draft) return NextResponse.json({ error: 'INSTAGRAM_DRAFT_NOT_FOUND' }, { status: 404 })
  if (!['draft','changes_requested','pending_review'].includes(draft.status)) return NextResponse.json({ error: 'INSTAGRAM_DRAFT_NOT_EDITABLE' }, { status: 409 })
  const { data: paidOrder, error: paidOrderError } = await db.from('monetization_orders')
    .select('id,user_id,status,subtotal_uzs').eq('id', (draft as any).payment_order_id || '').eq('user_id', userId).maybeSingle()
  if (paidOrderError || !paidOrder || paidOrder.status !== 'paid') return NextResponse.json({ error: 'INSTAGRAM_REELS_PAYMENT_NOT_CONFIRMED' }, { status: 402 })
  const { data: paidItem, error: paidItemError } = await db.from('monetization_order_items')
    .select('product_code,listing_id,quantity,unit_price_uzs').eq('order_id', paidOrder.id).eq('product_code', 'instagram_reels_single').maybeSingle()
  if (paidItemError || !paidItem || paidItem.listing_id !== draft.listing_id || Number(paidItem.quantity) !== 1 || Number(paidOrder.subtotal_uzs) !== Number(paidItem.unit_price_uzs)) {
    return NextResponse.json({ error: 'INSTAGRAM_REELS_PAYMENT_MISMATCH' }, { status: 409 })
  }
  const { data: listing } = await db.from('listings').select('id,status,owner_id').eq('id', draft.listing_id).maybeSingle()
  if (!listing || listing.owner_id !== userId || listing.status !== 'active') return NextResponse.json({ error: 'INSTAGRAM_LISTING_NOT_ELIGIBLE' }, { status: 409 })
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
    .update({ creative, status: 'pending_review', updated_at: new Date().toISOString() })
    .eq('id', draft.id).eq('created_by', userId)
  if (updateError) return NextResponse.json({ error: 'INSTAGRAM_REELS_METADATA_SAVE_FAILED' }, { status: 500 })
  return NextResponse.json({ ok: true, uploaded: true, status: 'pending_review', bytes: file.size }, { headers: { 'Cache-Control': 'no-store' } })
}
