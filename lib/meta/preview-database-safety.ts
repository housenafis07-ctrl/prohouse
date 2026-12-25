/**
 * Prevent Vercel Preview from reading or writing the live RoyalHouse database.
 * Preview must use a separate Supabase project before Instagram Studio or
 * PAUSED campaign preparation can touch persistent data.
 */
const PRODUCTION_SUPABASE_PROJECT_REF = 'xuguacjgfvpufeqjxcyb'

export function getPreviewDatabaseSafetyError(): string | null {
  if (process.env.VERCEL_ENV !== 'preview') return null

  const configuredUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim()
  if (!configuredUrl) return 'PREVIEW_SUPABASE_URL_MISSING'

  try {
    const hostname = new URL(configuredUrl).hostname.toLowerCase()
    const projectRef = hostname.split('.')[0]
    if (projectRef === PRODUCTION_SUPABASE_PROJECT_REF) {
      return 'PREVIEW_DATABASE_IS_PRODUCTION'
    }
    return null
  } catch {
    return 'PREVIEW_SUPABASE_URL_INVALID'
  }
}

export function previewDatabaseSafetyResponse(error: string) {
  return {
    error,
    message: error === 'PREVIEW_DATABASE_IS_PRODUCTION'
      ? 'Preview Production Supabase bazasiga ulangan. Xavfsizlik sababli Instagram amallari bloklandi. Alohida test bazasini ulang.'
      : 'Preview Supabase konfiguratsiyasini tekshiring. Instagram amallari xavfsizlik sababli bloklandi.',
  }
}
