import { NextResponse } from 'next/server'
import { serviceClient } from '@/utils/admin/auth'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

const TELEGRAM_API = 'https://api.telegram.org'
const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL || ''
const MEDIA_PREFIX = SUPABASE_URL ? `${SUPABASE_URL}/storage/v1/object/public/telegram-media/` : ''
const LISTING_IMAGE_ROUTE_RE = /^\\/api\\/listing-images\\/([0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})$/i
const LEGACY_LISTING_IMAGE_PREFIX = '/storage/v1/object/public/listing-images/'

function authorized(request: Request) {
  const secret = process.env.CRON_SECRET
  return Boolean(secret) && request.headers.get('authorization') === `Bearer ${secret}`
}

function botToken() {
  return process.env.TELEGRAM_BOT_TOKEN || process.env.ROYALHOUSE_TELEGRAM_BOT_TOKEN || ''
}

function escapeHtml(value: string) {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

async function telegram(method: string, body: Record<string, unknown>) {
  const token = botToken()
  if (!token) throw new Error('TELEGRAM_BOT_TOKEN sozlanmagan')
  const response = await fetch(`${TELEGRAM_API}/bot${token}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    cache: 'no-store',
    signal: AbortSignal.timeout(20000),
  })
  const data = await response.json()
  if (!response.ok || !data.ok) throw new Error(data.description || 'Telegram API xatosi')
  return data.result
}

async function createListingImageSignedUrl(image: { id: string; listing_id: string; storage_path: string }, db: any) {
  const { data: listing, error: listingError } = await db
    .from('listings')
    .select('status')
    .eq('id', image.listing_id)
    .maybeSingle()

  if (listingError || listing?.status !== 'active') {
    throw new Error('E’lon faol emas, Telegram’ga rasm yuborilmadi.')
  }

  const { data: signed, error: signedError } = await db.storage
    .from('listing-images')
    .createSignedUrl(image.storage_path, 300)

  if (signedError || !signed?.signedUrl) {
    throw new Error('E’lon rasmi uchun vaqtinchalik xavfsiz havola yaratilmadi.')
  }

  const signedUrl = new URL(signed.signedUrl)
  const supabaseOrigin = new URL(SUPABASE_URL).origin
  if (
    signedUrl.protocol !== 'https:' ||
    signedUrl.origin !== supabaseOrigin ||
    !signedUrl.pathname.includes('/storage/v1/object/sign/listing-images/')
  ) {
    throw new Error('Yaratilgan rasm havolasi kutilgan Supabase Storage manzili emas.')
  }
  return signed.signedUrl
}

async function resolveListingImageById(id: string, db: any) {
  if (!SUPABASE_URL) throw new Error('NEXT_PUBLIC_SUPABASE_URL sozlanmagan')

  const { data: image, error: imageError } = await db
    .from('listing_images')
    .select('id,storage_path,listing_id')
    .eq('id', id)
    .maybeSingle()

  if (imageError || !image?.storage_path || !image?.listing_id) {
    throw new Error('E’lon rasmi topilmadi yoki Storage yo‘li mavjud emas.')
  }

  return createListingImageSignedUrl(image, db)
}

/**
 * Older rows may still contain a public-object URL created before the
 * listing-images bucket was made private. Never pass that URL to Telegram:
 * resolve its canonical storage_path from listing_images and sign it instead.
 */
async function resolveLegacyPrivateListingImageUrl(value: string, db: any) {
  if (!SUPABASE_URL) throw new Error('NEXT_PUBLIC_SUPABASE_URL sozlanmagan')

  const url = new URL(value)
  const supabaseOrigin = new URL(SUPABASE_URL).origin
  if (url.origin !== supabaseOrigin || !url.pathname.startsWith(LEGACY_LISTING_IMAGE_PREFIX)) {
    throw new Error('Eski e’lon rasmi RoyalHouse Supabase Storage manzilidan emas.')
  }

  let storagePath = ''
  try {
    storagePath = decodeURIComponent(url.pathname.slice(LEGACY_LISTING_IMAGE_PREFIX.length))
  } catch {
    throw new Error('Eski e’lon rasmi Storage manzili noto‘g‘ri.')
  }
  if (!storagePath || storagePath.split('/').some((part) => !part || part === '.' || part === '..')) {
    throw new Error('Eski e’lon rasmi Storage manzili noto‘g‘ri.')
  }

  const { data: image, error: imageError } = await db
    .from('listing_images')
    .select('id,storage_path,listing_id')
    .eq('storage_path', storagePath)
    .maybeSingle()

  if (imageError || !image?.id || image.storage_path !== storagePath || !image.listing_id) {
    throw new Error('Eski e’lon rasmi listing_images jadvalidan topilmadi.')
  }

  return createListingImageSignedUrl(image, db)
}

/**
 * Listing images live in a private bucket. Resolve both canonical internal
 * references and legacy public-object URLs to short-lived signed URLs.
 * Arbitrary external URLs and other Storage buckets remain rejected.
 */
async function resolveCampaignMediaUrl(value: string, db: any) {
  const internalImage = value.match(LISTING_IMAGE_ROUTE_RE)
  if (internalImage) return resolveListingImageById(internalImage[1], db)

  try {
    const url = new URL(value)
    if (url.protocol !== 'https:') throw new Error('HTTPS talab qilinadi.')

    if (url.origin === (SUPABASE_URL ? new URL(SUPABASE_URL).origin : '') &&
        url.pathname.startsWith(LEGACY_LISTING_IMAGE_PREFIX)) {
      return await resolveLegacyPrivateListingImageUrl(value, db)
    }

    if (MEDIA_PREFIX && value.startsWith(MEDIA_PREFIX)) return value
    const supabaseOrigin = SUPABASE_URL ? new URL(SUPABASE_URL).origin : ''
    if (
      supabaseOrigin &&
      url.origin === supabaseOrigin &&
      url.pathname.startsWith('/storage/v1/object/public/telegram-media/')
    ) return value
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('Eski e’lon rasmi')) throw error
    // Fall through to the explicit rejection below.
  }

  throw new Error('Media manzili RoyalHouse Supabase Storage manzilidan emas.')
}

async function sendCampaignMessage(chatId: string, campaign: any, db: any) {
  const text = `<b>${escapeHtml(String(campaign.title || ''))}</b>\\n\\n${escapeHtml(String(campaign.message || ''))}`
  const buttonText = String(campaign.button_text || '')
  const buttonUrl = String(campaign.button_url || '')
  const replyMarkup = buttonText && buttonUrl ? { inline_keyboard: [[{ text: buttonText, url: buttonUrl }]] } : undefined
  const rawMediaUrl = String(campaign.media_url || '')
  const mediaType = campaign.media_type === 'image' || campaign.media_type === 'video' ? campaign.media_type : null

  const rawMediaUrls = Array.isArray(campaign.media_urls)
    ? campaign.media_urls.filter((value: unknown): value is string => typeof value === 'string').slice(0, 10)
    : []
  const mediaUrls = await Promise.all(rawMediaUrls.map((url) => resolveCampaignMediaUrl(url, db)))
  const mediaUrl = mediaUrls[0] || (rawMediaUrl ? await resolveCampaignMediaUrl(rawMediaUrl, db) : '')

  if (campaign.destination === 'channel' && mediaUrls.length > 1) {
    // Telegram albums cannot carry reply_markup. Put both the listing and map
    // links into the first photo caption so the entire promotion is one post.
    const safeListingUrl = /^https:\\/\\/royalhouse\\.uz\\//i.test(buttonUrl) ? buttonUrl : ''
    const mapUrl = safeListingUrl ? `${safeListingUrl}#listing-location` : ''
    const links = [
      mapUrl ? `📍 <a href="${mapUrl}">Xaritada ko‘rish</a>` : '',
      safeListingUrl ? `🏠 <a href="${safeListingUrl}">Batafsil ma’lumot</a>` : '',
    ].filter(Boolean).join('  |  ')
    const caption = [text, links].filter(Boolean).join('\\n\\n').slice(0, 1024)
    const media = mediaUrls.map((url, index) => ({
      type: 'photo',
      media: url,
      ...(index === 0 ? { caption, parse_mode: 'HTML' } : {}),
    }))
    const album = await telegram('sendMediaGroup', { chat_id: chatId, media })
    const firstMessageId = Array.isArray(album) ? Number(album[0]?.message_id || 0) : 0
    return { message_id: firstMessageId }
  }
  if (mediaUrl && mediaType) {
    const result = await telegram(mediaType === 'image' ? 'sendPhoto' : 'sendVideo', {
      chat_id: chatId,
      [mediaType === 'image' ? 'photo' : 'video']: mediaUrl,
      caption: text.slice(0, 1024),
      parse_mode: 'HTML',
      show_caption_above_media: true,
      ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
    })
    if (text.length > 1024) await telegram('sendMessage', { chat_id: chatId, text: text.slice(1024), parse_mode: 'HTML' })
    return result
  }
  return telegram('sendMessage', { chat_id: chatId, text, parse_mode: 'HTML', ...(replyMarkup ? { reply_markup: replyMarkup } : {}) })
}

async function dispatch(request: Request) {
  if (!authorized(request)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const db = serviceClient()
  const { data: campaigns, error } = await db.rpc('claim_due_telegram_broadcast_campaigns', { p_limit: 5 })
  if (error) {
    console.error('[telegram campaign cron] claim failed', error)
    return NextResponse.json({ error: 'Scheduled campaign claim failed' }, { status: 500 })
  }

  const results: Array<{ id: string; sent: number; failed: number }> = []
  for (const campaign of campaigns || []) {
    let sent = 0
    let failed = 0
    try {
      if (campaign.destination === 'channel') {
        const chatId = String(campaign.channel_chat_id || process.env.TELEGRAM_MARKETING_CHANNEL_ID || '')
        if (!chatId) throw new Error('TELEGRAM_MARKETING_CHANNEL_ID sozlanmagan')
        const result = await sendCampaignMessage(chatId, campaign, db)
        const { error: deliveryError } = await db.from('telegram_broadcast_deliveries').insert({
          campaign_id: campaign.id, telegram_id: chatId, status: 'sent',
          telegram_message_id: Number(result?.message_id || 0) || null,
        })
        if (deliveryError) throw deliveryError
        sent = 1
      } else {
        const { data: recipients, error: recipientError } = await db.rpc('get_telegram_broadcast_recipients', { p_audience: campaign.audience })
        if (recipientError) throw recipientError
        for (const recipient of recipients || []) {
          const telegramId = String(recipient.telegram_id || '')
          if (!telegramId) continue
          try {
            const result = await sendCampaignMessage(telegramId, campaign, db)
            sent++
            const { error: deliveryError } = await db.from('telegram_broadcast_deliveries').insert({
              campaign_id: campaign.id, telegram_id: telegramId, status: 'sent',
              telegram_message_id: Number(result?.message_id || 0) || null,
            })
            if (deliveryError) throw deliveryError
          } catch (deliveryError) {
            failed++
            const errorText = deliveryError instanceof Error ? deliveryError.message : 'Telegram API xatosi'
            await db.from('telegram_broadcast_deliveries').insert({
              campaign_id: campaign.id, telegram_id: telegramId, status: 'failed', error: errorText,
            })
            if (/blocked|chat not found|user is deactivated/i.test(errorText)) {
              await db.from('telegram_bot_users').update({
                is_active: false, blocked_at: new Date().toISOString(), updated_at: new Date().toISOString(),
              }).eq('telegram_user_id', telegramId)
            }
          }
        }
      }
      await db.from('telegram_broadcast_campaigns').update({
        status: failed && !sent ? 'failed' : 'sent',
        sent_count: sent, delivered_count: sent,
        recipient_count: campaign.destination === 'channel' ? 1 : sent + failed,
        failed_count: failed, finished_at: new Date().toISOString(),
      }).eq('id', campaign.id)
      results.push({ id: campaign.id, sent, failed })
    } catch (campaignError) {
      const errorText = campaignError instanceof Error ? campaignError.message : 'Kampaniya yuborilmadi'
      console.error('[telegram campaign cron] campaign failed', campaign.id, errorText)
      await db.from('telegram_broadcast_campaigns').update({
        status: 'failed', failed_count: Math.max(1, failed), sent_count: sent,
        finished_at: new Date().toISOString(),
      }).eq('id', campaign.id)
      results.push({ id: campaign.id, sent, failed: Math.max(1, failed) })
    }
  }

  return NextResponse.json({ ok: true, claimed: (campaigns || []).length, results })
}


export async function GET(request: Request) { return dispatch(request) }
export async function POST(request: Request) { return dispatch(request) }
