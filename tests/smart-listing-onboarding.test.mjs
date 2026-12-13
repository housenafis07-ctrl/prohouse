import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const wizard = await readFile(new URL('../app/listings/new/smart-wizard.tsx', import.meta.url), 'utf8')
const metadata = await readFile(new URL('../app/api/listings/meta/route.ts', import.meta.url), 'utf8')
const profile = await readFile(new URL('../app/api/account/profile/route.ts', import.meta.url), 'utf8')
const draft = await readFile(new URL('../app/api/listings/draft/route.ts', import.meta.url), 'utf8')

test('region and district are controlled by matching location catalog values', () => {
  assert.match(wizard, /UZBEKISTAN_LOCATIONS\.find\(x=>x\.name===answers\.city\)/)
  assert.match(wizard, /UZBEKISTAN_LOCATIONS\.map\(x=>/)
  assert.match(wizard, /districts\.map\(x=>/)
  assert.match(wizard, /setAnswer\('district',''\)/)
})

test('mahalla remains available as an optional field', () => {
  assert.match(wizard, /current==='neighborhood'/)
  assert.match(wizard, /Mahalla yoki massiv nomi/)
  assert.match(wizard, /Mahalla yoki massiv nomi[\s\S]*ixtiyoriy savol/i)
})

test('ownership and boolean attributes use explicit choices', () => {
  assert.match(wizard, /value:'owner'/)
  assert.match(wizard, /value:'power_of_attorney'/)
  assert.match(wizard, /value:'representative'/)
  assert.match(wizard, /label:'Ha'/)
  assert.match(wizard, /label:'Yo‘q'/)
})

test('database attributes with predefined options render as selections', () => {
  assert.match(wizard, /optionList\.length>0/)
  assert.match(wizard, /attributeChoiceOptions/)
  assert.match(wizard, /currentAttribute\.code==='utilities'/)
})

test('existing verified profiles bypass repeated name and SMS questions', () => {
  assert.match(metadata, /accountProfile/)
  assert.match(metadata, /readAccountSession/)
  assert.match(wizard, /if\(!accountProfile\)\{q\.push\('phone'\);if\(phoneOtpVerified\)q\.push\('name'\)\}/)
  assert.match(wizard, /const saveNewProfileAndDraft=async\(\)=>/)
  assert.match(wizard, /Telefon raqamingiz tasdiqlandi\. Endi ism va familiyangizni kiriting\./)
  assert.match(wizard, /current==='name'&&phoneOtpVerified/)
  assert.match(wizard, /disabled=\{question===0\|\|busy\|\|verified\|\|phoneOtpVerified\}/)
  assert.match(wizard, /saveExistingAccountDraft/)
})

test('existing profile phone cannot be changed without verifying the new number', () => {
  assert.match(profile, /currentPhoneDigits && requestedPhone && currentPhoneDigits !== requestedPhone/)
  assert.match(profile, /yangi raqamni SMS orqali tasdiqlang/)
})

test('signed phone session takes priority over stale Supabase browser identity', () => {
  assert.match(metadata, /const phoneSessionUserId = readAccountSession/)
  assert.match(metadata, /let userId = phoneSessionUserId[\s\S]*if \(!userId\)/)
  assert.match(draft, /const phoneSessionUserId = readAccountSession/)
  assert.match(draft, /let userId = phoneSessionUserId[\s\S]*if \(!userId\)/)
})

test('profile initialization preserves existing account and partner data', () => {
  assert.match(profile, /currentProfile\?\.company_name/)
  assert.match(profile, /currentProfile\?\.account_type/)
  assert.match(profile, /upsert\(profilePatch/)
})


test('SMS API responses handle empty and non-JSON bodies without JSON parse crashes', () => {
  assert.match(wizard, /const readApiResponse=async\(response:Response\)=>/)
  assert.match(wizard, /Server bo‘sh javob qaytardi/)
  assert.match(wizard, /Server JSON formatida bo‘lmagan javob qaytardi/)
  assert.doesNotMatch(wizard, /const data=await response\.json\(\);if\(!response\.ok\)throw new Error\(data\.error\|\|'SMS yuborilmadi\.'\)/)
})

test('SMS verification restores an existing phone profile without replacing its saved name', () => {
  assert.match(wizard, /const existingProfileResponse=await fetch\('\/api\/account\/profile'/)
  assert.match(wizard, /existingProfile\.full_name\|\|current\.fullName/)
  assert.match(wizard, /if\(existingProfileResponse\.status===401\)/)
  assert.match(wizard, /full_name:answers\.fullName\.trim\(\),account_type:'individual'/)
})

test('draft API accepts only the authenticated Supabase or signed account session identity', () => {
  assert.match(draft, /authSupabase\.auth\.getUser\(\)/)
  assert.match(draft, /readAccountSession\(cookieStore\.get\(ACCOUNT_SESSION_COOKIE\)\?\.value\)/)
  assert.match(draft, /if \(!userId\)[\s\S]*AUTH_REQUIRED/)
})


const telegramMiniApp = await readFile(new URL('../app/telegram/page.tsx', import.meta.url), 'utf8')

test('individual listing permissions remain available when a partner is signed in', () => {
  assert.match(metadata, /partner_type', 'owner'/)
  assert.match(metadata, /allowedCodes\.add\(permission\.category_code\)/)
  assert.match(metadata, /partnerType !== 'owner'/)
})

test('Telegram starts the Smart Listing Wizard before requesting SMS verification', () => {
  assert.match(telegramMiniApp, /const handlePlaceAd = \(\) =>/)
  assert.match(telegramMiniApp, /openInMiniApp\('\/listings\/new'\)/)
  assert.doesNotMatch(telegramMiniApp, /const handlePlaceAd = async \(\)[\s\S]*fetch\('\/api\/account\/profile'/)
})


const sendCodeRoute = await readFile(new URL('../app/api/auth/send-code/route.ts', import.meta.url), 'utf8')

test('SMS OTP endpoint explicitly uses Node runtime and always returns structured failures', () => {
  assert.match(sendCodeRoute, /export const runtime = 'nodejs'/)
  assert.match(sendCodeRoute, /export const dynamic = 'force-dynamic'/)
  assert.match(sendCodeRoute, /request\.json\(\)\.catch\(\(\) => null\)/)
  assert.match(sendCodeRoute, /console\.error\('\[auth\/send-code\] SMS request failed:'/)
  assert.match(sendCodeRoute, /status: 502, headers: \{ 'Cache-Control': 'no-store' \}/)
})


test('listing quota exhaustion offers one-time listing purchase or realtor verification', () => {
  assert.match(wizard, /LISTING_LIMIT_REACHED/i)
  assert.match(wizard, /Jismoniy shaxs uchun bepul belgilangan limitingiz tugadi/)
  assert.match(wizard, /product=extra_listing/)
  assert.match(wizard, /realtors\/cabinet\?mode=register/)
  assert.match(wizard, /Bitta qo‘shimcha e’lonni xarid qilish/)
  assert.match(wizard, /Hamkor tariflarini ko‘rish/)
})


const telegramWebhook = await readFile(new URL('../app/api/telegram/webhook/route.ts', import.meta.url), 'utf8')
const telegramWebhookPost = telegramWebhook.slice(telegramWebhook.indexOf('export async function POST'))

test('Telegram webhook keeps /start responsive when optional bot-user registration fails', () => {
  assert.match(telegramWebhookPost, /Best-effort registration must never prevent \/start from replying/)
  assert.match(telegramWebhookPost, /catch \(registrationError\)/)
  assert.match(telegramWebhookPost, /if \(text\.startsWith\('\/start'\)\)/)
})

test('Telegram cannot authenticate or verify a phone number; account access remains SMS OTP only', () => {
  assert.match(telegramWebhookPost, /Telegram orqali kirish va ro‘yxatdan o‘tish o‘chirilgan/)
  assert.match(telegramWebhookPost, /Telegram kontaktini yuborish orqali kirish yoki ro‘yxatdan o‘tish mumkin emas/)
  assert.doesNotMatch(telegramWebhookPost, /verification_method: 'telegram_contact'/)
  assert.doesNotMatch(telegramWebhookPost, /requestTelegramPhone\(chatId\)/)
})


const mobileNavigation = await readFile(new URL('../app/components/MobileMainNavigation.tsx', import.meta.url), 'utf8')

test('mobile create-listing navigation opens the Smart Listing Wizard without an upfront login redirect', () => {
  assert.match(mobileNavigation, /key: 'create',[\s\S]*href: '\/listings\/new'/)
  assert.doesNotMatch(mobileNavigation, /createClient\(\)\.auth\.getUser\(\)/)
  assert.doesNotMatch(mobileNavigation, /register\?redirect=.*listings\/new/)
})


const smartWizard = await readFile(new URL('../app/listings/new/smart-wizard.tsx', import.meta.url), 'utf8')

test('SMS OTP step exposes a cooldown-aware resend action', () => {
  assert.match(smartWizard, /resendCountdown/)
  assert.match(smartWizard, /SMS kodni qayta yuborish/)
  assert.match(smartWizard, /setResendCountdown\(60\)/)
  assert.match(smartWizard, /disabled=\{busy\|\|resendCountdown>0\}/)
})

test('listing image selection reads and validates previews before adding them', () => {
  assert.match(smartWizard, /new FileReader\(\)/)
  assert.match(smartWizard, /reader\.readAsDataURL\(file\)/)
  assert.match(smartWizard, /image\.onerror/)
  assert.match(smartWizard, /mimeByExtension/)
  assert.match(smartWizard, /10 MB/)
})


const listingDetailRoute = await readFile(new URL('../app/listings/[id]/page.tsx', import.meta.url), 'utf8')

test('listing detail route rejects non-UUID slugs before querying UUID columns', () => {
  const guard = listingDetailRoute.indexOf('if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return null')
  const client = listingDetailRoute.indexOf('const supabase = await createClient()', listingDetailRoute.indexOf('async function getListing'))
  assert.notEqual(guard, -1)
  assert.ok(client > guard, 'UUID guard must run before creating a Supabase client or issuing a query')
})


const listingDetailLayout = await readFile(new URL('../app/listings/[id]/layout.tsx', import.meta.url), 'utf8')

test('listing detail layout metadata rejects non-UUID slugs before querying listings', () => {
  const guard = listingDetailLayout.indexOf('if (!UUID_PATTERN.test(id))')
  const client = listingDetailLayout.indexOf('const supabase = await createClient()')
  assert.notEqual(guard, -1)
  assert.ok(client > guard, 'layout metadata must validate the route ID before querying Supabase')
  assert.match(listingDetailLayout, /UUID_PATTERN\.test\(id\) && <ListingVideoPreview/)
})


const authSendRoute = await readFile(new URL('../app/api/auth/send-code/route.ts', import.meta.url), 'utf8')
const authVerifyRoute = await readFile(new URL('../app/api/auth/verify-code/route.ts', import.meta.url), 'utf8')
const registrationPage = await readFile(new URL('../app/register/page.tsx', import.meta.url), 'utf8')
const realtorCabinet = await readFile(new URL('../app/realtors/cabinet/page.tsx', import.meta.url), 'utf8')
const authEnvExample = await readFile(new URL('../.env.example', import.meta.url), 'utf8')

test('Google Play fixed OTP is restricted to an explicit Vercel allowlist and requires a pre-provisioned account', () => {
  for (const source of [authSendRoute, authVerifyRoute]) {
    assert.match(source, /\['preview', 'production'\]\.includes\(String\(process\.env\.VERCEL_ENV\)\)/)
    assert.match(source, /process\.env\.GOOGLE_PLAY_TEST_MODE !== 'true'/)
    assert.match(source, /GOOGLE_PLAY_TEST_PHONE/)
    assert.match(source, /GOOGLE_PLAY_TEST_OTP/)
  }
  assert.match(authSendRoute, /testMode: true/)
  assert.match(authSendRoute, /p_code_hash: hashOtp\(googlePlayTestOtp\.code\)/)
  assert.match(authSendRoute, /reserve_sms_otp/)
  assert.match(authVerifyRoute, /consume_sms_otp/)
  assert.match(authVerifyRoute, /p_max_attempts: MAX_ATTEMPTS/)
  assert.match(authVerifyRoute, /normalizedCode !== googlePlayTestOtp\?\.code/)
  assert.match(authVerifyRoute, /Google Play test akkaunti oldindan yaratilmagan/)
  assert.ok(authVerifyRoute.indexOf('if (isGooglePlayTestAccount)') < authVerifyRoute.indexOf("admin.rpc('consume_sms_otp'"), 'review account and fixed code must be checked before consuming OTP')
  assert.match(authVerifyRoute, /randomBytes\(32\)/, 'Auth session password must be cryptographically random')
  assert.match(authVerifyRoute, /password: sessionPassword/)
  assert.doesNotMatch(authVerifyRoute, /password: normalizedCode|password: code/)
})

test('Google Play test OTP is not exposed in browser messages or environment examples', () => {
  for (const source of [registrationPage, realtorCabinet]) {
    assert.doesNotMatch(source, /321321/)
    assert.match(source, /Play Console/)
  }
  assert.match(authEnvExample, /GOOGLE_PLAY_TEST_MODE=false/)
  assert.match(authEnvExample, /GOOGLE_PLAY_TEST_PHONE=/)
  assert.match(authEnvExample, /GOOGLE_PLAY_TEST_OTP=/)
})


const serviceWizard = await readFile(new URL('../app/listings/new/service/wizard-v2.tsx', import.meta.url), 'utf8')
const serviceNavigation = await readFile(new URL('../app/components/GlobalNavigationFix.tsx', import.meta.url), 'utf8')
const buildHome = await readFile(new URL('../app/uy-qurish/page.tsx', import.meta.url), 'utf8')

test('listing wizard exposes services and construction service routes without mixing property categories', () => {
  assert.match(smartWizard, /services:'Xizmatlar'/)
  assert.match(smartWizard, /build_house:'Uy qurish xizmatlari'/)
  assert.match(smartWizard, /router\.push\('\/listings\/new\/service'\)/)
  assert.match(smartWizard, /taxonomy=services_construction&source=build_house/)
})

test('service wizard preselects a requested service category from its URL', () => {
  assert.doesNotMatch(serviceWizard, /useSearchParams/)
  assert.match(serviceWizard, /new URLSearchParams\(window\.location\.search\)\.get\('taxonomy'\)/)
  assert.match(serviceWizard, /setSelectedCode\(requestedCategory\.code\)/)
  assert.match(serviceWizard, /setForm\(current => \(\{ \.\.\.current, taxonomy_code: requestedCategory\.code \}\)\)/)
})

test('services modal provides a direct service-ad publishing action while preserving browse links', () => {
  assert.match(serviceNavigation, /publishServiceLink\.href = '\/listings\/new\/service'/)
  assert.match(serviceNavigation, /Xizmat e’lonini joylashtirish/)
  assert.match(serviceNavigation, /\/listings\?tab=all&taxonomy=/)
})

test('home construction page links contractors to the construction service listing wizard', () => {
  assert.match(buildHome, /publishService: 'Qurilish xizmatini e’lon qilish'/)
  assert.match(buildHome, /href="\/listings\/new\/service\?taxonomy=services_construction&source=build_house"/)
  assert.match(buildHome, /href="#projects"/)
})
