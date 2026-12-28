import { NextResponse } from 'next/server'
import { cookies } from 'next/headers'
import { serviceClient } from '@/utils/admin/auth'
import { ACCOUNT_SESSION_COOKIE, readAccountSession } from '@/utils/auth/account-session'

export const dynamic = 'force-dynamic'
export const maxDuration = 30

function clean(value: unknown, max = 240) {
  return String(value ?? '').trim().replace(/\s+/g, ' ').slice(0, max)
}

function formatPrice(price: unknown, currency: unknown) {
  const amount = Number(price)
  if (!Number.isFinite(amount) || amount <= 0) return ''
  const code = clean(currency, 8) || 'UZS'
  return `${new Intl.NumberFormat('uz-UZ', { maximumFractionDigits: 0 }).format(amount)} ${code === 'UZS' ? 'so‘m' : code}`
}

function makeFacts(listing: Record<string, any>) {
  const draft = listing.draft_data && typeof listing.draft_data === 'object' ? listing.draft_data : {}
  const attributes = draft.attributes && typeof draft.attributes === 'object' ? draft.attributes : {}
  const facts = [
    ['E’lon nomi', clean(listing.title, 160)],
    ['Mulk turi', clean(listing.property_type, 80)],
    ['Sotuv/ijara turi', clean(listing.listing_type, 40)],
    ['Narxi', formatPrice(listing.price, listing.currency)],
    ['Manzil', [listing.neighborhood, listing.district, listing.city].map(x => clean(x, 80)).filter(Boolean).join(', ')],
    ['Maydon', listing.area_m2 ? `${clean(listing.area_m2, 20)} m²` : ''],
    ['Xonalar', listing.rooms ? clean(listing.rooms, 12) : ''],
    ['Qavat', listing.floor ? `${clean(listing.floor, 12)}${listing.floors_total ? `/${clean(listing.floors_total, 12)}` : ''}` : ''],
    ['Ipoteka', listing.is_mortgage_available === true ? 'Ipotekaga mumkin' : listing.is_mortgage_available === false ? 'Ipoteka mavjud emas' : 'Ko‘rsatilmagan'],
    ['E’lon tavsifi', clean(listing.description, 900)],
  ].filter(([, value]) => Boolean(value)).map(([label, value]) => `${label}: ${value}`)
  const extra = Object.entries(attributes).filter(([, value]) => value !== null && value !== undefined && String(value).trim() !== '')
    .slice(0, 24).map(([key, value]) => `${clean(key, 60)}: ${clean(value, 100)}`)
  return [...facts, ...extra].join('\n')
}

function extractOutputText(payload: any) {
  if (typeof payload?.output_text === 'string' && payload.output_text.trim()) return payload.output_text.trim()
  return (payload?.output || []).flatMap((item: any) => item?.content || [])
    .map((part: any) => typeof part?.text === 'string' ? part.text : '')
    .filter(Boolean).join('\n').trim()
}

function toUzbekCyrillic(value: string) {
  const digraphs: Array<[RegExp, string]> = [[/sh/gi,'ш'],[/ch/gi,'ч'],[/yo/gi,'ё'],[/yu/gi,'ю'],[/ya/gi,'я'],[/ng/gi,'нг']]
  let text = value.replace(/[oO]['’ʻ‘ʼ]/g, m => m[0] === 'O' ? 'Ў' : 'ў').replace(/[gG]['’ʻ‘ʼ]/g, m => m[0] === 'G' ? 'Ғ' : 'ғ')
  for (const [pattern, replacement] of digraphs) text = text.replace(pattern, replacement)
  const map: Record<string,string> = {a:'а',b:'б',d:'д',e:'е',f:'ф',g:'г',h:'ҳ',i:'и',j:'ж',k:'к',l:'л',m:'м',n:'н',o:'о',p:'п',q:'қ',r:'р',s:'с',t:'т',u:'у',v:'в',x:'х',y:'й',z:'з',w:'в',c:'с'}
  return text.replace(/[a-z]/gi, ch => {
    const out = map[ch.toLowerCase()] || ch
    return ch === ch.toUpperCase() ? out.toUpperCase() : out
  })
}

function russianHeadlineFallback(listing: Record<string, any>) {
  const title = clean(listing.title_ru, 90)
  if (title) return title
  const raw = clean(listing.title, 140)
  const normalized = raw.toLowerCase()
  const property = /dacha|дача|hovli|house|uy/.test(normalized) ? 'дом' : 'квартира'
  const action = /ijara|аренда|rent/.test(String(listing.listing_type || '').toLowerCase()) ? 'сдаётся' : 'продаётся'
  const rooms = listing.rooms ? `, ${listing.rooms}-комнатная` : ''
  const district = clean(listing.district, 60)
  const city = clean(listing.city, 60)
  const place = [district, city].filter(Boolean).join(', ')
  return `${action} ${rooms ? rooms.trim() + ' ' : ''}${property}${place ? ' · ' + place : ''}`
}

function russianFallback(listing: Record<string, any>) {
  const location = [listing.neighborhood, listing.district, listing.city].map(x => clean(x, 70)).filter(Boolean).join(', ')
  const lines = [clean(listing.title_ru, 140) || 'Недвижимость продаётся', location ? `📍 Местоположение: ${location}` : '',
    formatPrice(listing.price, listing.currency) ? `💰 Цена: ${formatPrice(listing.price, listing.currency)}` : '',
    listing.rooms ? `🛏 Комнат: ${listing.rooms}` : '',
    listing.area_m2 ? `📐 Площадь: ${listing.area_m2} м²` : '',
    listing.floor ? `🏢 Этаж: ${listing.floor}${listing.floors_total ? ` из ${listing.floors_total}` : ''}` : '',
    listing.is_mortgage_available === true ? '🏦 Возможна ипотека' : listing.is_mortgage_available === false ? 'Ипотека не предусмотрена' : '',
    clean(listing.description, 600), 'Подробнее — на RoyalHouse.'].filter(Boolean)
  return lines.join('\n')
}

function fallback(listing: Record<string, any>) {
  const title = clean(listing.title, 140) || 'Ko‘chmas mulk'
  const location = [listing.neighborhood, listing.district, listing.city].map(x => clean(x, 70)).filter(Boolean).join(', ')
  const lines = [title, location, formatPrice(listing.price, listing.currency)]
  if (listing.rooms) lines.push(`${listing.rooms} xona`)
  if (listing.area_m2) lines.push(`${listing.area_m2} m²`)
  if (listing.floor) lines.push(`Qavat: ${listing.floor}${listing.floors_total ? `/${listing.floors_total}` : ''}`)
  if (listing.is_mortgage_available === true) lines.push('Ipotekaga olish mumkin.')
  else if (listing.is_mortgage_available === false && listing.listing_type !== 'rent') lines.push('Ipoteka mavjud emas.')
  if (listing.description) lines.push(clean(listing.description, 700))
  lines.push('Batafsil ma’lumot va bog‘lanish uchun RoyalHouse sahifasiga o‘ting.')
  return lines.filter(Boolean).join('\n')
}

function hashtags(listing: Record<string, any>) {
  const rent = String(listing.listing_type || '').toLowerCase().includes('rent')
  const type = String(listing.property_type || '').toLowerCase()
  const kind = type.includes('house') || type.includes('hovli') ? '#HovliSotiladi' : '#KvartiraSotiladi'
  const city = clean(listing.city, 40).toLowerCase().replace(/[^a-z0-9а-яёўқғҳʼ‘’-]/gi, '')
  const district = clean(listing.district, 40).toLowerCase().replace(/[^a-z0-9а-яёўқғҳʼ‘’-]/gi, '')
  const locationTag = district ? `#${district}` : city ? `#${city}` : '#Toshkent'
  const tags = ['#RoyalHouse', '#Toshkent', rent ? '#Ijara' : kind, '#UyJoy', locationTag]
  if (new Set(tags).size < 5) tags[4] = '#KoChmasMulk'
  return tags.slice(0, 5)
}

export async function POST(request: Request) {
  const jar = await cookies()
  const userId = readAccountSession(jar.get(ACCOUNT_SESSION_COOKIE)?.value)
  if (!userId) return NextResponse.json({ error: 'AUTH_REQUIRED' }, { status: 401 })
  const body = await request.json().catch(() => ({}))
  const listingId = String(body?.listingId || '').trim()
  const language = ['uz-latn','uz-cyrl','ru','uz-ru'].includes(body?.language) ? body.language : 'uz-latn'
  const languageInstruction = ({'uz-latn':'Write in Uzbek using Latin script.','uz-cyrl':'Write in Uzbek using Cyrillic script.','ru':'Write in natural Russian.','uz-ru':'Write bilingually in Uzbek and Russian: Uzbek Latin first, then a concise Russian version.'} as Record<string,string>)[language]
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(listingId)) {
    return NextResponse.json({ error: 'INVALID_LISTING_ID' }, { status: 400 })
  }
  const db = serviceClient()
  const { data: listing, error } = await db.from('listings')
    .select('id,owner_id,status,title,title_ru,description,listing_type,property_type,price,currency,area_m2,rooms,floor,floors_total,city,district,neighborhood,is_mortgage_available,draft_data')
    .eq('id', listingId).eq('owner_id', userId).maybeSingle()
  if (error) return NextResponse.json({ error: 'LISTING_LOOKUP_FAILED' }, { status: 500 })
  if (!listing || listing.status !== 'active') return NextResponse.json({ error: 'LISTING_NOT_ELIGIBLE' }, { status: 409 })

  const facts = makeFacts(listing)
  const tags = hashtags(listing)
  let caption = language === 'ru' ? russianFallback(listing) : fallback(listing)
  let headline = language === 'ru' ? russianHeadlineFallback(listing) : clean(listing.title, 90) || 'RoyalHouse e’loni'
  if (language === 'uz-cyrl') { headline = toUzbekCyrillic(headline); caption = toUzbekCyrillic(caption) }
  if (language === 'uz-ru') caption = fallback(listing) + '\n\n' + russianFallback(listing)
  let aiGenerated = false
  const apiKey = process.env.OPENAI_API_KEY
  if (apiKey) {
    try {
      const response = await fetch('https://api.openai.com/v1/responses', {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: process.env.OPENAI_MODEL || 'gpt-6',
          instructions: `You write polished Instagram real-estate captions for RoyalHouse. ${languageInstruction} Use only facts in the provided listing facts. Include every supplied important fact: price, location, rooms, area, floor and mortgage status when present. Do not invent or calculate anything. If mortgage status is “Ko‘rsatilmagan”, do not claim mortgage is available or unavailable. Do not invent amenities, repairs, nearby facilities, legal status or promises. Keep concise, readable and attractive, use line breaks and a few suitable emojis. End with a neutral invitation to see the listing on RoyalHouse. Return only the caption text.`,
          input: `Listing facts:\n${facts}`,
          max_output_tokens: 450,
        }),
        signal: AbortSignal.timeout(18000),
        cache: 'no-store',
      })
      if (response.ok) {
        const payload = await response.json()
        const output = extractOutputText(payload)
        const numberTokens = (value: string) => value.match(/\d+(?:[.,]\d+)?/g) || []
        const allowed = new Set(numberTokens(facts).map((x: string) => x.replace(',', '.')))
        const safe = numberTokens(output).every((x: string) => allowed.has(x.replace(',', '.')))
        const bilingualOutput = language !== 'uz-ru' || (/[A-Za-zА-Яа-яЁёЎўҚқҒғҲҳ]/.test(output) && /[А-Яа-яЁё]/.test(output))
        if (output && safe && bilingualOutput) { caption = language === 'uz-cyrl' ? toUzbekCyrillic(output) : output; aiGenerated = true }
      } else {
        console.error('[instagram-copy] OpenAI returned non-success', { status: response.status })
      }
    } catch (error) {
      console.error('[instagram-copy] OpenAI request failed', error)
    }
  }

  if (apiKey) {
    try {
      const titleResponse = await fetch('https://api.openai.com/v1/responses', {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: process.env.OPENAI_MODEL || 'gpt-6',
          instructions: `Write a concise real-estate Reel headline in the requested language: ${languageInstruction} Target 35–60 characters, maximum 65. Keep the essential facts: location, room count/property type, and whether it is for sale or rent. Never drop a room-count number or change sale/rent intent. Remove filler if needed, but keep the district/city name. Return one natural, clear headline only, no quotes.`,
          input: language === 'ru' ? (clean(listing.title_ru, 180) || clean(listing.title, 180) || 'RoyalHouse real-estate listing') : clean(listing.title, 180) || 'RoyalHouse real-estate listing',
          max_output_tokens: 80,
        }),
        signal: AbortSignal.timeout(10000),
        cache: 'no-store',
      })
      if (titleResponse.ok) {
        const payload = await titleResponse.json()
        const output = extractOutputText(payload)
        const sourceTitle = language === 'ru' ? (clean(listing.title_ru, 180) || clean(listing.title, 180)) : clean(listing.title, 180)
        const numberTokens = (value: string) => value.match(/\\d+(?:[.,]\\d+)?/g) || []
        const sourceLower = sourceTitle.toLocaleLowerCase()
        const outputLower = (output || '').toLocaleLowerCase()
        const saleIntent = /sotil|прода|sale/.test(sourceLower)
        const rentIntent = /ijara|arenda|аренд|сда[её]тся/.test(sourceLower)
        const numbersPreserved = numberTokens(sourceTitle).every((x: string) => numberTokens(output).some((y: string) => y.replace(',', '.') === x.replace(',', '.')))
        const intentPreserved = (!saleIntent || /sotil|прода|sale/.test(outputLower)) && (!rentIntent || /ijara|arenda|аренд|сда[её]тся/.test(outputLower))
        if (output && output.length <= 65 && numbersPreserved && intentPreserved) headline = language === 'uz-cyrl' ? toUzbekCyrillic(output) : output
        else if (sourceTitle.length > 65) headline = [clean(listing.district || listing.city, 35), numberTokens(sourceTitle)[0] ? numberTokens(sourceTitle)[0] + ' xonali' : '', saleIntent ? 'kvartira sotiladi' : rentIntent ? 'ijaraga beriladi' : ''].filter(Boolean).join(' ')
        else headline = sourceTitle;
      }
    } catch (error) {
      console.error('[instagram-copy] headline translation failed', error)
    }
  }

  return NextResponse.json({
    headline,
    caption,
    hashtags: tags,
    aiGenerated,
    source: 'verified_listing_fields',
    language,
  }, { headers: { 'Cache-Control': 'private, no-store' } })
}
