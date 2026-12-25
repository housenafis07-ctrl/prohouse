import 'server-only'

const GRAPH_VERSION = process.env.META_GRAPH_API_VERSION?.trim() || 'v27.0'

export type MetaAssetCheck = {
  ok: boolean
  id?: string
  name?: string
  username?: string
  currency?: string
  timezone_name?: string
  account_status?: number
  disable_reason?: number
  error_code?: number
  error_subcode?: number
  error_type?: string
  message?: string
}

export type MetaDiagnostics = {
  configured: {
    accessToken: boolean
    adAccountId: boolean
    pageId: boolean
    instagramUserId: boolean
  }
  graphVersion: string
  adAccount: MetaAssetCheck
  page: MetaAssetCheck
  instagram: MetaAssetCheck
  billing: { accountStatus: number | null; disableReason: number | null; manualVerificationRequired: boolean; operatorVerified: boolean }
  checkedAt: string
}

function cleanId(value: string | undefined, prefix?: string) {
  const raw = value?.trim() || ''
  return prefix && raw.startsWith(prefix) ? raw.slice(prefix.length) : raw
}

function graphError(payload: any): MetaAssetCheck {
  const error = payload?.error || {}
  return {
    ok: false,
    ...(Number.isFinite(Number(error.code)) ? { error_code: Number(error.code) } : {}),
    ...(Number.isFinite(Number(error.error_subcode)) ? { error_subcode: Number(error.error_subcode) } : {}),
    ...(typeof error.type === 'string' ? { error_type: error.type } : {}),
    message: typeof error.message === 'string' ? error.message.slice(0, 500) : 'Meta Graph API request failed',
  }
}

async function getGraphObject(path: string, token: string, fields: string): Promise<Record<string, unknown> | MetaAssetCheck> {
  const url = new URL(`https://graph.facebook.com/${GRAPH_VERSION}/${path}`)
  url.searchParams.set('fields', fields)
  url.searchParams.set('access_token', token)

  let response: Response
  try {
    response = await fetch(url, {
      method: 'GET',
      cache: 'no-store',
      signal: AbortSignal.timeout(15_000),
    })
  } catch (error) {
    return { ok: false, error_type: 'NETWORK_ERROR', message: error instanceof Error ? error.message.slice(0, 300) : 'Meta API network error' }
  }

  const payload = await response.json().catch(() => ({}))
  if (!response.ok || payload?.error) return graphError(payload)
  return payload as Record<string, unknown>
}

function isError(value: Record<string, unknown> | MetaAssetCheck): value is MetaAssetCheck {
  return value.ok === false
}

/**
 * Read-only preflight. This function never creates or changes Meta objects.
 * Tokens and full request URLs are deliberately excluded from returned data.
 */
export async function diagnoseMetaAssets(): Promise<MetaDiagnostics> {
  const token = process.env.META_SYSTEM_USER_ACCESS_TOKEN?.trim() || ''
  const adAccountId = cleanId(process.env.META_AD_ACCOUNT_ID, 'act_')
  const pageId = cleanId(process.env.META_PAGE_ID)
  const instagramUserId = cleanId(process.env.META_INSTAGRAM_USER_ID)

  const operatorVerified = process.env.META_ADS_BILLING_VERIFIED?.trim() === 'true'

  const configured = {
    accessToken: Boolean(token),
    adAccountId: Boolean(adAccountId),
    pageId: Boolean(pageId),
    instagramUserId: Boolean(instagramUserId),
  }

  const missing = (label: string): MetaAssetCheck => ({
    ok: false,
    error_type: 'MISSING_CONFIGURATION',
    message: `Missing server configuration: ${label}`,
  })

  if (!token) {
    const failure = missing('META_SYSTEM_USER_ACCESS_TOKEN')
    return {
      configured,
      graphVersion: GRAPH_VERSION,
      adAccount: adAccountId ? failure : missing('META_AD_ACCOUNT_ID'),
      page: pageId ? failure : missing('META_PAGE_ID'),
      instagram: instagramUserId ? failure : missing('META_INSTAGRAM_USER_ID'),
      billing: { accountStatus: null, disableReason: null, manualVerificationRequired: !operatorVerified, operatorVerified },
      checkedAt: new Date().toISOString(),
    }
  }

  const [accountRaw, pageRaw, instagramRaw] = await Promise.all([
    adAccountId ? getGraphObject(`act_${adAccountId}`, token, 'id,name,account_status,disable_reason,currency,timezone_name') : Promise.resolve(missing('META_AD_ACCOUNT_ID')),
    pageId ? getGraphObject(pageId, token, 'id,name') : Promise.resolve(missing('META_PAGE_ID')),
    instagramUserId ? getGraphObject(instagramUserId, token, 'id,username') : Promise.resolve(missing('META_INSTAGRAM_USER_ID')),
  ])

  const adAccount: MetaAssetCheck = isError(accountRaw)
    ? accountRaw
    : {
        ok: Number(accountRaw.account_status) === 1 && Number(accountRaw.disable_reason || 0) === 0,
        id: String(accountRaw.id || ''),
        name: String(accountRaw.name || ''),
        currency: String(accountRaw.currency || ''),
        timezone_name: String(accountRaw.timezone_name || ''),
        account_status: Number(accountRaw.account_status),
        disable_reason: Number(accountRaw.disable_reason || 0),
      }

  const page: MetaAssetCheck = isError(pageRaw)
    ? pageRaw
    : { ok: true, id: String(pageRaw.id || ''), name: String(pageRaw.name || '') }

  const instagram: MetaAssetCheck = isError(instagramRaw)
    ? instagramRaw
    : { ok: true, id: String(instagramRaw.id || ''), username: String(instagramRaw.username || '') }

  return { configured, graphVersion: GRAPH_VERSION, adAccount, page, instagram, billing: { accountStatus: adAccount.account_status ?? null, disableReason: adAccount.disable_reason ?? null, manualVerificationRequired: !operatorVerified, operatorVerified }, checkedAt: new Date().toISOString() }
}

export type MetaPageCandidate = { id: string; name: string; instagramId?: string; instagramUsername?: string; source: 'me_accounts' | 'business_owned_pages' | 'business_client_pages' }

function mapPageCandidates(data: unknown, source: MetaPageCandidate['source']): MetaPageCandidate[] {
  const rows = Array.isArray(data) ? data as Array<Record<string, any>> : []
  return rows.filter(page => typeof page.id === 'string').map(page => ({
    id: String(page.id),
    name: String(page.name || ''),
    source,
    ...(page.instagram_business_account?.id ? { instagramId: String(page.instagram_business_account.id) } : {}),
    ...(page.instagram_business_account?.username ? { instagramUsername: String(page.instagram_business_account.username) } : {}),
  }))
}

export async function discoverMetaPages(): Promise<{ ok: boolean; pages: MetaPageCandidate[]; error?: string }> {
  const token = process.env.META_SYSTEM_USER_ACCESS_TOKEN?.trim() || ''
  if (!token) return { ok: false, pages: [], error: 'META_CONFIGURATION_INCOMPLETE' }

  const direct = await getGraphObject('me/accounts', token, 'id,name,instagram_business_account{id,username}')
  if (isError(direct)) return { ok: false, pages: [], error: direct.message || direct.error_type || 'META_PAGE_DISCOVERY_FAILED' }
  const directPages = mapPageCandidates(direct.data, 'me_accounts')
  if (directPages.length) return { ok: true, pages: directPages }

  const businessId = cleanId(process.env.META_BUSINESS_ID)
  if (!businessId) return { ok: true, pages: [], error: 'META_BUSINESS_ID_REQUIRED_FOR_ASSIGNED_PAGE_DISCOVERY' }

  const owned = await getGraphObject(`${businessId}/owned_pages`, token, 'id,name,instagram_business_account{id,username}')
  if (!isError(owned)) {
    const ownedPages = mapPageCandidates(owned.data, 'business_owned_pages')
    if (ownedPages.length) return { ok: true, pages: ownedPages }
  }

  const client = await getGraphObject(`${businessId}/client_pages`, token, 'id,name,instagram_business_account{id,username}')
  if (!isError(client)) {
    const clientPages = mapPageCandidates(client.data, 'business_client_pages')
    if (clientPages.length) return { ok: true, pages: clientPages }
  }

  const errors = [isError(owned) ? owned.message : '', isError(client) ? client.message : ''].filter(Boolean)
  return { ok: true, pages: [], ...(errors.length ? { error: errors.join(' | ').slice(0, 500) } : { error: 'META_BUSINESS_PAGE_EDGES_RETURNED_EMPTY' }) }
}

export async function discoverMetaPermissions(): Promise<{ ok: boolean; permissions: Array<{ permission: string; status: string }>; error?: string }> {
  const token = process.env.META_SYSTEM_USER_ACCESS_TOKEN?.trim() || ''
  if (!token) return { ok: false, permissions: [], error: 'META_CONFIGURATION_INCOMPLETE' }
  const result = await getGraphObject('me/permissions', token, 'permission,status')
  if (isError(result)) return { ok: false, permissions: [], error: result.message || result.error_type || 'META_PERMISSION_DISCOVERY_FAILED' }
  const data = Array.isArray(result.data) ? result.data as Array<Record<string, unknown>> : []
  return {
    ok: true,
    permissions: data.filter(row => typeof row.permission === 'string').map(row => ({
      permission: String(row.permission),
      status: String(row.status || 'unknown'),
    })),
  }
}
