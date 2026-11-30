'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useI18n } from '@/app/components/I18nProvider'

type Item = {
  id: string; user_id: string; wallet_id: string; customer_name: string; customer_phone: string | null
  amount_uzs: number; provider: string; provider_payment_id: string | null; provider_prepare_id: number | null
  cancel_reason: number | null; cancel_time: number | null; paid_at: string | null; created_at: string; updated_at: string
}
type Payload = { items: Item[]; migrationReady: boolean; message?: string; error?: string }
const money = (value: number) => new Intl.NumberFormat('uz-UZ', { maximumFractionDigits: 0 }).format(value) + ' so‘m'
const dateTime = (value: string | number | null) => value ? new Date(typeof value === 'number' ? value : value).toLocaleString('uz-UZ') : '—'

export default function WalletRefundReviewPage() {
  const { lang, setLang } = useI18n()
  const ru = lang === 'ru'
  const t = (uz: string, ruText: string) => ru ? ruText : uz
  const [data, setData] = useState<Payload>({ items: [], migrationReady: true })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  async function load() {
    setLoading(true); setError('')
    try {
      const response = await fetch('/api/admin/wallet-refund-review', { cache: 'no-store' })
      const result = await response.json().catch(() => ({}))
      if (response.status === 401 || response.status === 403) { window.location.href = '/admin/login'; return }
      if (!response.ok) throw new Error(result.error || 'Ro‘yxatni yuklab bo‘lmadi')
      setData(result)
    } catch (e) { setError(e instanceof Error ? e.message : 'Noma’lum xatolik') }
    finally { setLoading(false) }
  }
  useEffect(() => { void load() }, [])

  return <main className="min-h-screen bg-slate-50 text-slate-950">
    <header className="border-b bg-white"><div className="mx-auto flex min-h-16 max-w-7xl items-center justify-between gap-3 px-4 sm:px-6">
      <div><Link href="/admin" className="text-sm font-bold text-emerald-700">← {t('Admin panel','Панель администратора')}</Link><p className="mt-1 text-[10px] font-black uppercase tracking-widest text-emerald-600">ROYALHOUSE · SUPER ADMIN</p><h1 className="text-xl font-black">{t('Qaytarish nazorati','Контроль возвратов')}</h1></div>
      <div className="flex items-center gap-2"><button onClick={() => setLang('uz')} className={'rounded-lg border px-3 py-2 text-xs font-bold ' + (!ru ? 'bg-slate-950 text-white' : 'bg-white')}>UZ</button><button onClick={() => setLang('ru')} className={'rounded-lg border px-3 py-2 text-xs font-bold ' + (ru ? 'bg-slate-950 text-white' : 'bg-white')}>RU</button><button onClick={() => void load()} className="rounded-lg border bg-white px-3 py-2 text-sm font-bold">↻</button></div>
    </div></header>
    <div className="mx-auto max-w-7xl px-4 py-7 sm:px-6">
      <section className="rounded-3xl border border-amber-200 bg-amber-50 p-5"><p className="text-xs font-black uppercase tracking-wider text-amber-800">REFUND_REVIEW</p><h2 className="mt-1 text-xl font-black">{t('Admin tekshiruvini kutayotgan to‘lovlar','Платежи, ожидающие проверки администратора')}</h2><p className="mt-2 text-sm text-amber-900">{t('Foydalanuvchi hamyonidagi mablag‘ qaytarish uchun yetarli bo‘lmagani sababli avtomatik qaytarish bajarilmadi. Balans manfiy qilinmaydi. Ushbu sahifa faqat nazorat ro‘yxati; bu yerda pul yechish yoki holatni o‘zgartirish amalga oshirilmaydi.','Автоматический возврат не выполнен, поскольку на кошельке недостаточно средств. Отрицательный баланс не создаётся. Эта страница предназначена только для контроля; списание средств и изменение статуса здесь недоступны.')}</p></section>
      {error && <div className="mt-5 rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error}</div>}
      {!data.migrationReady && !loading && <div className="mt-5 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">{data.message}</div>}
      {loading ? <div className="mt-6 rounded-2xl bg-white p-8 text-center text-sm text-slate-500">{t('Yuklanmoqda…','Загрузка…')}</div> :
        <section className="mt-6 rounded-3xl bg-white p-5 shadow-sm ring-1 ring-slate-100 sm:p-6">
          <div className="flex items-center justify-between"><div><p className="text-xs font-black uppercase tracking-widest text-emerald-600">{t('NAZORAT NAVBATI','ОЧЕРЕДЬ ПРОВЕРКИ')}</p><h3 className="mt-1 text-xl font-black">{t('Ko‘rib chiqilishi kerak','Требуют рассмотрения')}</h3></div><span className="rounded-full bg-amber-100 px-3 py-1 text-sm font-black text-amber-900">{data.items.length}</span></div>
          {!data.items.length ? <p className="py-10 text-center text-sm text-slate-500">{t('Hozircha refund_review holatidagi to‘lovlar yo‘q.','Платежей со статусом refund_review пока нет.')}</p> :
            <div className="mt-5 space-y-4">{data.items.map(item => <article key={item.id} className="rounded-2xl border border-slate-200 p-4">
              <div className="flex flex-wrap items-start justify-between gap-3"><div><h4 className="font-black">{item.customer_name}</h4><p className="mt-1 text-xs text-slate-500">{item.customer_phone || '—'} · {item.provider.toUpperCase()}</p></div><p className="text-lg font-black text-amber-700">{money(item.amount_uzs)}</p></div>
              <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-3">
                <div><dt className="text-xs text-slate-400">Top-up ID</dt><dd className="break-all font-mono text-xs">{item.id}</dd></div>
                <div><dt className="text-xs text-slate-400">Provider transaction ID</dt><dd className="break-all font-mono text-xs">{item.provider_payment_id || '—'}</dd></div>
                <div><dt className="text-xs text-slate-400">Cancel reason</dt><dd className="font-semibold">{item.cancel_reason ?? '—'}</dd></div>
                <div><dt className="text-xs text-slate-400">To‘lov sanasi</dt><dd>{dateTime(item.paid_at)}</dd></div>
                <div><dt className="text-xs text-slate-400">Bekor qilish vaqti</dt><dd>{dateTime(item.cancel_time)}</dd></div>
                <div><dt className="text-xs text-slate-400">Nazoratga tushgan vaqt</dt><dd>{dateTime(item.updated_at)}</dd></div>
                <div><dt className="text-xs text-slate-400">User ID</dt><dd className="break-all font-mono text-xs">{item.user_id}</dd></div>
                <div><dt className="text-xs text-slate-400">Wallet ID</dt><dd className="break-all font-mono text-xs">{item.wallet_id}</dd></div>
              </dl>
            </article>)}</div>}
        </section>}
    </div>
  </main>
}
