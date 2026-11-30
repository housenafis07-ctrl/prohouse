'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { createClient } from '@/utils/supabase/client'
import { useI18n } from '@/app/components/I18nProvider'

type Wallet = { id: string; account_number: string; balance: number; bonus_balance?: number; currency: string; status: string }
type Transaction = { id: string; transaction_code: string; listing_id: string | null; type: string; amount: number; balance_after: number | null; description: string | null; status: string; created_at: string }
type Listing = { id: string; listing_code: string; title: string; status: string; price: number; currency: string }

const transactionLabels: Record<string, { uz: string; ru: string }> = {
  deposit: {uz:'Balans to‘ldirildi',ru:'Баланс пополнен'}, withdrawal: {uz:'Mablag‘ yechildi',ru:'Средства списаны'}, purchase: {uz:'Xizmat xaridi',ru:'Покупка услуги'}, refund: {uz:'Qaytarildi',ru:'Возврат'}, adjustment: {uz:'Tuzatish',ru:'Корректировка'}, hold: {uz:'Rezerv qilindi',ru:'Зарезервировано'}, release: {uz:'Rezervdan chiqarildi',ru:'Резерв снят'},
}

const money = (value: number, currency = 'UZS') => `${new Intl.NumberFormat('ru-RU').format(value)} ${currency === 'UZS' ? 'so‘m' : currency}`

export default function WalletPage() {
  const router = useRouter()
  const { lang } = useI18n()
  const ru = lang === 'ru'
  const t = (uz: string, rr: string) => ru ? rr : uz
  const [wallet, setWallet] = useState<Wallet | null>(null)
  const [transactions, setTransactions] = useState<Transaction[]>([])
  const [listings, setListings] = useState<Listing[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [topupAmount, setTopupAmount] = useState('100000')
  const [topupLoading, setTopupLoading] = useState<'click' | 'payme' | null>(null)
  const [topupStatus, setTopupStatus] = useState('')

  useEffect(() => {
    let mounted = true
    const load = async () => {
      const supabase = createClient()
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) { router.replace('/register'); return }

      const [{ data: walletData, error: walletError }, { data: txData, error: txError }, { data: listingData }] = await Promise.all([
        supabase.from('wallet_accounts').select('id,account_number,balance,bonus_balance,currency,status').eq('user_id', user.id).maybeSingle(),
        supabase.from('wallet_transactions').select('id,transaction_code,listing_id,type,amount,balance_after,description,status,created_at').eq('user_id', user.id).order('created_at', { ascending: false }).limit(50),
        supabase.from('listings').select('id,listing_code,title,status,price,currency').eq('owner_id', user.id).order('created_at', { ascending: false }).limit(20),
      ])
      if (!mounted) return
      if (walletError) setError(walletError.message)
      else setWallet(walletData)
      if (txError) setError(prev => prev || txError.message)
      setTransactions(txData || [])
      setListings(listingData || [])
      setLoading(false)
    }
    load()
    const params = new URLSearchParams(window.location.search)
    const topupId = params.get('topup')
    let pollTimer: ReturnType<typeof setInterval> | undefined
    if (topupId) {
      const checkTopup = async () => {
        const db = createClient()
        const { data } = await db.from('wallet_topup_payments').select('status').eq('id', topupId).maybeSingle()
        if (!mounted || !data) return
        setTopupStatus(data.status)
        if (data.status === 'paid') {
          if (pollTimer) clearInterval(pollTimer)
          window.history.replaceState({}, '', '/account/wallet')
          await load()
        }
      }
      void checkTopup()
      pollTimer = setInterval(() => void checkTopup(), 4000)
    }
    return () => { mounted = false; if (pollTimer) clearInterval(pollTimer) }
  }, [router])

  const startTopup = async (provider: 'click' | 'payme') => {
    const amount = Number(topupAmount)
    if (!Number.isSafeInteger(amount) || amount < 10000 || amount > 50000000) {
      setError(t('Minimal to‘ldirish 10 000 so‘m, maksimal 50 000 000 so‘m.','Минимальное пополнение — 10 000 сум, максимальное — 50 000 000 сум.'))
      return
    }
    setError('')
    setTopupLoading(provider)
    try {
      const response = await fetch(`/api/wallet/topups/${provider}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ amount }),
      })
      const data = await response.json().catch(() => ({}))
      if (!response.ok || !data.checkoutUrl) throw new Error(data.error || 'TOPUP_CHECKOUT_FAILED')
      window.location.assign(data.checkoutUrl)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'TOPUP_CHECKOUT_FAILED')
      setTopupLoading(null)
    }
  }

  if (loading) return <main className="min-h-screen bg-slate-50 px-4 py-10"><div className="mx-auto max-w-5xl rounded-3xl bg-white p-8 text-center shadow-sm">{t('Yuklanmoqda...','Загрузка...')}</div></main>

  return (
    <main className="min-h-screen bg-slate-50 px-4 py-6 sm:py-10">
      <div className="mx-auto max-w-5xl">
        <header className="flex items-center justify-between gap-4">
          <Link href="/account" className="text-sm font-extrabold text-emerald-700">← {t('Shaxsiy kabinet','Личный кабинет')}</Link>
          <Link href="/" className="text-sm font-bold text-slate-500">Royalhouse</Link>
        </header>

        <div className="mt-5 grid gap-5 lg:grid-cols-[1.15fr_.85fr]">
          <section className="overflow-hidden rounded-3xl bg-white shadow-sm">
            <div className="bg-slate-900 px-6 py-7 text-white sm:px-8">
              <p className="text-sm font-semibold text-slate-300">{t('RoyalHouse hisob raqami','Счёт RoyalHouse')}</p>
              <div className="mt-2 flex items-end justify-between gap-4">
                <div>
                  <h1 className="text-3xl font-black sm:text-4xl">{wallet ? money(Number(wallet.balance), wallet.currency) : '0 so‘m'}</h1>
                  <p className="mt-2 text-sm text-slate-300">{wallet?.account_number || t('Hisob yaratilmagan','Счёт не создан')}</p>
                </div>
                <div className="rounded-xl bg-emerald-500/20 px-3 py-2 text-xs font-bold text-emerald-300">{wallet?.status === 'active' ? t('Faol','Активен') : wallet?.status === 'blocked' ? t('Bloklangan','Заблокирован') : wallet?.status === 'suspended' ? t('To‘xtatilgan','Приостановлен') : wallet?.status || '—'}</div>
              </div>
            </div>
            <div className="p-6 sm:p-8">
              <div className="mb-4 rounded-2xl border border-emerald-100 bg-emerald-50 p-4"><div className="flex items-start justify-between gap-3"><div><p className="text-sm font-bold text-emerald-900">{t('Bonus balansi','Бонусный баланс')}</p><p className="mt-1 text-2xl font-black text-emerald-900">{money(Number(wallet?.bonus_balance || 0), wallet?.currency || 'UZS')}</p><p className="mt-1 text-xs text-emerald-800">{t('Faqat TOP, Highlight va boshqa e’lonni ilgari surish xizmatlari uchun. Naqd pulga yechilmaydi.','Только для TOP, Highlight и других услуг продвижения. Не выводится наличными.')}</p></div><Link href="/account/referrals" className="shrink-0 rounded-xl bg-emerald-700 px-3 py-2 text-xs font-black text-white">{t('Do‘st taklif qilish','Пригласить друга')}</Link></div></div>
              <div className="rounded-2xl border border-emerald-100 bg-emerald-50 p-4">
                <p className="text-sm font-extrabold text-emerald-950">{t('Hisobni to‘ldirish','Пополнить счёт')}</p>
                <p className="mt-1 text-xs leading-5 text-emerald-800">{t('Summani kiriting va Click yoki Payme orqali to‘lang. To‘lov tasdiqlanishi bilan pul avtomatik hisobingizga tushadi. Chek yuklash shart emas.','Укажите сумму и оплатите через Click или Payme. После подтверждения платёж автоматически поступит на счёт. Загружать чек не нужно.')}</p>
                <input
                  type="number"
                  min="10000"
                  max="50000000"
                  step="1000"
                  value={topupAmount}
                  onChange={(event) => setTopupAmount(event.target.value)}
                  className="mt-3 w-full rounded-xl border border-emerald-200 bg-white px-4 py-3 text-lg font-black text-slate-900 outline-none focus:border-emerald-500"
                  aria-label={t('To‘ldirish summasi','Сумма пополнения')}
                />
                <p className="mt-1 text-[11px] text-emerald-800">{t('Min: 10 000 so‘m · Max: 50 000 000 so‘m','Мин: 10 000 сум · Макс: 50 000 000 сум')}</p>
                <div className="mt-3 grid grid-cols-2 gap-3">
                  <button type="button" onClick={() => void startTopup('click')} disabled={!!topupLoading} className="rounded-xl bg-white px-3 py-3 text-sm font-black text-blue-700 shadow-sm ring-1 ring-blue-100 disabled:opacity-50">{topupLoading === 'click' ? t('O‘tilmoqda…','Переход…') : 'Click'}</button>
                  <button type="button" onClick={() => void startTopup('payme')} disabled={!!topupLoading} className="rounded-xl bg-white px-3 py-3 text-sm font-black text-emerald-700 shadow-sm ring-1 ring-emerald-100 disabled:opacity-50">{topupLoading === 'payme' ? t('O‘tilmoqda…','Переход…') : 'Payme'}</button>
                </div>
                {topupStatus && <p className="mt-3 text-xs font-bold text-emerald-900">{topupStatus === 'paid' ? t('To‘lov tasdiqlandi. Balans yangilandi.','Платёж подтверждён. Баланс обновлён.') : topupStatus === 'failed' || topupStatus === 'cancelled' ? t('To‘lov yakunlanmadi. Qayta urinib ko‘rishingiz mumkin.','Платёж не завершён. Вы можете попробовать снова.') : t('To‘lov tasdiqlanishi kutilmoqda…','Ожидается подтверждение платежа…')}</p>}
              </div>
              <div className="mt-7 flex items-center justify-between gap-4">
                <div><h2 className="text-lg font-extrabold text-slate-900">{t('Tranzaksiyalar tarixi','История транзакций')}</h2><p className="mt-1 text-sm text-slate-500">{t('Balansdagi barcha moliyaviy operatsiyalar.','Все финансовые операции по счёту.')}</p></div>
                <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-bold text-slate-600">{transactions.length} {t('ta','шт.')}</span>
              </div>
              <div className="mt-4 divide-y divide-slate-100">
                {transactions.length === 0 ? <div className="rounded-2xl bg-slate-50 p-6 text-center text-sm text-slate-500">{t('Hozircha tranzaksiyalar mavjud emas.','Пока транзакций нет.')}</div> : transactions.map(tx => {
                  const positive = ['deposit', 'refund', 'release', 'adjustment'].includes(tx.type)
                  return <div key={tx.id} className="flex items-center justify-between gap-4 py-4">
                    <div className="min-w-0"><p className="font-bold text-slate-900">{transactionLabels[tx.type] ? (ru ? transactionLabels[tx.type].ru : transactionLabels[tx.type].uz) : tx.type}</p><p className="mt-1 truncate text-xs text-slate-500">{tx.transaction_code}{tx.listing_id ? ` · ${t('E’lon ','Объявление ')}${tx.listing_id.slice(0, 8)}` : ''} · {new Date(tx.created_at).toLocaleString(ru ? 'ru-RU' : 'uz-UZ')}</p>{tx.description && <p className="mt-1 text-xs text-slate-500">{tx.description}</p>}</div>
                    <div className={`shrink-0 text-right font-extrabold ${positive ? 'text-emerald-600' : 'text-slate-900'}`}>{positive ? '+' : '-'}{money(Number(tx.amount), wallet?.currency || 'UZS')}<p className="mt-1 text-[10px] font-semibold text-slate-400">{tx.status}</p></div>
                  </div>
                })}
              </div>
            </div>
          </section>

          <aside className="space-y-5">
            <section className="rounded-3xl bg-white p-6 shadow-sm">
              <h2 className="text-lg font-extrabold text-slate-900">{t('Mening e’lonlarim','Мои объявления')}</h2>
              <p className="mt-1 text-sm text-slate-500">{t('Har bir e’lonning doimiy RoyalHouse ID raqami mavjud.','У каждого объявления есть постоянный идентификатор RoyalHouse.')}</p>
              <div className="mt-4 space-y-3">
                {listings.length === 0 ? <div className="rounded-2xl bg-slate-50 p-5 text-sm text-slate-500">{t('Hozircha sizga tegishli e’lonlar yo‘q.','Пока у вас нет объявлений.')}</div> : listings.map(item => <Link key={item.id} href={`/listings/${item.id}`} className="block rounded-2xl border border-slate-100 bg-slate-50 p-4 hover:border-emerald-200"><div className="flex items-start justify-between gap-3"><span className="rounded-lg bg-emerald-50 px-2 py-1 text-xs font-black text-emerald-700">{item.listing_code}</span><span className="text-xs font-bold text-slate-400">{item.status === 'active' ? t('Faol','Активен') : item.status === 'pending' ? t('Kutilmoqda','Ожидает') : item.status === 'blocked' ? t('Bloklangan','Заблокирован') : item.status === 'cancelled' ? t('Bekor qilingan','Отменён') : item.status}</span></div><p className="mt-3 font-extrabold text-slate-900">{item.title}</p><p className="mt-1 text-sm text-slate-500">{money(Number(item.price), item.currency)}</p></Link>)}
              </div>
            </section>
            {error && <div className="rounded-2xl bg-amber-50 p-4 text-sm text-amber-800">{error}</div>}
          </aside>
        </div>
      </div>
    </main>
  )
}
