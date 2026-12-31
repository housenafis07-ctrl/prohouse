import 'server-only'
import { diagnoseMetaAssets } from '@/lib/meta/instagram-ads'

type Db = any
type Campaign = {
  id: string
  order_id: string
  user_id: string
  listing_id: string
  instagram_media_id?: string | null
  duration_days: number
  starts_at: string | null
  ends_at: string | null
  meta_campaign_id: string | null
  meta_adset_id: string | null
  meta_creative_id: string | null
  meta_ad_id: string | null
  targeting?: { location_scope?: string; location_name?: string } | null
}

const GRAPH_VERSION = process.env.META_GRAPH_API_VERSION?.trim() || 'v27.0'

function configuredId(value: string | undefined, prefix?: string) {
  const id = value?.trim() || ''
  return prefix && id.startsWith(prefix) ? id.slice(prefix.length) : id
}

async function graphPost(path: string, token: string, fields: Record<string, string>, step: string) {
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
    if (Number(error.error_subcode) === 1885183) {
      throw new Error(
        'META_APP_DEVELOPMENT_MODE [creative]: Meta App hozir Development Mode’da. ' +
        'Meta Ads Manager reklama kreativini yaratish uchun ilova Live (Public) holatida bo‘lishi shart. ' +
        'Meta for Developers → RoyalHouse Ads → App settings / App mode bo‘limida Live rejimini yoqing; ' +
        'Privacy Policy URL va talab qilingan ilova ma’lumotlarini to‘ldiring. ' +
        'So‘ng yangi PAUSED sinovini yarating. Reklama avtomatik yoqilmaydi va budjet sarflanmaydi.' +
        (error.fbtrace_id ? ` Meta trace: ${String(error.fbtrace_id).slice(0, 80)}` : '')
      )
    }
    const details = [error.error_subcode ? `subcode=${error.error_subcode}` : '', error.error_user_title ? `title=${String(error.error_user_title).slice(0, 120)}` : '', error.error_user_msg ? `hint=${String(error.error_user_msg).slice(0, 240)}` : '', error.fbtrace_id ? `trace=${String(error.fbtrace_id).slice(0, 80)}` : ''].filter(Boolean).join('; ')
    throw new Error(`META_${Number(error.code) || 'API'} [${step}]: ${String(error.message || 'Meta API request failed').slice(0, 240)}${details ? ` (${details})` : ''}`)
  }
  return String(payload.id)
}


async function resolveInstagramHousingGeo(targeting: Campaign['targeting'], token: string) {
  const scope = targeting?.location_scope || 'country'
  if (scope === 'country') return { countries: ['UZ'] }
  const name = String(targeting?.location_name || '').trim()
  if (!name || !['region','city','district'].includes(scope)) throw new Error('INSTAGRAM_TARGET_LOCATION_INVALID')
  const locationType = scope === 'district' ? 'subcity' : scope
  const params = new URLSearchParams({
    type: 'adgeolocation',
    location_types: JSON.stringify([locationType]),
    q: name,
    country_code: 'UZ',
    limit: '25',
    access_token: token,
  })
  const response = await fetch(`https://graph.facebook.com/${GRAPH_VERSION}/search?${params.toString()}`, {
    cache: 'no-store', signal: AbortSignal.timeout(15000),
  })
  const payload = await response.json().catch(() => ({}))
  if (!response.ok || payload?.error) throw new Error('META_GEOLOCATION_LOOKUP_FAILED')
  const normalize = (value: string) => value.normalize('NFKD').replace(/[\\u0300-\\u036f]/g, '').toLocaleLowerCase().replace(/[^a-z0-9а-яёўқғҳ]+/gi, ' ').trim()
  const wanted = normalize(name)
  const rows = Array.isArray(payload?.data) ? payload.data : []
  const exact = rows.find((item: any) => normalize(String(item.name || '')) === wanted && String(item.country_code || '').toUpperCase() === 'UZ')
  if (!exact?.key) throw new Error('META_TARGET_LOCATION_NOT_FOUND: ' + name)
  if (scope === 'region') return { regions: [{ key: String(exact.key) }] }
  if (scope === 'city') return { cities: [{ key: String(exact.key) }] }
  return { subcities: [{ key: String(exact.key) }] }
}

async function saveMetaId(db: Db, campaignId: string, column: string, value: string, table: 'instagram_ad_campaigns' | 'instagram_ad_test_runs') {
  const allowed = new Set(['meta_campaign_id','meta_adset_id','meta_creative_id','meta_ad_id'])
  if (!allowed.has(column)) throw new Error('INVALID_META_ID_FIELD')
  const { error } = await db.from(table)
    .update({ [column]: value, updated_at: new Date().toISOString() })
    .eq('id', campaignId)
  if (error) throw new Error('META_ID_PERSIST_FAILED')
}

/** Create every Meta object as PAUSED. This function never activates or spends. */
export async function preparePausedInstagramAd(
  db: Db,
  campaign: Campaign,
  options: { table?: 'instagram_ad_campaigns' | 'instagram_ad_test_runs'; allowSalesDisabled?: boolean } = {},
) {
  const targetTable = options.table || 'instagram_ad_campaigns'
  const token = process.env.META_SYSTEM_USER_ACCESS_TOKEN?.trim() || ''
  const adAccountId = configuredId(process.env.META_AD_ACCOUNT_ID, 'act_')
  const pageId = configuredId(process.env.META_PAGE_ID)
  const instagramActorId = configuredId(process.env.META_INSTAGRAM_USER_ID)
  if (!token || !adAccountId || !pageId || !instagramActorId) throw new Error('META_CONFIGURATION_INCOMPLETE')

  // Do not infer App Mode locally. Attempt the approved PAUSED-only test against Meta;
  // Meta remains authoritative and may reject creation while the app is in Development Mode.
  // Every object is created with status=PAUSED; this path never activates delivery.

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

  let imageUrl = ''
  if (!campaign.instagram_media_id) {
    const { data: imageRows, error: imagesError } = await db.from('listing_images')
      .select('storage_path,image_url,sort_order,created_at')
      .eq('listing_id', listing.id)
      .order('sort_order', { ascending: true })
      .order('created_at', { ascending: true })
      .limit(1)
    if (imagesError) throw new Error('INSTAGRAM_LISTING_IMAGE_LOOKUP_FAILED')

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
  }

  const now = new Date()
  const startsAt = campaign.starts_at ? new Date(campaign.starts_at) : now
  const endsAt = campaign.ends_at ? new Date(campaign.ends_at) : new Date(startsAt.getTime() + campaign.duration_days * 24 * 60 * 60 * 1000)
  if (!Number.isFinite(startsAt.getTime()) || !Number.isFinite(endsAt.getTime()) || endsAt <= startsAt) {
    throw new Error('INSTAGRAM_CAMPAIGN_SCHEDULE_INVALID')
  }

  const { data: pricing, error: pricingError } = await db.from('instagram_promotion_pricing')
    .select('daily_budget_usd,sales_enabled').eq('id', true).maybeSingle()
  if (pricingError || !pricing || (!options.allowSalesDisabled && !pricing.sales_enabled)) throw new Error('INSTAGRAM_PROMOTION_SALES_DISABLED')
  // The paid one-day test uses a hard lifetime cap, not a daily budget.
  // Meta requires the ad-set schedule to exceed 24h; the RoyalHouse scheduler
  // still pauses delivery at campaign.ends_at (24h), so the extra buffer does not
  // extend the user's paid delivery window.
  const lifetimeBudgetCents = Math.round(Number(pricing.daily_budget_usd) * 100)
  if (!Number.isSafeInteger(lifetimeBudgetCents) || lifetimeBudgetCents < 250) throw new Error('INSTAGRAM_META_BUDGET_BELOW_MINIMUM')
  const metaScheduleEndsAt = new Date(endsAt.getTime() + 2 * 60 * 60 * 1000)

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
      special_ad_categories: JSON.stringify(['HOUSING']),
      special_ad_category_country: JSON.stringify(['UZ']),
      is_adset_budget_sharing_enabled: false,
      buying_type: 'AUCTION',
    }, 'campaign')
    await saveMetaId(db, campaign.id, 'meta_campaign_id', metaCampaignId, targetTable)
  }

  if (!metaAdsetId) {
    metaAdsetId = await graphPost(`act_${adAccountId}/adsets`, token, {
      name: `RoyalHouse ${label} Ad Set`,
      campaign_id: metaCampaignId,
      lifetime_budget: String(lifetimeBudgetCents),
      billing_event: 'IMPRESSIONS',
      optimization_goal: 'LINK_CLICKS',
      bid_strategy: 'LOWEST_COST_WITHOUT_CAP',
      start_time: startsAt.toISOString(),
      end_time: metaScheduleEndsAt.toISOString(),
      targeting: JSON.stringify({
        geo_locations: await resolveInstagramHousingGeo(campaign.targeting, token),
        publisher_platforms: ['instagram'],
        instagram_positions: ['stream', 'story', 'reels'],
        // HOUSING is a Special Ad Category: Meta controls age/gender eligibility.
        // Do not send restrictive age or gender fields; the effective audience is 18+ and all genders.
      }),
      status: 'PAUSED',
    }, 'adset')
    await saveMetaId(db, campaign.id, 'meta_adset_id', metaAdsetId, targetTable)
  }

  const listingUrl = `https://royalhouse.uz/api/instagram/click/${encodeURIComponent(campaign.id)}`
  const description = [
    String(listing.title || 'RoyalHouse e’loni').slice(0, 180),
    listing.price ? `Narxi: ${new Intl.NumberFormat('uz-UZ').format(Number(listing.price))} ${listing.currency || 'UZS'}` : '',
    [listing.district, listing.city].filter(Boolean).join(', '),
  ].filter(Boolean).join(' · ')

  if (!metaCreativeId) {
    metaCreativeId = await graphPost(`act_${adAccountId}/adcreatives`, token, campaign.instagram_media_id
      ? {
          name: `RoyalHouse ${label} Existing Reel`,
          instagram_user_id: instagramActorId,
          source_instagram_media_id: campaign.instagram_media_id,
          url_tags: `utm_source=instagram&utm_medium=paid_social&utm_campaign=${encodeURIComponent(label)}`,
        }
      : {
          name: `RoyalHouse ${label} Creative`,
          object_story_spec: JSON.stringify({
            page_id: pageId,
            instagram_user_id: instagramActorId,
            link_data: {
              link: listingUrl,
              picture: imageUrl,
              message: description,
              call_to_action: { type: 'LEARN_MORE', value: { link: listingUrl } },
            },
          }),
        }, 'creative')
    await saveMetaId(db, campaign.id, 'meta_creative_id', metaCreativeId, targetTable)
  }

  if (!metaAdId) {
    metaAdId = await graphPost(`act_${adAccountId}/ads`, token, {
      name: `RoyalHouse ${label} Ad`,
      adset_id: metaAdsetId,
      creative: JSON.stringify({ creative_id: metaCreativeId }),
      status: 'PAUSED',
    }, 'ad')
    await saveMetaId(db, campaign.id, 'meta_ad_id', metaAdId, targetTable)
  }

  const finalStatus = targetTable === 'instagram_ad_test_runs' ? 'prepared_paused' : 'scheduled'
  const { error: updateError } = await db.from(targetTable)
    .update({ status: finalStatus, last_error: null, updated_at: new Date().toISOString() })
    .eq('id', campaign.id).eq('status', 'preparing')
  if (updateError) throw new Error('INSTAGRAM_CAMPAIGN_STATE_SAVE_FAILED')

  if (targetTable === 'instagram_ad_campaigns') {
    await db.from('instagram_ad_campaign_events').insert({
      campaign_id: campaign.id,
      event_type: 'meta_objects_prepared_paused',
      details: { meta_campaign_id: metaCampaignId, meta_adset_id: metaAdsetId, meta_creative_id: metaCreativeId, meta_ad_id: metaAdId },
    })
  }

  return { status: finalStatus, metaAdId, startsAt: startsAt.toISOString(), endsAt: endsAt.toISOString() }
}

async function updateMetaObjectStatus(objectId: string, status: 'ACTIVE' | 'PAUSED', step: string) {
  const token = process.env.META_SYSTEM_USER_ACCESS_TOKEN?.trim() || ''
  if (!token || !objectId) throw new Error('META_CONFIGURATION_INCOMPLETE')
  const body = new URLSearchParams({ status, access_token: token })
  const response = await fetch(`https://graph.facebook.com/${GRAPH_VERSION}/${encodeURIComponent(objectId)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
    cache: 'no-store',
    signal: AbortSignal.timeout(20_000),
  })
  const payload = await response.json().catch(() => ({}))
  if (!response.ok || payload?.error || payload?.success !== true) {
    const error = payload?.error || {}
    throw new Error(`META_STATUS_${Number(error.code) || 'API'} [${step}]: ${String(error.message || 'Meta status update failed').slice(0, 240)}`)
  }
}

/** Update all three Meta delivery levels in a safe order. */
export async function setMetaCampaignDeliveryStatus(
  objects: { campaignId: string | null; adsetId: string | null; adId: string | null },
  status: 'ACTIVE' | 'PAUSED',
) {
  if (!objects.campaignId || !objects.adsetId || !objects.adId) {
    throw new Error('META_CAMPAIGN_HIERARCHY_INCOMPLETE')
  }
  const steps = status === 'ACTIVE'
    ? [
        { id: objects.campaignId, name: 'campaign' },
        { id: objects.adsetId, name: 'adset' },
        { id: objects.adId, name: 'ad' },
      ]
    : [
        { id: objects.adId, name: 'ad' },
        { id: objects.adsetId, name: 'adset' },
        { id: objects.campaignId, name: 'campaign' },
      ]
  for (const step of steps) await updateMetaObjectStatus(step.id, status, step.name)
}
