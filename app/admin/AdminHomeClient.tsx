'use client'

import Link from 'next/link'
import { useEffect, useState } from 'react'
import { useI18n } from '@/app/components/I18nProvider'

type Props = {
  email: string
  role: string
  stats: { total:number; moderation:number; active:number; rejected:number; partners:number; today:number; trustedProfiles:number; trustedPartners:number; clients:number; unreadMessages:number }
}

export default function AdminHomeClient({ email, role, stats }: Props) {
  const { lang, setLang } = useI18n()
  const ru = lang === 'ru'
  const t = (uz:string, ruText:string) => ru ? ruText : uz
  const [unreadMessages, setUnreadMessages] = useState(stats.unreadMessages)
  const [permissionCodes, setPermissionCodes] = useState<string[]>([])

  useEffect(() => {
    let cancelled = false
    fetch('/api/admin/me', { cache: 'no-store' }).then(r => r.ok ? r.json() : null).then(data => { if (!cancelled) setPermissionCodes(data?.permissions || []) }).catch(() => {})
    return () => { cancelled = true }
  }, [])
  const cards = [
    [t('Jami e’lonlar','Всего объявлений'), stats.total, t('Barcha e’lonlar','Все объявления')],
    [t('Jami mijozlar','Всего клиентов'), stats.clients, t('Hamkorlar va jismoniy shaxslar','Партнёры и физические лица')],
    [t('Moderatsiyada','На модерации'), stats.moderation, t('Tekshiruv kutilmoqda','Ожидают проверки')],
    [t('Faol e’lonlar','Активные объявления'), stats.active, t('Saytda ko‘rinayotgan','Опубликованы на сайте')],
    [t('Rad etilgan','Отклонённые'), stats.rejected, t('Qayta ishlash mumkin','Можно переработать')],
    [t('Hamkorlar','Партнёры'), stats.partners, t('Hamkor akkauntlar','Аккаунты партнёров')],
    [t('Bugun qo‘shilgan','Добавлено сегодня'), stats.today, t('Bugungi yangi e’lonlar','Новые объявления за сегодня')],
  ]

  useEffect(() => {
    setUnreadMessages(stats.unreadMessages)

    let cancelled = false
    const refreshUnread = async () => {
      try {
        const response = await fetch('/api/admin/support-messages?status=new&countOnly=1', { cache: 'no-store' })
        if (!response.ok) return
        const data = await response.json()
        if (!cancelled) setUnreadMessages(Number(data.count) || 0)
      } catch {
        // Keep the last known count when the background refresh fails.
      }
    }

    const interval = window.setInterval(() => { void refreshUnread() }, 15000)
    return () => {
      cancelled = true
      window.clearInterval(interval)
    }
  }, [stats.unreadMessages])

  return <main className="min-h-screen bg-slate-50">
    <header className="border-b bg-white"><div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4">
      <b className="text-xl">Royalhouse Admin</b>
      <div className="flex items-center gap-4"><div className="flex overflow-hidden rounded-xl border border-slate-200 bg-white text-xs font-bold">
        <button onClick={()=>setLang('uz')} className={`px-3 py-2 ${!ru?'bg-slate-900 text-white':'text-slate-600'}`}>UZ</button>
        <button onClick={()=>setLang('ru')} className={`px-3 py-2 ${ru?'bg-slate-900 text-white':'text-slate-600'}`}>RU</button>
      </div><span className="text-sm text-slate-500">{email}</span></div>
    </div></header>
    <div className="mx-auto max-w-6xl px-4 py-8">
      <p className="font-bold text-emerald-600">{t('Boshqaruv markazi','Центр управления')}</p>
      <h1 className="mt-1 text-3xl font-black">{t('Admin panel','Панель администратора')}</h1>
      <div className="mt-7 grid grid-cols-2 gap-3 md:grid-cols-4">{cards.map(([label,value,desc])=><div key={String(label)} className="rounded-2xl bg-white p-5 shadow-sm"><p className="text-sm text-slate-500">{label}</p><p className="mt-2 text-3xl font-black">{value}</p><p className="mt-1 text-xs text-slate-400">{desc}</p></div>)}</div>
      <Link href="/admin/realtors" className="mt-5 block rounded-3xl bg-white p-6 shadow-sm ring-1 ring-emerald-100 hover:ring-emerald-300"><p className="text-xs font-black uppercase tracking-wider text-emerald-600">GROWTH / REALTOR</p><h2 className="mt-2 text-xl font-black">{t("Rieltorlar moderatsiyasi","Модерация риелторов")}</h2><p className="mt-1 text-sm text-slate-500">{t("Rieltorlik arizalarini tekshiring, tasdiqlang yoki rad eting. Tasdiqlangan rieltorlarga PRO/BUSINESS imtiyozlarini shu sahifada bering.","Проверяйте заявки риелторов, подтверждайте или отклоняйте их и назначайте льготы PRO/BUSINESS на этой же странице.")}</p><span className="mt-4 inline-block rounded-xl bg-emerald-600 px-4 py-2 text-sm font-bold text-white">{t("Moderatsiyani ochish →","Открыть модерацию →")}</span></Link>
      <Link href="/admin/telegram-listing-imports" className="mt-5 block rounded-3xl bg-white p-6 shadow-sm ring-1 ring-sky-100 hover:ring-sky-300"><p className="text-xs font-black uppercase tracking-wider text-sky-700">AI IMPORT / AUTHORIZATION</p><h2 className="mt-2 text-xl font-black">Telegram e’lonlari vakolat tekshiruvi</h2><p className="mt-1 text-sm text-slate-500">Mulk egasining roziligi va vakillik hujjatlarini tekshiring.</p><span className="mt-4 inline-block rounded-xl bg-sky-600 px-4 py-2 text-sm font-bold text-white">Hujjatlarni ko‘rish →</span></Link>
      <section className="mt-5 rounded-3xl bg-white p-6 shadow-sm ring-1 ring-emerald-100">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-xs font-black uppercase tracking-wider text-emerald-600">DEVELOPER MANAGEMENT</p>
            <h2 className="mt-1 text-2xl font-black">{t('Developerlar','Девелоперы')}</h2>
            <p className="mt-1 text-sm text-slate-500">{t('Developer kompaniyalari, sahifalari, loyihalari va hujjatlari bilan bog‘liq barcha boshqaruv funksiyalari bitta bo‘limda.','Все функции управления компаниями девелоперов, их страницами, проектами и документами собраны в одном разделе.')}</p>
          </div>
          <span className="text-xs font-semibold text-slate-400">{t('5 ta boshqaruv yo‘nalishi','5 направлений управления')}</span>
        </div>
        <div className="mt-5 grid gap-3 md:grid-cols-2">
          {(role==='super_admin'||permissionCodes.includes('developer_pages.manage'))&&<Link href="/admin/developer-pages" className="rounded-2xl border border-slate-200 p-4 transition hover:border-emerald-300 hover:bg-emerald-50/40">
            <p className="font-bold">{t('Sahifa studiyasi','Студия страниц')}</p>
            <p className="mt-1 text-sm text-slate-500">{t('Kompaniya sahifasi va loyihalarini admin nomidan tayyorlang, so‘ng mavjud developer akkauntiga topshiring.','Подготовьте страницу компании и проекты от имени администратора, затем передайте их существующему аккаунту девелопера.')}</p>
            <span className="mt-3 inline-block text-sm font-bold text-emerald-700">{t('Studiyani ochish →','Открыть студию →')}</span>
          </Link>}
          <Link href="/admin/developers" className="rounded-2xl border border-slate-200 p-4 transition hover:border-violet-300 hover:bg-violet-50/40">
            <p className="font-bold">{t('Developer arizalari','Заявки девелоперов')}</p>
            <p className="mt-1 text-sm text-slate-500">{t('Quruvchi kompaniyalar arizalarini tekshiring, tasdiqlang yoki rad eting.','Проверяйте, подтверждайте или отклоняйте заявки компаний-застройщиков.')}</p>
            <span className="mt-3 inline-block text-sm font-bold text-violet-700">{t('Arizalarni ko‘rish →','Открыть заявки →')}</span>
          </Link>
          <Link href="/admin/developer-complexes" className="rounded-2xl border border-slate-200 p-4 transition hover:border-amber-300 hover:bg-amber-50/40">
            <p className="font-bold">{t('Majmualar moderatsiyasi','Модерация комплексов')}</p>
            <p className="mt-1 text-sm text-slate-500">{t('Developerlar yuborgan majmua, xarita konturi va korpuslarni tekshiring, tasdiqlang yoki qayta ishlashga yuboring.','Проверяйте комплексы, контуры карты и корпуса от застройщиков, одобряйте или возвращайте их на доработку.')}</p>
            <span className="mt-3 inline-block text-sm font-bold text-amber-700">{t('Majmualarni ko‘rish →','Открыть комплексы →')}</span>
          </Link>
          <Link href="/admin/developer-complex-documents" className="rounded-2xl border border-slate-200 p-4 transition hover:border-emerald-300 hover:bg-emerald-50/40">
            <p className="font-bold">{t('Hujjatlar moderatsiyasi','Модерация документов')}</p>
            <p className="mt-1 text-sm text-slate-500">{t('Majmualarning birlamchi hujjatlarini ko‘ring, PDF fayllarni tekshiring va tasdiqlang yoki rad eting.','Просматривайте первичные документы комплексов, проверяйте PDF и одобряйте или отклоняйте их.')}</p>
            <span className="mt-3 inline-block text-sm font-bold text-emerald-700">{t('Hujjatlarni tekshirish →','Проверить документы →')}</span>
          </Link>
          <Link href="/admin/developer-construction-updates" className="rounded-2xl border border-slate-200 p-4 transition hover:border-sky-300 hover:bg-sky-50/40 md:col-span-2">
            <p className="font-bold">{t('Qurilish media nazorati','Контроль строительных материалов')}</p>
            <p className="mt-1 text-sm text-slate-500">{t('Ommaviy joylangan qurilish foto va videolarini ko‘ring, zarur bo‘lsa yashiring yoki qayta ko‘rsating.','Просматривайте опубликованные фото и видео строительства, при необходимости скрывайте или возвращайте их.')}</p>
            <span className="mt-3 inline-block text-sm font-bold text-sky-700">{t('Media nazoratini ochish →','Открыть контроль медиа →')}</span>
          </Link>
        </div>
      </section>
      <Link href="/admin/directory" className="mt-6 block rounded-3xl bg-slate-900 p-6 text-white shadow-sm transition hover:-translate-y-0.5"><div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between"><div><div className="text-3xl">🔎</div><h2 className="mt-3 text-xl font-black">{t('Mijozlar va e’lonlarni qidirish','Поиск клиентов и объявлений')}</h2><p className="mt-2 text-sm text-slate-300">{t('Hamkor ID, e’lon ID, ism, telefon yoki kompaniya bo‘yicha toping. E’lonni qoralamaga qaytaring yoki o‘chiring.','Поиск по ID партнёра, ID объявления, имени, телефону или компании. Возврат объявления в черновик или удаление.')}</p></div><span className="rounded-xl bg-emerald-500 px-5 py-3 font-black text-white">{t('Qidiruvni ochish →','Открыть поиск →')}</span></div></Link>
      <div className="mt-7 grid gap-5 md:grid-cols-3">
        <Link href="/admin/moderation" className="rounded-3xl bg-white p-6 shadow-sm transition hover:-translate-y-0.5"><div className="text-3xl">✓</div><h2 className="mt-4 text-xl font-black">{t('E’lonlar moderatsiyasi','Модерация объявлений')}</h2><p className="mt-2 text-sm text-slate-500">{t('Hamkorlar yuborgan e’lonlarni tekshirish, tasdiqlash yoki rad etish.','Проверяйте, подтверждайте yoki отклоняйте объявления от партнёров.')}</p><span className="mt-5 inline-block rounded-xl bg-slate-900 px-4 py-2 text-sm font-bold text-white">{stats.moderation} {t('ta e’lonni ko‘rish','объявлений')}</span></Link>
        <Link href="/admin/telegram-moderation" className="rounded-3xl bg-white p-6 shadow-sm ring-1 ring-emerald-100 transition hover:-translate-y-0.5"><div className="text-3xl">🤖</div><h2 className="mt-4 text-xl font-black">{t('Telegram moderatsiya boti','Telegram-бот модерации')}</h2><p className="mt-2 text-sm text-slate-500">{t('Yopiq moderatorlar guruhi, shaxsiy xabarnomalar va bot webhook sozlamalari.','Закрытая группа модераторов, личные уведомления и настройки webhook.')}</p><span className="mt-5 inline-block rounded-xl bg-emerald-600 px-4 py-2 text-sm font-bold text-white">{t('Botni sozlash','Настроить бота')}</span></Link>
        <Link href="/admin/telegram" className="rounded-3xl bg-white p-6 shadow-sm ring-1 ring-sky-100 transition hover:-translate-y-0.5"><div className="text-3xl">📢</div><h2 className="mt-4 text-xl font-black">{t('Telegram xabarlar','Telegram-рассылки')}</h2><p className="mt-2 text-sm text-slate-500">{t('Yangiliklar, yangi funksiyalar va muhim xabarlarni segmentlangan Telegram auditoriyasiga yuboring.','Отправляйте новости, новые функции и важные сообщения сегментированной аудитории Telegram.')}</p><span className="mt-5 inline-block rounded-xl bg-sky-600 px-4 py-2 text-sm font-bold text-white">{t('Xabar yuborish','Отправить сообщение')}</span></Link>
        <Link href="/admin/messages" className="relative rounded-3xl bg-white p-6 shadow-sm transition hover:-translate-y-0.5">
          {unreadMessages > 0 && <span className="absolute right-5 top-5 flex h-9 min-w-9 items-center justify-center rounded-full bg-red-600 px-2 text-sm font-black text-white shadow-sm" aria-label={t(`${unreadMessages} ta ochilmagan xabar`, `${unreadMessages} непрочитанных сообщений`)}>{unreadMessages > 99 ? '99+' : unreadMessages}</span>}
          <div className="text-3xl">📨</div>
          <h2 className="mt-4 text-xl font-black">{t('Xabarlar','Сообщения')}</h2>
          <p className="mt-2 text-sm text-slate-500">{t('Sayt va Telegram orqali kelgan murojaatlarni ko‘ring va holatini boshqaring.','Просматривайте обращения с сайта и Telegram и управляйте их статусами.')}</p>
          <span className="mt-5 inline-block rounded-xl bg-emerald-600 px-4 py-2 font-bold text-white">{t('Xabarlarni ochish','Открыть сообщения')}</span>
        </Link>
        <Link href="/admin/trusted-partners" className="rounded-3xl bg-white p-6 shadow-sm ring-1 ring-emerald-100 transition hover:-translate-y-0.5"><div className="text-3xl">✓</div><h2 className="mt-4 text-xl font-black">{t('Ishonchli profil va hamkorlar','Доверенные профили и партнёры')}</h2><p className="mt-2 text-sm text-slate-500">{t('Jismoniy shaxslarning pasport/ID hujjatlari va tashkilot hamkorlarining hujjatlarini bitta ro‘yxatda tekshiring, tasdiqlang yoki rad eting.','Проверяйте, подтверждайте или отклоняйте документы физических лиц и партнёров в едином списке.')}</p><span className="mt-5 inline-block rounded-xl bg-emerald-600 px-4 py-2 text-sm font-bold text-white">{stats.trustedProfiles + stats.trustedPartners} {t('ta profil va hamkor','профилей и партнёров')}</span></Link>
        {role==='super_admin'&&<Link href="/admin/administrators" className="rounded-3xl bg-white p-6 shadow-sm transition hover:-translate-y-0.5"><div className="text-3xl">♙</div><h2 className="mt-4 text-xl font-black">{t('Administratorlar','Администраторы')}</h2><p className="mt-2 text-sm text-slate-500">{t('Oddiy adminlarni yaratish, vakolatlarini berish va bloklash.','Создавайте administratорlarni, назначайте права и блокируйте их.')}</p><span className="mt-5 inline-block rounded-xl bg-slate-900 px-4 py-2 text-sm font-bold text-white">{t('Boshqarish','Управление')}</span></Link>}
      </div>
      {role==='super_admin'&&<Link href="/admin/monetization-pricing" className="mt-5 block rounded-3xl bg-slate-950 p-6 text-white shadow-sm ring-1 ring-slate-900 hover:ring-emerald-400"><p className="text-xs font-black uppercase tracking-wider text-emerald-300">SUPER ADMIN · PRICING</p><h2 className="mt-2 text-xl font-black">{t('Tariflar va narxlar boshqaruvi','Управление тарифами и ценами')}</h2><p className="mt-1 text-sm text-slate-300">{t('Monetizatsiya xizmatlari narxi, muddati va faolligini boshqaring. O‘zgarishlar tarixi saqlanadi.','Управляйте ценами, сроками и статусом услуг монетизации. История изменений сохраняется.')}</p><span className="mt-4 inline-flex rounded-xl bg-emerald-500 px-4 py-2 text-sm font-black text-slate-950">{t('Tariflarni boshqarish →','Управлять тарифами →')}</span></Link>}
      {role==='super_admin'&&<Link href="/admin/instagram-pricing" className="mt-5 block rounded-3xl border border-amber-200 bg-amber-50 p-6 shadow-sm hover:ring-2 hover:ring-amber-200"><p className="text-xs font-black uppercase tracking-wider text-amber-800">INSTAGRAM · PRICING & RELEASE</p><h2 className="mt-2 text-xl font-black">{t('Instagram Reels va Target narxlari','Цены Instagram Reels и Target')}</h2><p className="mt-1 text-sm text-amber-900">{t('1, 3 va 7 kunlik paketlar, Meta budjeti, ustama va sotuvni xavfsiz faollashtirish nazorati.','Пакеты на 1, 3 и 7 дней, бюджет Meta, наценка и безопасное управление запуском.')}</p><span className="mt-4 inline-flex rounded-xl bg-amber-700 px-4 py-2 text-sm font-bold text-white">{t('Instagram narxlarini boshqarish →','Управлять ценами Instagram →')}</span></Link>}{role==='super_admin'&&<Link href="/admin/instagram-promotions" className="mt-5 block rounded-3xl border border-fuchsia-200 bg-white p-6 shadow-sm hover:ring-2 hover:ring-fuchsia-200"><p className="text-xs font-black uppercase tracking-wider text-fuchsia-700">INSTAGRAM · PROMOTION</p><h2 className="mt-2 text-xl font-black">{t('Instagram reklama buyurtmalari','Заказы на рекламу Instagram')}</h2><p className="mt-1 text-sm text-slate-500">{t('Mijoz buyurtmalarini, e’lonlarini va to‘lov holatini bir joyda nazorat qiling.','Контролируйте заказы клиентов, объявления и статусы оплаты в одном месте.')}</p><span className="mt-4 inline-flex rounded-xl bg-fuchsia-700 px-4 py-2 text-sm font-bold text-white">{t('Buyurtmalarni ko‘rish →','Открыть заказы →')}</span></Link>}
      {role==='super_admin'&&<Link href="/admin/wallet-refund-review" className="mt-5 block rounded-3xl border border-amber-200 bg-amber-50 p-6 shadow-sm hover:border-amber-400"><p className="text-xs font-black uppercase tracking-wider text-amber-800">WALLET · REFUND_REVIEW</p><h2 className="mt-2 text-xl font-black">{t('Hamyon qaytarishlari nazorati','Контроль возвратов кошелька')}</h2><p className="mt-1 text-sm text-amber-900">{t('Balans yetarli bo‘lmagani sababli avtomatik qaytarilmagan Payme to‘lovlarini ko‘ring.','Просматривайте платежи Payme, которые не удалось автоматически вернуть из-за недостатка средств.')}</p><span className="mt-4 inline-flex rounded-xl bg-amber-700 px-4 py-2 text-sm font-bold text-white">{t('Nazorat navbatini ochish →','Открыть очередь проверки →')}</span></Link>}
      <Link href="/admin/payments" className="mt-5 block rounded-3xl bg-white p-6 shadow-sm ring-1 ring-slate-200 hover:ring-emerald-300"><p className="text-xs font-black uppercase tracking-wider text-emerald-600">{t('MOLIYA', 'ФИНАНСЫ')}</p><h2 className="mt-2 text-xl font-black">{t('To‘lovlar hisoboti', 'Отчёт по платежам')}</h2><p className="mt-1 text-sm text-slate-500">{t('Mijozlar, xizmatlar, oy/yil boshidan va jami tushum statistikasi.', 'Клиенты, услуги и статистика поступлений за месяц, год и за всё время.')}</p><span className="mt-4 inline-flex rounded-xl bg-emerald-600 px-4 py-2 font-bold text-white">{t('Hisobotni ochish', 'Открыть отчёт')}</span></Link>
      <Link href="/admin/mortgage" className="mt-5 block rounded-3xl bg-white p-6 shadow-sm ring-1 ring-slate-200 hover:ring-emerald-300"><p className="text-xs font-black uppercase tracking-wider text-emerald-600">Royalhouse</p><h2 className="mt-2 text-xl font-black">{t('Ipoteka arizalari','Ипотечные заявки')}</h2><p className="mt-1 text-sm text-slate-500">{t('Bank, kalkulyator va aniq e’lon bilan bog‘langan mortgage leadlar.','Заявки, связанные с банком, калькулятором и конкретным объявлениями.')}</p><span className="mt-4 inline-flex rounded-xl bg-emerald-600 px-4 py-2 font-bold text-white">{t('Ochish','Открыть')}</span></Link>
    </div>
  </main>
}
