import { NextResponse } from 'next/server'
import { requireSuperAdmin, serviceClient } from '@/utils/admin/auth'

export const dynamic = 'force-dynamic'
export const revalidate = 0

function isMissingCampaignSchema(error: { code?: string; message?: string } | null) {
  if (!error) return false
  return error.code === '42P01' || error.code === 'PGRST205' ||
    /instagram_ad_campaigns.*(does not exist|not found)|relation .*instagram_ad_campaigns/i.test(error.message || '')
}

export async function GET(request: Request) {
  const { admin, error } = await requireSuperAdmin()
  if (error || !admin) return NextResponse.json({ error }, { status: error === 'Unauthorized' ? 401 : 403 })

  const listingId = new URL(request.url).searchParams.get('listingId')?.trim() || ''
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(listingId)) {
    return NextResponse.json({ error: 'INVALID_LISTING_ID' }, { status: 400 })
  }

  const db = serviceClient()
  const [
    { data: listing, error: listingError },
    { data: images, error: imagesError },
    { data: pricing, error: pricingError },
  ] = await Promise.all([
    db.from('listings').select('id,title,title_ru,status,owner_id,primary_image_url,price,currency,city,district').eq('id', listingId).maybeSingle(),
    db.from('listing_images').select('storage_path,image_url,sort_order,created_at').eq('listing_id', listingId).order('sort_order', { ascending: true }).order('created_at', { ascending: true }).limit(5),
    db.from('instagram_promotion_pricing').select('daily_budget_usd,sales_enabled').eq('id', true).maybeSingle(),
  ])
  if (listingError || imagesError || pricingError) {
    const failed = listingError || imagesError || pricingError
    console.error('[instagram-listing-preflight] base lookup failed', { code: failed?.code })
    return NextResponse.json({ error: 'LISTING_PREFLIGHT_BASE_LOOKUP_FAILED' }, { status: 500 })
  }
  if (!listing) return NextResponse.json({ error: 'LISTING_NOT_FOUND' }, { status: 404 })

  // Campaign lifecycle migration is intentionally a separate release gate.
  // Missing schema is reported as a readiness blocker, not as a generic listing lookup failure.
  const { data: existing, error: existingError } = await db
    .from('instagram_ad_campaigns')
    .select('id,status,meta_ad_id')
    .eq('listing_id', listingId)
    .order('created_at', { ascending: false })
    .limit(5)
  const campaignSchemaReady = !isMissingCampaignSchema(existingError)
  if (existingError && campaignSchemaReady) {
    console.error('[instagram-listing-preflight] campaign lookup failed', { code: existingError.code })
    return NextResponse.json({ error: 'INSTAGRAM_CAMPAIGN_LOOKUP_FAILED' }, { status: 500 })
  }

  const image = images?.[0]
  let imageReady = false
  let imageCheck = 'NO_LISTING_IMAGE'
  if (image?.storage_path) {
    const { data, error: signError } = await db.storage.from('listing-images').createSignedUrl(image.storage_path, 60)
    imageReady = Boolean(data?.signedUrl && !signError)
    imageCheck = imageReady ? 'PRIVATE_STORAGE_IMAGE_ACCESSIBLE' : 'STORAGE_SIGNING_FAILED'
  } else {
    const rawUrl = String(image?.image_url || listing.primary_image_url || '')
    try {
      const url = new URL(rawUrl)
      const origin = process.env.NEXT_PUBLIC_SUPABASE_URL ? new URL(process.env.NEXT_PUBLIC_SUPABASE_URL).origin : ''
      imageReady = url.protocol === 'https:' && Boolean(origin) && url.origin === origin
      imageCheck = imageReady ? 'TRUSTED_SUPABASE_IMAGE_URL' : 'IMAGE_URL_NOT_IN_TRUSTED_STORAGE'
    } catch {
      imageCheck = 'IMAGE_URL_INVALID'
    }
  }

  const required = ['instagram_listing_1d', 'instagram_listing_3d', 'instagram_listing_7d']
  const { data: products, error: productsError } = await db.from('monetization_products').select('code,active,price_uzs').in('code', required)
  if (productsError) {
    console.error('[instagram-listing-preflight] product lookup failed', { code: productsError.code })
    return NextResponse.json({ error: 'INSTAGRAM_PRODUCTS_LOOKUP_FAILED' }, { status: 500 })
  }

  const checks = {
    listingActive: listing.status === 'active',
    imageReady,
    pricingConfigured: Boolean(pricing),
    salesEnabled: Boolean(pricing?.sales_enabled),
    metaBudgetAtLeastMinimum: Number(pricing?.daily_budget_usd || 0) >= 2.5,
    allPackagesPresent: required.every(code => (products || []).some(product => product.code === code)),
    allPackagesActive: required.every(code => (products || []).some(product => product.code === code && product.active)),
    campaignSchemaReady,
  }
  return NextResponse.json({
    checkedAt: new Date().toISOString(),
    listing: { id: listing.id, title: listing.title, titleRu: listing.title_ru, status: listing.status, price: listing.price, currency: listing.currency, city: listing.city, district: listing.district },
    image: { ready: imageReady, check: imageCheck, availableImages: images?.length || 0 },
    pricing: { dailyBudgetUsd: pricing?.daily_budget_usd ?? null, salesEnabled: Boolean(pricing?.sales_enabled), packages: products || [] },
    campaignSchema: {
      ready: campaignSchemaReady,
      error: campaignSchemaReady ? null : 'INSTAGRAM_CAMPAIGN_SCHEMA_NOT_APPLIED',
      message: campaignSchemaReady ? null : 'Production Supabase’da Instagram campaign lifecycle migratsiyasi hali qo‘llanmagan.',
    },
    existingCampaigns: campaignSchemaReady ? (existing || []).map(item => ({ id: item.id, status: item.status, hasMetaAd: Boolean(item.meta_ad_id) })) : [],
    checks,
    // A manual PAUSED Meta test is not a customer sale: keep commercial sales
    // disabled until billing/scheduler/live release gates are separately approved.
    readyForPausedPreparation: checks.listingActive && checks.imageReady && checks.pricingConfigured && checks.metaBudgetAtLeastMinimum && checks.campaignSchemaReady,
    readyForPublicSales: checks.listingActive && checks.imageReady && checks.pricingConfigured && checks.salesEnabled && checks.metaBudgetAtLeastMinimum && checks.allPackagesPresent && checks.allPackagesActive && checks.campaignSchemaReady,
    note: 'Read-only check only. Does not create Meta objects, change pricing, activate sales, or spend money.',
  }, { headers: { 'Cache-Control': 'private, no-store, max-age=0' } })
}
