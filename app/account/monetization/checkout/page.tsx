'use client'

import Link from 'next/link'
import Script from 'next/script'
import { useEffect, useMemo, useState } from 'react'
import { createClient } from '@/utils/supabase/client'
import { pickLocalized } from '@/lib/i18n'
import { useI18n } from '@/app/components/I18nProvider'

type Product = {
  code: string
  name: string
  name_ru: string | null
  description: string | null
  description_ru: string | null
  price_uzs: number
  duration_days: number
  product_type: string | null
  unit: string
  quantity: number
  badge: string | null
  badge_ru: string | null
}

type Listing = {
  id: string
  title: string | null
  title_ru?: string | null
  price: number | null
  city: string | null
  district: string | null
  status: string
  image_url?: string | null
  is_promotable: boolean
}

type Order = {
  id: string
  status: string
  subtotal_uzs: number
  currency: string
  provider: string | null
  created_at: string
}

type Publication = {
  listingTitle: string | null
  scheduledAt: string | null
  timezone: string
  campaignStatus: string | null
  publishedAt: string | null
  channelUrl: string
}

function ClickLogo() {
  return <img src="/payments/click.svg" alt="Click" className="h-12 w-24 object-contain" />
}

function PaymeLogo() {
  return <img src="/payments/payme.svg" alt="Payme" className="h-14 w-24 object-contain" />
}

function tashkentDateTimeLocal(offsetMs = 0) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Tashkent',
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date(Date.now() + offsetMs))
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]))
  return `${values.year}-${values.month}-${values.day}T${values.hour}:${values.minute}`
}

export default function MonetizationCheckoutPage() {
  const { lang, t } = useI18n()
  const clickEnabled = process.env.NEXT_PUBLIC_CLICK_ENABLED === 'true'
  const [products, setProducts] = useState<Product[]>([])
  const [listings, setListings] = useState<Listing[]>([])
  const [productCode, setProductCode] = useState('')
  const [listingId, setListingId] = useState('')
  const [instagramMediaId, setInstagramMediaId] = useState('')
  const [targetScope, setTargetScope] = useState<'country'|'region'|'city'|'district'>('country')
  const [targetLocation, setTargetLocation] = useState('Uzbekistan')
  const [scheduledAt, setScheduledAt] = useState('')
  const [search, setSearch] = useState('')
  const [loading, setLoading] = useState(true)
  const [submitting, setSubmitting] = useState(false)
  const [paying, setPaying] = useState<'click' | 'payme' | null>(null)
  const [order, setOrder] = useState<Order | null>(null)
  const [publication, setPublication] = useState<Publication | null>(null)
  const [error, setError] = useState('')
  const [listingLoadError, setListingLoadError] = useState('')
  const [success, setSuccess] = useState('')
  const [walletBalances, setWalletBalances] = useState({ balance: 0, bonus_balance: 0 })
  const [usingBonus, setUsingBonus] = useState(false)
  const [walletPaying, setWalletPaying] = useState(false)

  const money = (value: number | null | undefined) => `${new Intl.NumberFormat(lang === 'ru' ? 'ru-RU' : 'uz-UZ').format(Number(value || 0))} ${t('sum')}`

  const localizeLocation = (value: string | null | undefined) => {
    if (!value || lang !== 'ru') return value || ''
    const map: Record<string, string> = {
      Toshkent: 'Ташкент',
      'Toshkent viloyati': 'Ташкентская область',
      'Toshkent shahri': 'г. Ташкент',
      Yunusobod: 'Юнусабад',
      Chilonzor: 'Чиланзар',
      'Mirzo Ulug‘bek': 'Мирзо-Улугбекский район',
      "Mirzo Ulug'bek": 'Мирзо-Улугбекский район',
      Shayxontahur: 'Шайхантахурский район',
      Olmazor: 'Алмазарский район',
      Yakkasaroy: 'Яккасарайский район',
      Sergeli: 'Сергелийский район',
      Bektemir: 'Бектемирский район',
      Uchtepa: 'Учтепинский район',
      Mirobod: 'Мирабадский район',
      Yangihayot: 'Янгиҳаётский район',
      'Yangiyo‘l': 'Янгиюльский район',
      "Yangiyo'l": 'Янгиюльский район',
      Chirchiq: 'Чирчик',
      Olmaliq: 'Алмалык',
      Angren: 'Ангрен',
      Bekobod: 'Бекабад',
      Zangiota: 'Зангиатинский район',
      Qibray: 'Кибрайский район',
    }
    return map[value] || value
  }

  useEffect(() => {
    ;(async () => {
      const params = new URLSearchParams(window.location.search)
      const requestedOrderId = params.get('orderId') || ''
      const requestedProduct = params.get('product') || ''
      const requestedListing = params.get('listingId') || ''
      const requestedInstagramMediaId = params.get('instagramMediaId') || ''
      setInstagramMediaId(requestedInstagramMediaId)
      const requestedTargetScope = params.get('targetScope') || 'country'
      const requestedTargetLocation = params.get('targetLocation') || 'Uzbekistan'
      setTargetScope(['country','region','city','district'].includes(requestedTargetScope) ? requestedTargetScope as 'country'|'region'|'city'|'district' : 'country')
      setTargetLocation(requestedTargetLocation)
      if (!requestedProduct && requestedListing && !requestedOrderId) {
        window.location.replace(`/account/monetization?listingId=${encodeURIComponent(requestedListing)}`)
        return
      }
      setProductCode(requestedProduct)
      setListingId(requestedListing)

      const db = createClient()
      const { data: { user } } = await db.auth.getUser()
      if (!user) {
        window.location.href = `/register?redirect=${encodeURIComponent('/account/monetization/checkout')}`
        return
      }

      const [{ data: productRows }, listingsResponse, orderResponse] = await Promise.all([
        db.from('monetization_products').select('code,name,name_ru,description,description_ru,price_uzs,duration_days,product_type,unit,quantity,badge,badge_ru').eq('active', true).order('product_type').order('duration_days'),
        fetch('/api/monetization/listings', { cache: 'no-store' }),
        requestedOrderId ? fetch(`/api/monetization/orders/${encodeURIComponent(requestedOrderId)}`, { cache: 'no-store' }) : Promise.resolve(null),
      ])

      const { data: walletData } = await db.from('wallet_accounts').select('balance,bonus_balance').eq('user_id', user.id).maybeSingle()
      setWalletBalances({ balance: Number(walletData?.balance || 0), bonus_balance: Number(walletData?.bonus_balance || 0) })

      const listingsPayload = await listingsResponse.json().catch(() => ({}))
      if (!listingsResponse.ok) {
        setListingLoadError(lang === 'ru' ? 'Не удалось загрузить ваши объявления. Обновите страницу или попробуйте позже.' : 'E’lonlaringizni yuklab bo‘lmadi. Sahifani yangilang yoki keyinroq urinib ko‘ring.')
      }
      const ownListings = listingsResponse.ok && Array.isArray(listingsPayload.listings) ? listingsPayload.listings as Listing[] : []
      setProducts((productRows || []) as Product[])
      setListings(ownListings)

      if (requestedListing) {
        const requested = ownListings.find((item) => item.id === requestedListing)
        if (!requested) {
          setListingId('')
          setError(lang === 'ru' ? 'Это объявление не найдено в вашем кабинете.' : 'Bu e’lon shaxsiy kabinetingizdan topilmadi.')
        } else if (!requested.is_promotable || (productRows?.some((product: any) => product.code === requestedProduct && product.product_type === 'advertising') && requested.status !== 'active')) {
          setListingId('')
          setError(lang === 'ru' ? 'Объявление пока нельзя продвигать: сначала опубликуйте его и дождитесь модерации.' : 'Bu e’lonni hozircha ilgari surib bo‘lmaydi. Avval e’lonni faollashtiring yoki moderatsiya yakunlanishini kuting.')
        }
      }

      if (requestedOrderId && orderResponse) {
        const payload = orderResponse.ok ? await orderResponse.json() : null
        if (payload?.order) setOrder(payload.order as Order)
        if (payload?.publication) setPublication(payload.publication as Publication)
        // Payment-provider returns may redirect back with only orderId. Restore
        // the purchased product and its listing from the owner-scoped order API
        // so an Instagram Target payment is never rendered as a Telegram order.
        const purchasedItem = Array.isArray(payload?.items) ? payload.items[0] : null
        if (purchasedItem?.product_code) setProductCode(String(purchasedItem.product_code))
        if (purchasedItem?.listing_id) setListingId(String(purchasedItem.listing_id))
        const purchasedMediaId = purchasedItem?.metadata?.instagram_media_id
        if (typeof purchasedMediaId === 'string' && /^\\d{5,}$/.test(purchasedMediaId)) {
          setInstagramMediaId(purchasedMediaId)
        }
      }

      setLoading(false)
    })()
  }, [lang])

  useEffect(() => {
    if (!order?.id || (order.status === 'paid' && publication?.campaignStatus !== 'queued' && publication?.campaignStatus !== 'sending')) return
    let stopped = false
    const refreshOrder = async () => {
      try {
        const response = await fetch('/api/monetization/orders/' + encodeURIComponent(order.id), { cache: 'no-store' })
        if (!response.ok) return
        const payload = await response.json()
        if (stopped) return
        if (payload?.order) setOrder(payload.order as Order)
        if (payload?.publication) setPublication(payload.publication as Publication)
      } catch { /* Keep checkout usable after a transient status error. */ }
    }
    const timer = window.setInterval(() => void refreshOrder(), 4000)
    return () => { stopped = true; window.clearInterval(timer) }
  }, [order?.id, order?.status, publication?.campaignStatus])
  const product = useMemo(() => products.find((item) => item.code === productCode) || null, [products, productCode])
  const needsListing = !!product && (['top', 'up', 'bump', 'highlight', 'premium', 'advertising'].includes(product.product_type || '') || product.code === 'instagram_reels_single' || Boolean(instagramMediaId))

  const filteredListings = useMemo(() => {
    const query = search.trim().toLocaleLowerCase()
    const eligibleListings = instagramMediaId
      ? listings.filter((listing) => listing.id === listingId && listing.status === 'active')
      : product?.product_type === 'advertising' ? listings.filter((listing) => listing.status === 'active') : listings
    if (!query) return eligibleListings
    return eligibleListings.filter((listing) => {
      const haystack = [listing.title, listing.title_ru, listing.city, listing.district, listing.price].filter(Boolean).join(' ').toLocaleLowerCase()
      return haystack.includes(query)
    })
  }, [listings, search, product])

  const selectedListing = useMemo(() => listings.find((item) => item.id === listingId) || null, [listings, listingId])

  const createOrder = async () => {
    if (!product) return
    if (needsListing && !listingId) {
      setError(t('chooseListingFirst'))
      return
    }
    setError('')
    let scheduledAtIso: string | null = null
    if (product.code === 'telegram_channel_post' && scheduledAt) {
      const selectedTime = new Date(`${scheduledAt}:00+05:00`).getTime()
      const now = Date.now()
      if (!Number.isFinite(selectedTime) || selectedTime < now + 5 * 60 * 1000 || selectedTime > now + 30 * 24 * 60 * 60 * 1000) {
        setError(lang === 'ru'
          ? 'Выберите время публикации минимум через 5 минут и не позднее 30 дней.'
          : 'E’lon vaqtini hozirdan kamida 5 daqiqa keyinga, ko‘pi bilan 30 kun ichiga belgilang.')
        return
      }
      scheduledAtIso = new Date(selectedTime).toISOString()
    }
    setSubmitting(true)
    try {
      const response = await fetch('/api/monetization/orders', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ productCode: product.code, listingId: listingId || null, instagramMediaId: instagramMediaId || null, scheduledAt: scheduledAtIso, quantity: 1, idempotencyKey: crypto.randomUUID(), targeting: product.code.startsWith('instagram_listing_') ? { locationScope: targetScope, locationName: targetScope === 'country' ? 'Uzbekistan' : targetLocation, minAge: 18, gender: 'all', publisherPlatform: 'instagram', placements: ['stream','story','reels'], specialAdCategory: 'HOUSING' } : null }) })
      const data = await response.json()
      if (!response.ok) throw new Error(data?.error || t('orderCreateFailed'))
      setOrder(data.order as Order)
    } catch (err) {
      setError(err instanceof Error ? err.message : t('orderCreateFailed'))
    } finally {
      setSubmitting(false)
    }
  }

  const buyWithWalletBalance = async () => {
    if (!product || !listingId || !selectedListing?.is_promotable || !['top', 'up', 'bump', 'highlight', 'premium'].includes(product.product_type || '')) return
    setError('')
    setSuccess('')
    setUsingBonus(true)
    try {
      const db = createClient()
      const { data, error: purchaseError } = await db.rpc('purchase_listing_promotion', { p_listing_id: listingId, p_product_code: product.code })
      if (purchaseError) throw purchaseError
      setWalletBalances({ balance: Number(data?.balance || 0), bonus_balance: Number(data?.bonus_balance || 0) })
      setSuccess(lang === 'ru' ? 'Продвижение успешно оплачено с баланса RoyalHouse.' : 'E’lon RoyalHouse hisobidagi mablag‘dan muvaffaqiyatli to‘landi.')
      setOrder(null)
    } catch (err) {
      const message = err instanceof Error ? err.message : ''
      setError(message.includes('INSUFFICIENT_BALANCE')
        ? (lang === 'ru' ? 'Недостаточно средств на счёте RoyalHouse. Пополните баланс и повторите попытку.' : 'RoyalHouse hisobida mablag‘ yetarli emas. Hisobni to‘ldirib, qayta urinib ko‘ring.')
        : message || (lang === 'ru' ? 'Не удалось оплатить продвижение бонусом.' : 'Bonus orqali to‘lov amalga oshmadi.'))
    } finally {
      setUsingBonus(false)
    }
  }

  const payOrderWithWallet = async () => {
    if (!order) return
    if (walletBalances.balance < Number(order.subtotal_uzs)) {
      setError(lang === 'ru' ? 'Недостаточно средств на балансе RoyalHouse. Пополните счёт или выберите Click/Payme.' : 'RoyalHouse balansida mablag‘ yetarli emas. Hisobni to‘ldiring yoki Click/Payme orqali to‘lang.')
      return
    }
    setError('')
    setSuccess('')
    setWalletPaying(true)
    try {
      const response = await fetch('/api/monetization/orders/wallet-pay', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ orderId: order.id }),
      })
      const data = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(data?.error || (lang === 'ru' ? 'Не удалось оплатить с баланса.' : 'Balansdan to‘lov amalga oshmadi.'))
      setWalletBalances((current) => ({ ...current, balance: Number(data.balance ?? current.balance) }))
      setOrder((current) => current ? { ...current, status: 'paid', provider: 'wallet' } : current)
      setSuccess(lang === 'ru' ? 'Заказ оплачен с баланса RoyalHouse.' : 'Buyurtma RoyalHouse balansidan muvaffaqiyatli to‘landi.')
      const refresh = await fetch('/api/monetization/orders/' + encodeURIComponent(order.id), { cache: 'no-store' })
      if (refresh.ok) {
        const payload = await refresh.json()
        if (payload?.order) setOrder(payload.order as Order)
        if (payload?.publication) setPublication(payload.publication as Publication)
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : (lang === 'ru' ? 'Ошибка оплаты с баланса.' : 'Balans orqali to‘lovda xatolik.'))
    } finally {
      setWalletPaying(false)
    }
  }

  const startPayment = async (provider: 'click' | 'payme') => {
    if (!order) return
    setError('')
    setPaying(provider)
    try {
      const response = await fetch(`/api/monetization/payments/${provider}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ orderId: order.id, idempotencyKey: crypto.randomUUID() }) })
      const data = await response.json()
      if (!response.ok || !data.checkoutUrl) throw new Error(data?.error || t('paymentNotReady'))
      if (provider === 'payme') {
        const telegramWebApp = (window as Window & { Telegram?: { WebApp?: { openLink?: (url: string) => void } } }).Telegram?.WebApp
        if (typeof telegramWebApp?.openLink === 'function') {
          telegramWebApp.openLink(data.checkoutUrl)
          return
        }
      }
      // Open hosted checkout immediately after provider selection; no second click.
      window.location.assign(data.checkoutUrl)
    } catch (err) {
      setError(err instanceof Error ? err.message : t('paymentNotReady'))
      setPaying(null)
    }
  }

  if (loading) return <main className="min-h-screen bg-slate-50 p-8 text-center">{t('loading')}</main>

  if (!product && productCode) return <main className="min-h-screen bg-slate-50 px-4 py-10"><div className="mx-auto max-w-xl rounded-3xl bg-white p-8 text-center shadow-sm"><h1 className="text-2xl font-black">{lang === 'ru' ? 'Товар не найден' : 'Tarif topilmadi'}</h1><p className="mt-2 text-sm text-slate-500">{lang === 'ru' ? 'Вернитесь к монетизации и выберите тариф ещё раз.' : 'Monetizatsiyaga qaytib, tarifni qayta tanlang.'}</p><Link href="/account/monetization" className="mt-6 inline-flex rounded-2xl bg-emerald-600 px-5 py-3 text-sm font-black text-white">{lang === 'ru' ? 'К тарифам' : 'Tariflarga qaytish'}</Link></div></main>

  return (
    <main className="min-h-screen bg-slate-50 px-4 py-6 sm:py-8">
      <Script src="https://telegram.org/js/telegram-web-app.js" strategy="afterInteractive" />
      <div className="mx-auto max-w-6xl">
        <Link href="/account/monetization" className="inline-flex items-center gap-2 text-sm font-black text-emerald-700">← {t('backToMonetization')}</Link>

        <header className="mt-4 overflow-hidden rounded-[2rem] bg-white shadow-sm ring-1 ring-slate-200">
          <div className="bg-gradient-to-r from-emerald-50 via-white to-slate-50 p-6 sm:p-8">
            <span className="text-xs font-black uppercase tracking-[0.18em] text-emerald-600">{t('checkout')}</span>
            <div className="mt-2 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
              <div><h1 className="text-3xl font-black tracking-tight text-slate-950 sm:text-4xl">{lang === 'ru' ? 'Выберите объявление для продвижения' : 'Qaysi e’lonni ilgari suramiz?'}</h1><p className="mt-2 max-w-3xl text-sm leading-6 text-slate-500">{lang === 'ru' ? 'Сначала выбран тариф. Теперь выберите конкретное объявление — без повторного списка тарифов.' : 'Tarif allaqachon tanlangan. Endi qaysi e’lonni ilgari surishni tanlang — tariflar qayta ko‘rsatilmaydi.'}</p></div>
              {product && <div className="shrink-0 rounded-2xl bg-slate-950 px-5 py-4 text-white shadow-lg"><div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">{lang === 'ru' ? 'Выбранная услуга' : 'Tanlangan xizmat'}</div><div className="mt-1 font-black">{pickLocalized(lang, product.name, product.name_ru)}</div><div className="mt-1 text-lg font-black text-emerald-300">{money(product.price_uzs)}</div></div>}
            </div>
          </div>
        </header>

        {order?.status === 'paid' && <section className="mt-5 rounded-[2rem] border border-emerald-200 bg-emerald-50 p-5 shadow-sm sm:p-7">
          <div className="flex items-start gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-2xl text-white">✓</div>
            <div className="min-w-0">
              <h2 className="text-xl font-black text-emerald-950">{lang === 'ru' ? 'Оплата успешно завершена' : 'To‘lov muvaffaqiyatli amalga oshirildi!'}</h2>
              {productCode === 'instagram_reels_single' ? <p className="mt-2 text-sm leading-6 text-emerald-900">Organik Reels xizmati to‘lovi tasdiqlandi. Endi Reels materiallarini tayyorlab, admin moderatsiyasiga yuboring. Pullik target reklama yoqilmaydi.</p> : /^instagram_listing_(1|3|7)d$/.test(productCode) ? <p className="mt-2 text-sm leading-6 text-emerald-900">Reels + Target buyurtmangiz to‘lovi qabul qilindi. Kampaniya admin moderatsiyasini kutmoqda; tasdiqlanmaguncha reklama PAUSED holatida qoladi va mablag‘ sarflanmaydi.</p> : <p className="mt-2 text-sm leading-6 text-emerald-900">{lang === 'ru' ? 'Ваше объявление будет опубликовано в выбранное время в Telegram-канале @Royal_house_uz.' : 'E’loningiz tanlangan vaqtda @Royal_house_uz Telegram kanalida joylashtiriladi.'}</p>}
            </div>
          </div>
          {productCode !== 'instagram_reels_single' && !/^instagram_listing_(1|3|7)d$/.test(productCode) && <><div className="mt-5 grid gap-3 rounded-2xl bg-white p-4 sm:grid-cols-2">
            <div><div className="text-xs font-bold text-slate-500">{lang === 'ru' ? 'Объявление' : 'E’lon'}</div><div className="mt-1 font-bold text-slate-900">{publication?.listingTitle || selectedListing?.title || (lang === 'ru' ? 'Ваше объявление' : 'Sizning e’loningiz')}</div></div>
            <div><div className="text-xs font-bold text-slate-500">{lang === 'ru' ? 'Время публикации' : 'Joylashtirish vaqti'}</div><div className="mt-1 font-bold text-slate-900">{publication?.scheduledAt ? new Intl.DateTimeFormat(lang === 'ru' ? 'ru-RU' : 'uz-UZ', { timeZone: 'Asia/Tashkent', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(publication.scheduledAt)) : (lang === 'ru' ? 'Сразу после оплаты' : 'To‘lovdan so‘ng imkon qadar tez')}</div></div>
            <div className="sm:col-span-2"><div className="text-xs font-bold text-slate-500">{lang === 'ru' ? 'Статус публикации' : 'Joylashtirish holati'}</div><div className="mt-1 font-bold text-emerald-800">{publication?.campaignStatus === 'sent' ? (lang === 'ru' ? 'Опубликовано в канале' : 'Kanalga joylashtirildi') : publication?.campaignStatus === 'failed' ? (lang === 'ru' ? 'Ошибка отправки — проверяется администратором' : 'Yuborishda xatolik — administrator tekshirmoqda') : (lang === 'ru' ? 'Запланировано — ожидает публикации' : 'Rejalashtirildi — navbatda')}</div></div>
          </div><div className="mt-4 flex flex-wrap gap-3">
            <a href={publication?.channelUrl || 'https://t.me/royal_house_uz'} target="_blank" rel="noreferrer" className="rounded-xl bg-emerald-700 px-4 py-3 text-sm font-black text-white">{lang === 'ru' ? 'Открыть Telegram-канал' : 'Telegram kanalni ochish'}</a>
            <Link href="/account/listings" className="rounded-xl border border-emerald-300 bg-white px-4 py-3 text-sm font-black text-emerald-900">{lang === 'ru' ? 'Мои объявления' : 'E’lonlarim'}</Link>
          </div></>}
          {productCode === 'instagram_reels_single' && order?.id && <Link href={'/account/monetization/instagram?paymentOrderId='+encodeURIComponent(order.id)+'&listingId='+encodeURIComponent(listingId)} className="mt-5 block rounded-xl bg-emerald-700 px-4 py-3 text-center text-sm font-black text-white">Reelsni tayyorlash va moderatsiyaga yuborish →</Link>}
          {/^(instagram_listing_(1|3|7)d)$/.test(productCode) && order?.id && <Link href={instagramMediaId ? '/account/monetization/instagram/target-existing' : '/account/monetization/instagram?paymentOrderId='+encodeURIComponent(order.id)+'&listingId='+encodeURIComponent(listingId)+'&serviceType=reels_target'} className="mt-5 block rounded-xl bg-emerald-700 px-4 py-3 text-center text-sm font-black text-white">{instagramMediaId ? 'Buyurtma holatini ko‘rish — Reels qayta joylanmaydi →' : 'Reels + Target kreativini tayyorlash va moderatsiyaga yuborish →'}</Link>}
        </section>}

        {needsListing ? <section className="mt-5 grid items-start gap-5 lg:grid-cols-[1fr_360px]">
          <div className="rounded-[2rem] bg-white p-5 shadow-sm ring-1 ring-slate-200 sm:p-7">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between"><div><h2 className="text-xl font-black text-slate-950">1. {lang === 'ru' ? 'Ваши объявления' : 'Sizning e’lonlaringiz'}</h2><p className="mt-1 text-sm text-slate-500">{lang === 'ru' ? `${listings.length} объявлений доступно для продвижения` : `${listings.length} ta e’lonni ilgari surish mumkin`}</p></div><div className="relative w-full sm:max-w-xs"><span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-slate-400">⌕</span><input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={lang === 'ru' ? 'Поиск по названию или району...' : 'Nomi yoki tumani bo‘yicha qidiring...'} className="w-full rounded-2xl border border-slate-200 bg-slate-50 py-3 pl-10 pr-4 text-sm font-semibold outline-none transition focus:border-emerald-500 focus:bg-white" /></div></div>

            {listingLoadError ? <div className="mt-6 rounded-2xl border border-red-200 bg-red-50 p-5 text-sm font-semibold text-red-700">{listingLoadError}</div> : listings.length === 0 ? <div className="mt-6 rounded-3xl border border-dashed border-slate-300 bg-slate-50 p-10 text-center"><div className="text-4xl">🏠</div><h3 className="mt-3 font-black">{t('noListings')}</h3><p className="mt-1 text-sm text-slate-500">{lang === 'ru' ? 'В вашем кабинете пока нет объявлений.' : 'Shaxsiy kabinetingizda hozircha e’lonlar yo‘q.'}</p></div> : filteredListings.length === 0 ? <div className="mt-6 rounded-3xl bg-slate-50 p-10 text-center text-sm font-semibold text-slate-500">{lang === 'ru' ? 'По вашему запросу объявления не найдены.' : 'Qidiruv bo‘yicha e’lon topilmadi.'}</div> : <div className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {filteredListings.map((listing) => {
                const selected = listing.id === listingId
                const title = pickLocalized(lang, listing.title, listing.title_ru) || t('noName')
                const location = [localizeLocation(listing.city), localizeLocation(listing.district)].filter(Boolean).join(', ')
                return <button key={listing.id} type="button" disabled={!listing.is_promotable} onClick={() => { setListingId(listing.id); setOrder(null); setError('') }} className={`group overflow-hidden rounded-3xl border-2 bg-white text-left transition ${listing.is_promotable ? 'hover:-translate-y-0.5 hover:shadow-lg' : 'cursor-not-allowed opacity-65'} ${selected ? 'border-emerald-500 ring-4 ring-emerald-100' : 'border-slate-100 hover:border-slate-300'}`}>
                  <div className="relative aspect-[4/3] overflow-hidden bg-slate-100">{listing.image_url ? <img src={listing.image_url} alt={title} className="h-full w-full object-cover transition duration-300 group-hover:scale-105" /> : <div className="flex h-full items-center justify-center text-5xl text-slate-300">🏠</div>}{selected && <span className="absolute right-3 top-3 rounded-full bg-emerald-600 px-3 py-1.5 text-xs font-black text-white shadow-lg">✓ {lang === 'ru' ? 'Выбрано' : 'Tanlandi'}</span>}</div>
                  <div className="p-4"><h3 className="line-clamp-2 min-h-12 font-black leading-5 text-slate-950">{title}</h3><div className="mt-2 text-xs font-semibold text-slate-500">⌖ {location || (lang === 'ru' ? 'Адрес не указан' : 'Manzil ko‘rsatilmagan')}</div><div className="mt-3 flex items-center justify-between gap-3"><span className="text-lg font-black text-emerald-700">{listing.price ? money(listing.price) : (lang === 'ru' ? 'Цена не указана' : 'Narx ko‘rsatilmagan')}</span><span className="rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-black text-slate-500">{listing.status === 'active' ? (lang === 'ru' ? 'Активно' : 'Faol') : listing.status === 'moderation' ? (lang === 'ru' ? 'На модерации' : 'Moderatsiyada') : listing.status === 'draft' ? (lang === 'ru' ? 'Черновик' : 'Qoralama') : listing.status === 'archived' ? (lang === 'ru' ? 'В архиве' : 'Arxivda') : listing.status}</span></div></div>
                </button>
              })}
            </div>}
          </div>

          <aside className="rounded-[2rem] bg-slate-950 p-6 text-white shadow-xl lg:sticky lg:top-5">
            <div className="flex items-center justify-between"><h2 className="text-lg font-black">2. {lang === 'ru' ? 'Проверьте заказ' : 'Buyurtmani tekshiring'}</h2><span className="rounded-full bg-white/10 px-2.5 py-1 text-[11px] font-black">{product?.name}</span></div>
            {selectedListing ? <div className="mt-5 overflow-hidden rounded-3xl bg-white/10 ring-1 ring-white/10"><div className="relative aspect-[16/9] bg-white/5">{selectedListing.image_url ? <img src={selectedListing.image_url} alt="" className="h-full w-full object-cover" /> : <div className="flex h-full items-center justify-center text-4xl">🏠</div>}</div><div className="p-4"><div className="text-xs font-bold uppercase tracking-wider text-slate-400">{lang === 'ru' ? 'Объявление' : 'E’lon'}</div><div className="mt-1 font-black leading-5">{pickLocalized(lang, selectedListing.title, selectedListing.title_ru) || t('noName')}</div>{selectedListing.price ? <div className="mt-2 font-black text-emerald-300">{money(selectedListing.price)}</div> : null}</div></div> : <div className="mt-5 rounded-3xl border border-dashed border-white/20 bg-white/5 p-6 text-center"><div className="text-3xl">👆</div><p className="mt-3 text-sm leading-6 text-slate-300">{lang === 'ru' ? 'Выберите объявление слева.' : 'Chap tomondan e’lonni tanlang.'}</p></div>}

            {product?.code === 'telegram_channel_post' && <div className="mt-5 rounded-2xl border border-white/15 bg-white/5 p-4"><label htmlFor="telegram-schedule" className="block text-sm font-black">{lang === 'ru' ? 'Время публикации' : 'E’lon chiqish vaqti'}</label><p className="mt-1 text-xs leading-5 text-slate-300">{lang === 'ru' ? 'Оставьте пустым для публикации сразу после оплаты.' : 'Darhol joylashtirish uchun bo‘sh qoldiring. Sana-vaqt Toshkent vaqti bo‘yicha.'}</p><input id="telegram-schedule" type="datetime-local" value={scheduledAt} min={tashkentDateTimeLocal(5 * 60 * 1000)} max={tashkentDateTimeLocal(30 * 24 * 60 * 60 * 1000)} onChange={(event) => { setScheduledAt(event.target.value); setOrder(null) }} className="mt-3 w-full rounded-xl border border-white/20 bg-slate-900 px-3 py-3 text-sm font-semibold text-white" /></div>}
            {product && <div className="mt-5 border-t border-white/10 pt-5"><div className="flex items-end justify-between"><span className="text-sm text-slate-400">{t('total')}</span><b className="text-2xl">{money(product.price_uzs)}</b></div>{success && <div className="mt-4 rounded-xl bg-emerald-500/15 p-3 text-sm font-bold text-emerald-200">{success}</div>}{!success && !order && <><button type="button" disabled={submitting || !listingId || !selectedListing?.is_promotable} onClick={() => void createOrder()} className="mt-5 w-full rounded-2xl bg-emerald-500 px-4 py-4 text-sm font-black text-white transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-40">{submitting ? t('creatingOrder') : t('createOrder')}</button>{needsListing && (['top', 'up', 'bump', 'highlight', 'premium'].includes(product.product_type || '') || product.code === 'instagram_reels_single') && walletBalances.balance + walletBalances.bonus_balance >= Number(product.price_uzs) && <div className="mt-4 rounded-2xl border border-emerald-300/30 bg-emerald-500/10 p-4"><p className="text-sm font-bold text-emerald-100">{lang === 'ru' ? 'Доступно на счёте: ' : 'Hisobdagi jami mablag‘: '}{money(walletBalances.balance + walletBalances.bonus_balance)}</p><p className="mt-1 text-xs leading-5 text-slate-300">{lang === 'ru' ? 'Оплата спишется автоматически: сначала бонусные средства, затем основной баланс.' : 'To‘lov avtomatik yechiladi: avval bonus mablag‘i, keyin asosiy RoyalHouse balansi.'}</p><button type="button" disabled={usingBonus || !listingId || !selectedListing?.is_promotable} onClick={() => void buyWithWalletBalance()} className="mt-3 w-full rounded-xl bg-white px-4 py-3 text-sm font-black text-emerald-800 disabled:opacity-50">{usingBonus ? (lang === 'ru' ? 'Оплата…' : 'To‘lanmoqda…') : (lang === 'ru' ? 'Оплатить с баланса RoyalHouse' : 'RoyalHouse hisobidan to‘lash')}</button></div>}</>}{success && productCode === 'instagram_reels_single' && order?.id && <Link href={'/account/monetization/instagram?paymentOrderId='+encodeURIComponent(order.id)} className="mt-4 block rounded-xl bg-emerald-500 px-4 py-3 text-center text-sm font-black text-white">Reelsni tayyorlash va moderatsiyaga yuborish →</Link>}{success && <Link href="/account/listings" className="mt-4 block rounded-xl bg-emerald-500 px-4 py-3 text-center text-sm font-black text-white">{lang === 'ru' ? 'Вернуться к объявлениям' : 'E’lonlarimga qaytish'}</Link>}</div>}

            {order && <div className="mt-5 rounded-3xl bg-white p-4 text-slate-950">
              <div className="font-black">{lang === 'ru' ? 'Оплата заказа' : 'Buyurtma uchun to‘lov'}</div>
              <div className="mt-3 rounded-2xl border border-emerald-200 bg-emerald-50 p-3">
                <div className="flex items-center justify-between gap-2"><span className="text-sm font-bold text-slate-700">{lang === 'ru' ? 'Баланс RoyalHouse' : 'RoyalHouse balansi'}</span><b className="text-emerald-800">{money(walletBalances.balance)}</b></div>
                <p className="mt-1 text-xs text-slate-500">{lang === 'ru' ? 'Оплата списывается с основного баланса. Бонусный баланс не затрагивается.' : 'To‘lov asosiy balansdan yechiladi. Bonus mablag‘iga tegilmaydi.'}</p>
                <button type="button" onClick={() => void payOrderWithWallet()} disabled={walletPaying || !!paying || walletBalances.balance < Number(order.subtotal_uzs) || order.status === 'paid'} className="mt-3 w-full rounded-xl bg-emerald-700 px-4 py-3 text-sm font-black text-white disabled:cursor-not-allowed disabled:opacity-40">
                  {walletPaying ? (lang === 'ru' ? 'Оплата…' : 'To‘lanmoqda…') : walletBalances.balance >= Number(order.subtotal_uzs) ? (lang === 'ru' ? 'Оплатить с баланса RoyalHouse' : 'RoyalHouse balansidan to‘lash') : (lang === 'ru' ? 'Недостаточно средств — пополните баланс' : 'Mablag‘ yetarli emas — balansni to‘ldiring')}
                </button>
              </div>
              <div className="mt-4 font-black">{t('paymentMethod')}</div>
              <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-1">{clickEnabled && <button type="button" onClick={() => void startPayment('click')} disabled={!!paying || walletPaying || order.status === 'paid'} className="rounded-2xl border border-slate-200 bg-white p-3 text-left transition hover:border-blue-400 disabled:opacity-60"><div className="text-center font-black">Click</div><ClickLogo /></button>}<button type="button" onClick={() => void startPayment('payme')} disabled={!!paying || walletPaying || order.status === 'paid'} className="rounded-2xl border border-slate-200 bg-white p-3 text-left transition hover:border-emerald-400 disabled:opacity-60"><div className="text-center font-black">Payme</div><PaymeLogo /></button></div>
            </div>}
            {error && <div className="mt-4 rounded-2xl bg-red-500/10 p-3 text-sm font-semibold text-red-200">{error}</div>}
          </aside>
        </section> : (
          <section className="mx-auto mt-6 max-w-3xl rounded-[2rem] bg-white p-7 shadow-sm ring-1 ring-slate-200"><h2 className="text-xl font-black">{lang === 'ru' ? 'Услуга готова к оформлению' : 'Xizmat buyurtma qilishga tayyor'}</h2><p className="mt-2 text-sm text-slate-500">{lang === 'ru' ? 'Для этого продукта выбор объявления не требуется.' : 'Bu xizmat uchun alohida e’lon tanlash shart emas.'}</p><div className="mt-6 flex items-center justify-between rounded-2xl bg-slate-50 p-5"><div><div className="font-black">{product ? pickLocalized(lang, product.name, product.name_ru) : '—'}</div><div className="mt-1 text-sm text-slate-500">{product ? money(product.price_uzs) : '—'}</div></div>{product && !order && <button type="button" disabled={submitting} onClick={() => void createOrder()} className="rounded-2xl bg-emerald-600 px-5 py-3 text-sm font-black text-white">{submitting ? t('creatingOrder') : t('createOrder')}</button>}</div>{order && <div className="mt-5 rounded-2xl bg-slate-900 p-5 text-white"><div className="font-black">{t('paymentMethod')}</div><div className="mt-4 grid gap-3 sm:grid-cols-2">{clickEnabled && <button type="button" onClick={() => void startPayment('click')} disabled={!!paying} className="rounded-2xl bg-white p-3 text-slate-950">Click<ClickLogo /></button>}<button type="button" onClick={() => void startPayment('payme')} disabled={!!paying} className="rounded-2xl bg-white p-3 text-slate-950">Payme<PaymeLogo /></button></div></div>}</section>
        )}
      </div>
    </main>
  )
}
