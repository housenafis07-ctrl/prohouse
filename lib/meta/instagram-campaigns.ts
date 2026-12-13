import 'server-only'
import { diagnoseMetaAssets } from '@/lib/meta/instagram-ads'

type Db = any
type Campaign = {
  id: string
  order_id: string
  user_id: string
  listing_id: string
  duration_days: number
  starts_at: string | null
  ends_at: string | null
  meta_campaign_id: string | null
  meta_adset_id: string | null
  meta_creative_id: string | null
  meta_ad_id: string | null
}

const GRAPH_VERSION = process.env.META_GRAPH_API_VERSION?.trim() || 'v27.0'

function configuredId(value: string | undefined, prefix?: string) {
  const id = value?.trim() || ''
  return prefix && id.startsWith(prefix) ? id.slice(prefix.length) : id
}

async function graphPost(path: string, token: string, fields: Record<string, string>) {
  const body = new URLSearchParams({ ...fields, access_token: token })
  const response = await fetch(`https://graph.facebook.com/${GRAPH_VERSION}/${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
    cache: 'no-store',
    signal: AbortSignal.timeout(20_000),
  })
  const payload = await response.json().catch(() => ({}))
  if (!response.ok || payload?.error || !payload?.id) {
    const error = payload?.error || {}
    throw new Error(`META_${Number(error.code) || 'API'}: ${String(error.message || 'Meta API request failed').slice(0, 240)}`)
  }
  return String(payload.id)
}

async function saveMetaId(db: Db, campaignId: string, column: string, value: string) {
  const allowed = new Set(['meta_campaign_id','meta_adset_id','meta_creative_id','meta_ad_id'])
  if (!allowed.has(column)) throw new Error('INVALID_META_ID_FIELD')
  const { error } = await db.from('instagram_ad_campaigns')
    .update({ [column]: value, updated_at: new Date().toISOString() })
    .eq('id', campaignId)
  if (error) throw new Error('META_ID_PERSIST_FAILED')
}

/** Create every Meta object as PAUSED. This function never activates or spends. */
export async function preparePausedInstagramAd(db: Db, campaign: Campaign) {
  const token = process.env.META_SYSTEM_USER_ACCESS_TOKEN?.trim() || ''
  const adAccountId = configuredId(process.env.META_AD_ACCOUNT_ID, 'act_')
  const pageId = configuredId(process.env.META_PAGE_ID)
  const instagramActorId = configuredId(process.env.META_INSTAGRAM_USER_ID)
  if (!token || !adAccountId || !pageId || !instagramActorId) throw new Error('META_CONFIGURATION_INCOMPLETE')

  const diagnostics = await diagnoseMetaAssets()
  if (!diagnostics.adAccount.ok || !diagnostics.page.ok || !diagnostics.instagram.ok) {
    throw new Error('META_ASSET_PREFLIGHT_FAILED')
  }
  if (diagnostics.adAccount.currency !== 'USD' || diagnostics.adAccount.timezone_name !== 'Asia/Tashkent') {
    throw new Error('META_AD_ACCOUNT_CURRENCY_OR_TIMEZONE_MISMATCH')
  }
  if (diagnostics.instagram.id !== instagramActorId) throw new Error('META_INSTAGRAM_ACTOR_MISMATCH')
  if (diagnostics.page.id !== pageId) throw new Error('META_PAGE_MISMATCH')

  const { data: listing, error: listingError } = await db.from('listings')
    .select('id,owner_id,status,title,primary_image_url,price,currency,city,district')
    .eq('id', campaign.listing_id).maybeSingle()
  if (listingError || !listing || listing.owner_id !== campaign.user_id || listing.status !== 'active') {
    throw new Error('INSTAGRAM_LISTING_NOT_ELIGIBLE')
  }

  const { data: imageRows, error: imagesError } = await db.from('listing_images')
    .select('storage_path,image_url,sort_order,created_at')
    .eq('listing_id', listing.id)
    .order('sort_order', { ascending: true })
    .order('created_at', { ascending: true })
    .limit(1)
  if (imagesError) throw new Error('INSTAGRAM_LISTING_IMAGE_LOOKUP_FAILED')

  let imageUrl = ''
  const image = imageRows?.[0]
  if (image?.storage_path) {
    const { data: signed, error } = await db.storage.from('listing-images').createSignedUrl(image.storage_path, 24 * 60 * 60)
    if (error || !signed?.signedUrl) throw new Error('INSTAGRAM_IMAGE_SIGNING_FAILED')
    imageUrl = signed.signedUrl
  } else {
    imageUrl = String(image?.image_url || listing.primary_image_url || '')
    const url = new URL(imageUrl)
    const supabaseOrigin = process.env.NEXT_PUBLIC_SUPABASE_URL ? new URL(process.env.NEXT_PUBLIC_SUPABASE_URL).origin : ''
    if (url.protocol !== 'https:' || !supabaseOrigin || url.origin !== supabaseOrigin) {
      throw new Error('INSTAGRAM_IMAGE_NOT_IN_TRUSTED_STORAGE')
    }
  }

  const now = new Date()
  const startsAt = campaign.starts_at ? new Date(campaign.starts_at) : now
  const endsAt = campaign.ends_at ? new Date(campaign.ends_at) : new Date(startsAt.getTime() + campaign.duration_days * 24 * 60 * 60 * 1000)
  if (!Number.isFinite(startsAt.getTime()) || !Number.isFinite(endsAt.getTime()) || endsAt <= startsAt) {
    throw new Error('INSTAGRAM_CAMPAIGN_SCHEDULE_INVALID')
  }

  const { data: pricing, error: pricingError } = await db.from('instagram_promotion_pricing')
    .select('daily_budget_usd,sales_enabled').eq('id', true).maybeSingle()
  if (pricingError || !pricing || !pricing.sales_enabled) throw new Error('INSTAGRAM_PROMOTION_SALES_DISABLED')
  const dailyBudgetCents = Math.round(Number(pricing.daily_budget_usd) * 100)
  if (!Number.isSafeInteger(dailyBudgetCents) || dailyBudgetCents < 250) throw new Error('INSTAGRAM_META_BUDGET_BELOW_MINIMUM')

  const label = `RH-${campaign.id.slice(0, 8)}`
  let metaCampaignId = campaign.meta_campaign_id
  let metaAdsetId = campaign.meta_adset_id
  let metaCreativeId = campaign.meta_creative_id
  let metaAdId = campaign.meta_ad_id

  if (!metaCampaignId) {
    metaCampaignId = await graphPost(`act_${adAccountId}/campaigns`, token, {
      name: `RoyalHouse ${label}`,
      objective: 'OUTCOME_TRAFFIC',
      status: 'PAUSED',
      special_ad_categories: '[]',
      buying_type: 'AUCTION',
    })
    await saveMetaId(db, campaign.id, 'meta_campaign_id', metaCampaignId)
  }

  if (!metaAdsetId) {
    metaAdsetId = await graphPost(`act_${adAccountId}/adsets`, token, {
      name: `RoyalHouse ${label} Ad Set`,
      campaign_id: metaCampaignId,
      daily_budget: String(dailyBudgetCents),
      billing_event: 'IMPRESSIONS',
      optimization_goal: 'LINK_CLICKS',
      bid_strategy: 'LOWEST_COST_WITHOUT_CAP',
      start_time: startsAt.toISOString(),
      end_time: endsAt.toISOString(),
      targeting: JSON.stringify({
        age_min: 18,
        geo_locations: { countries: ['UZ'] },
        publisher_platforms: ['instagram'],
        instagram_positions: ['stream', 'story', 'reels'],
      }),
      status: 'PAUSED',
    })
    await saveMetaId(db, campaign.id, 'meta_adset_id', metaAdsetId)
  }

  const listingUrl = `https://royalhouse.uz/api/instagram/click/${encodeURIComponent(campaign.id)}`
  const description = [
    String(listing.title || 'RoyalHouse e’loni').slice(0, 180),
    listing.price ? `Narxi: ${new Intl.NumberFormat('uz-UZ').format(Number(listing.price))} ${listing.currency || 'UZS'}` : '',
    [listing.district, listing.city].filter(Boolean).join(', '),
  ].filter(Boolean).join(' · ')

  if (!metaCreativeId) {
    metaCreativeId = await graphPost(`act_${adAccountId}/adcreatives`, token, {
      name: `RoyalHouse ${label} Creative`,
      object_story_spec: JSON.stringify({
        page_id: pageId,
        instagram_actor_id: instagramActorId,
        link_data: {
          link: listingUrl,
          image_url: imageUrl,
          message: description,
          call_to_action: { type: 'LEARN_MORE', value: { link: listingUrl } },
        },
      }),
    })
    await saveMetaId(db, campaign.id, 'meta_creative_id', metaCreativeId)
  }

  if (!metaAdId) {
    metaAdId = await graphPost(`act_${adAccountId}/ads`, token, {
      name: `RoyalHouse ${label} Ad`,
      adset_id: metaAdsetId,
      creative: JSON.stringify({ creative_id: metaCreativeId }),
      status: 'PAUSED',
    })
    await saveMetaId(db, campaign.id, 'meta_ad_id', metaAdId)
  }

  const { error: updateError } = await db.from('instagram_ad_campaigns')
    .update({ status: 'scheduled', last_error: null, updated_at: new Date().toISOString() })
    .eq('id', campaign.id).eq('status', 'preparing')
  if (updateError) throw new Error('INSTAGRAM_CAMPAIGN_STATE_SAVE_FAILED')

  await db.from('instagram_ad_campaign_events').insert({
    campaign_id: campaign.id,
    event_type: 'meta_objects_prepared_paused',
    details: { meta_campaign_id: metaCampaignId, meta_adset_id: metaAdsetId, meta_creative_id: metaCreativeId, meta_ad_id: metaAdId },
  })

  return { status: 'scheduled', metaAdId, startsAt: startsAt.toISOString(), endsAt: endsAt.toISOString() }
}

export async function setMetaAdStatus(adId: string, status: 'ACTIVE' | 'PAUSED') {
  const token = process.env.META_SYSTEM_USER_ACCESS_TOKEN?.trim() || ''
  if (!token || !adId) throw new Error('META_CONFIGURATION_INCOMPLETE')
  const body = new URLSearchParams({ status, access_token: token })
  const response = await fetch(`https://graph.facebook.com/${GRAPH_VERSION}/${encodeURIComponent(adId)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
    cache: 'no-store',
    signal: AbortSignal.timeout(20_000),
  })
  const payload = await response.json().catch(() => ({}))
  if (!response.ok || payload?.error || payload?.success !== true) {
    const error = payload?.error || {}
    throw new Error(`META_STATUS_${Number(error.code) || 'API'}: ${String(error.message || 'Meta status update failed').slice(0, 240)}`)
  }
}


export type MetaAdInsights = {
  impressions: number; reach: number; clicks: number; spend: number; ctr: number; cpc: number; cpm: number;
  date_start: string | null; date_stop: string | null;
}

/** Fetch one ad's lifetime delivery metrics. Never returns or logs credentials. */
export async function syncMetaAdInsights(db: Db, campaign: { id: string; meta_ad_id: string }) {
  const token = process.env.META_SYSTEM_USER_ACCESS_TOKEN?.trim() || ''
  if (!token || !campaign.meta_ad_id) throw new Error('META_CONFIGURATION_INCOMPLETE')
  const url = new URL('https://graph.facebook.com/' + GRAPH_VERSION + '/' + encodeURIComponent(campaign.meta_ad_id) + '/insights')
  url.searchParams.set('fields', 'impressions,reach,clicks,spend,ctr,cpc,cpm,date_start,date_stop')
  url.searchParams.set('date_preset', 'maximum')
  url.searchParams.set('access_token', token)
  const response = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(20_000) })
  const payload = await response.json().catch(() => ({}))
  if (!response.ok || payload?.error) {
    const error = payload?.error || {}
    throw new Error('META_INSIGHTS_' + (Number(error.code) || 'API') + ': ' + String(error.message || 'Meta insights request failed').slice(0, 200))
  }
  const row = Array.isArray(payload?.data) ? payload.data[0] : null
  const numeric = (value: unknown) => { const parsed = Number(value ?? 0); return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0 }
  const insights: MetaAdInsights = {
    impressions: numeric(row?.impressions), reach: numeric(row?.reach), clicks: numeric(row?.clicks), spend: numeric(row?.spend),
    ctr: numeric(row?.ctr), cpc: numeric(row?.cpc), cpm: numeric(row?.cpm),
    date_start: typeof row?.date_start === 'string' ? row.date_start : null,
    date_stop: typeof row?.date_stop === 'string' ? row.date_stop : null,
  }
  const syncedAt = new Date().toISOString()
  const { error } = await db.from('instagram_ad_campaigns').update({ meta_insights: insights, insights_synced_at: syncedAt, insights_error: null, updated_at: syncedAt }).eq('id', campaign.id).eq('meta_ad_id', campaign.meta_ad_id)
  if (error) throw new Error('META_INSIGHTS_PERSIST_FAILED')
  return { campaignId: campaign.id, insights, syncedAt }
}
