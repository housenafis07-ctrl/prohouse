import { NextResponse } from 'next/server'
import { serviceClient } from '@/utils/admin/auth'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

const TELEGRAM_API = 'https://api.telegram.org'
const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL || ''
const MEDIA_PREFIX = SUPABASE_URL ? `${SUPABASE_URL}/storage/v1/object/public/telegram-media/` : ''
const LISTING_IMAGE_ROUTE_RE = /^\/api\/listing-images\/([0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})$/i

function authorized(request: Request) {
  const secret = process.env.CRON_SECRET
  return Boolean(secret) && request.headers.get('authorization') === `Bearer ${secret}`
}

function botToken() {
  return process.env.TELEGRAM_BOT_TOKEN || process.env.ROYALHOUSE_TELEGRAM_BOT_TOKEN || ''
}

function escapeHtml(value: string) {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\\"/g, '&quot;')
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

/**
 * Listing images are stored in the private listing-images bucket.
 * Resolve only our internal /api/listing-images/:uuid references to a
 * short-lived signed Storage URL immediately before Telegram delivery.
 * Arbitrary external URLs remain rejected.
 */
async function resolveCampaignMediaUrl(value: string, db: any) {
  const internalImage = value.match(LISTING_IMAGE_ROUTE_RE)
  if (internalImage) {
    if (!SUPABASE_URL) throw new Error('NEXT_PUBLIC_SUPABASE_URL sozlanmagan')

    const { data: image, error: imageError } = await db
      .from('listing_images')
      .select('storage_path,listing_id')
      .eq('id', internalImage[1])
      .maybeSingle()

    if (imageError || !image?.storage_path || !image?.listing_id) {
      throw new Error('E’lon rasmi topilmadi yoki Storage yo‘li mavjud emas.')
    }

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

  try {
    const url = new URL(value)
    if (url.protocol !== 'https:') throw new Error('HTTPS talab qilinadi.')
    if (MEDIA_PREFIX && value.startsWith(MEDIA_PREFIX)) return value
    const supabaseOrigin = SUPABASE_URL ? new URL(SUPABASE_URL).origin : ''
    if (
      supabaseOrigin &&
      url.origin === supabaseOrigin &&
      url.pathname.includes('/storage/v1/object/public/')
    ) return value
  } catch {
    // Fall through to the explicit rejection below.
  }

  throw new Error('Media manzili RoyalHouse Supabase Storage manzilidan emas.')
}

function cleanTelegramText(value: unknown) {
  return String(value ?? '').replace(/\\r\\n|\\n|\\r/g, '\n').replace(/\r\n?/g, '\n').replace(/[ \t]+/g, ' ').trim()
}

function truncateAtWordBoundary(value: string, maxLength: number) {
  const chars = Array.from(value)
  if (chars.length <= maxLength) return value
  const candidate = chars.slice(0, Math.max(1, maxLength - 1)).join('')
  const boundary = candidate.lastIndexOf(' ')
  return (boundary > Math.floor(maxLength * 0.55) ? candidate.slice(0, boundary) : candidate).trimEnd() + '…'
}

function localizedPropertyType(value: unknown) {
  const key = cleanTelegramText(value).toLowerCase().replace(/[ -]+/g, '_')
  const labels: Record<string, string> = {
    house: 'Hovli uy',
    private_house: 'Hovli uy',
    apartment: 'Kvartira',
    flat: 'Kvartira',
    new_building: 'Yangi qurilgan uy',
    commercial: 'Tijorat binosi',
    land: 'Yer uchastkasi',
    dacha: 'Dacha',
    cottage: 'Kottej',
    villa: 'Villa',
  }
  return labels[key] || cleanTelegramText(value).replace(/_/g, ' ')
}

function formatPaidListingMessage(listing: any) {
  const listingType = String(listing.listing_type || '').toLowerCase()
  const taxonomyCode = String(listing.taxonomy_code || '').toLowerCase()
  const propertyType = String(listing.property_type || '').toLowerCase()
  const isRent = ['rent', 'ijara', 'daily'].includes(listingType) || taxonomyCode.startsWith('rent_')
  const isDacha = taxonomyCode === 'rent_dacha' || ['dacha', 'cottage', 'villa'].includes(propertyType)
  const location = [listing.city, listing.district, listing.neighborhood, listing.address]
    .map(cleanTelegramText).filter(Boolean).join(', ')
  const price = Number(listing.price)
  const currency = String(listing.currency || 'UZS').toUpperCase()
  const unit = currency === 'UZS' ? 'so‘m' : currency
  const formattedPrice = Number.isFinite(price) && price > 0
    ? new Intl.NumberFormat('uz-UZ', { maximumFractionDigits: 2 }).format(price) + ' ' + unit
    : ''

  const details = [
    !isRent && propertyType ? '🏘 Mulk turi: ' + localizedPropertyType(propertyType) : '',
    listing.rooms != null ? '🛏 Xonalar: ' + listing.rooms : '',
    listing.area_m2 != null ? '📐 Maydon: ' + listing.area_m2 + ' m²' : '',
    listing.floor != null ? '🏢 Qavat: ' + listing.floor + (listing.floors_total != null ? '/' + listing.floors_total : '') : '',
    !isRent && listing.is_mortgage_available === true ? '🏦 Ipotekaga mumkin' : '',
  ].filter(Boolean)

  const rawDescription = cleanTelegramText(listing.description).replace(/\n+/g, ' ')
  const description = truncateAtWordBoundary(rawDescription, 300)
  const heading = isRent
    ? (isDacha ? '🏡 Dacha ijaraga beriladi' : '🔑 Ijaraga beriladi')
    : '🏠 Sotiladi'

  const lines = [
    heading,
    formattedPrice ? '💰 Narxi: ' + formattedPrice : '',
    ...details,
    location ? '📍 Manzil: ' + location : '',
    description ? '📝 ' + description : '',
    '🌐 RoyalHouse.uz orqali joylashtirildi',
  ].filter(Boolean)
  return lines.join('\n')
}

async function preparePaidListingCampaign(campaign: any, db: any) {
  if (campaign.destination !== 'channel' || !campaign.monetization_order_item_id) return { campaign, deferred: false }
  const { data: item, error: itemError } = await db.from('monetization_order_items')
    .select('listing_id,metadata').eq('id', campaign.monetization_order_item_id).maybeSingle()
  if (itemError || !item) throw new Error('Telegram e’lon buyurtmasi topilmadi.')
  const scheduledInput = item.metadata?.scheduled_at
  if (scheduledInput) {
    const scheduledMs = Date.parse(String(scheduledInput))
    if (!Number.isFinite(scheduledMs)) throw new Error('Telegram e’lon vaqti noto‘g‘ri saqlangan.')
    if (scheduledMs > Date.now()) {
      const { error: deferError } = await db.from('telegram_broadcast_campaigns')
        .update({ status: 'queued', scheduled_at: new Date(scheduledMs).toISOString(), scheduled_timezone: 'Asia/Tashkent' })
        .eq('id', campaign.id).eq('status', 'sending')
      if (deferError) throw deferError
      return { campaign, deferred: true }
    }
  }
  if (!item.listing_id) throw new Error('Telegram e’lonining listing_id qiymati topilmadi.')
  const { data: listing, error: listingError } = await db.from('listings')
    .select('id,title,description,listing_type,property_type,taxonomy_code,price,currency,area_m2,rooms,floor,floors_total,city,district,neighborhood,address,is_mortgage_available,status')
    .eq('id', item.listing_id).maybeSingle()
  if (listingError || !listing || listing.status !== 'active') throw new Error('Telegram uchun faol e’lon ma’lumotlari topilmadi.')

  // Paid listing campaigns must always use the listing's complete, ordered photo set.
  // Never trust a stale/partially overwritten campaign.media_urls array.
  const { data: listingImages, error: imagesError } = await db.from('listing_images')
    .select('id,sort_order,created_at')
    .eq('listing_id', item.listing_id)
    .order('sort_order', { ascending: true })
    .order('created_at', { ascending: true })
    .limit(10)
  if (imagesError) throw new Error('E’lon rasmlarini yuklab bo‘lmadi: ' + imagesError.message)

  const orderedMediaUrls = (listingImages || [])
    .filter((image: any) => typeof image.id === 'string' && image.id)
    .map((image: any) => '/api/listing-images/' + image.id)
  const mediaUrls = orderedMediaUrls.length ? orderedMediaUrls : (
    Array.isArray(campaign.media_urls) ? campaign.media_urls : []
  )

  return {
    campaign: {
      ...campaign,
      title: cleanTelegramText(listing.title) || campaign.title,
      message: formatPaidListingMessage(listing),
      media_urls: mediaUrls,
      media_url: mediaUrls[0] || campaign.media_url,
      media_type: 'image',
    },
    deferred: false,
  }
}

function captionWithLinks(text: string, links: string) {
  const remaining = Math.max(0, 1024 - links.length - (links ? 2 : 0))
  const normalized = cleanTelegramText(text)
  if (normalized.length <= remaining) return [normalized, links].filter(Boolean).join('\n\n')

  // Telegram media captions are limited to 1024 characters. Cut only at a
  // word boundary so a description never ends in the middle of a word.
  const candidate = normalized.slice(0, Math.max(1, remaining - 1))
  const boundary = candidate.lastIndexOf(' ')
  const safeText = (boundary > Math.floor(remaining * 0.55) ? candidate.slice(0, boundary) : candidate).trimEnd()
  return [safeText + '…', links].filter(Boolean).join('\n\n')
}
async function sendCampaignMessage(chatId: string, campaign: any, db: any) {
  const text = `<b>${escapeHtml(cleanTelegramText(campaign.title || ''))}</b>\n\n${escapeHtml(cleanTelegramText(campaign.message || ''))}`
  const buttonText = String(campaign.button_text || '')
  const buttonUrl = String(campaign.button_url || '')
  const replyMarkup = buttonText && buttonUrl ? { inline_keyboard: [[{ text: buttonText, url: buttonUrl }]] } : undefined
  const rawMediaUrl = String(campaign.media_url || '')
  const mediaType = campaign.media_type === 'image' || campaign.media_type === 'video' ? campaign.media_type : null

  const rawMediaUrls = Array.isArray(campaign.media_urls)
    ? campaign.media_urls.filter((value: unknown): value is string => typeof value === 'string').slice(0, 10)
    : []
  const mediaUrl = rawMediaUrl ? await resolveCampaignMediaUrl(rawMediaUrl, db) : ''
  const mediaUrls = await Promise.all(rawMediaUrls.map((url) => resolveCampaignMediaUrl(url, db)))

  if (campaign.destination === 'channel' && mediaUrls.length > 1) {
    // Telegram albums cannot carry reply_markup. Put both the listing and map
    // links into the first photo caption so the entire promotion is one post.
    const safeListingUrl = /^https:\/\/royalhouse\.uz\//i.test(buttonUrl) ? buttonUrl : ''
    const mapUrl = safeListingUrl ? `${safeListingUrl}#listing-location` : ''
    const listingIdMatch = safeListingUrl.split('/listings/')[1]?.match(/^([0-9a-f-]{36})(?:[#?]|$)/i) || null
    let listingForCta: any = null
    if (listingIdMatch) {
      const { data } = await db.from('listings')
        .select('id,listing_type,property_type,taxonomy_code,is_mortgage_available')
        .eq('id', listingIdMatch[1])
        .eq('status', 'active')
        .maybeSingle()
      listingForCta = data
    }
    const isDachaListing = listingForCta?.taxonomy_code === 'rent_dacha' ||
      ['dacha', 'cottage', 'villa'].includes(String(listingForCta?.property_type || '').toLowerCase())
    const isMortgageEligibleSale = listingForCta?.is_mortgage_available === true &&
      !['rent', 'ijara', 'daily'].includes(String(listingForCta?.listing_type || '').toLowerCase()) &&
      listingForCta?.taxonomy_code !== 'rent_dacha'
    const mortgageMarket = listingForCta?.listing_type === 'new_building' ||
      listingForCta?.property_type === 'new_building' ? 'primary' : 'secondary'
    const mortgageUrl = safeListingUrl && isMortgageEligibleSale
      ? `https://royalhouse.uz/ipoteka/kalkulyator?market=${mortgageMarket}&listingId=${encodeURIComponent(listingIdMatch?.[1] || '')}`
      : ''
    const bookingUrl = safeListingUrl && isDachaListing
      ? `${safeListingUrl.split('#')[0]}#booking-calendar`
      : ''
    const links = [
      mapUrl ? `📍 <a href="${mapUrl}">Xaritada ko‘rish</a>` : '',
      safeListingUrl ? `🏠 <a href="${safeListingUrl.split('#')[0]}">Batafsil ma’lumot</a>` : '',
      mortgageUrl ? `🧮 <a href="${mortgageUrl}">Ipotekaga hisoblash</a>` : '',
      bookingUrl ? `📅 <a href="${bookingUrl}">Bron qilish</a>` : '',
    ].filter(Boolean).join('  |  ')
    const caption = captionWithLinks(text, links)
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
      const context = await preparePaidListingCampaign(campaign, db)
      if (context.deferred) {
        results.push({ id: campaign.id, sent: 0, failed: 0 })
        continue
      }
      if (campaign.destination === 'channel') {
        const chatId = String(campaign.channel_chat_id || process.env.TELEGRAM_MARKETING_CHANNEL_ID || '')
        if (!chatId) throw new Error('TELEGRAM_MARKETING_CHANNEL_ID sozlanmagan')
        // Keep the previous post visible until the replacement album has been sent successfully.
        const { data: previousDeliveries } = campaign.monetization_order_item_id
          ? await db.from('telegram_broadcast_deliveries')
              .select('id,telegram_message_id')
              .eq('campaign_id', campaign.id)
              .eq('status', 'sent')
              .not('telegram_message_id', 'is', null)
          : { data: [] }
        const result = await sendCampaignMessage(chatId, context.campaign, db)

        // A Telegram single-photo post cannot be converted into an album in place.
        // After the complete replacement is live, remove the older post to avoid duplicates.
        for (const previous of previousDeliveries || []) {
          const previousMessageId = Number(previous.telegram_message_id || 0)
          if (!previousMessageId || previousMessageId === Number(result?.message_id || 0)) continue
          try {
            await telegram('deleteMessage', { chat_id: chatId, message_id: previousMessageId })
          } catch (deleteError) {
            console.error('[telegram campaign cron] previous post cleanup failed', campaign.id, previousMessageId,
              deleteError instanceof Error ? deleteError.message : 'Telegram deleteMessage failed')
          }
        }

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
