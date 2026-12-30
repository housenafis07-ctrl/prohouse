'use client'

import Link from 'next/link'
import { useEffect, useState } from 'react'

type Reel = {
  draftId: string
  listingId: string
  mediaId: string
  permalink: string | null
  publishedAt: string
  title: string
  listing: { id: string; title: string | null; status: string; city: string | null; district: string | null }
}

export default function TargetExistingReelPage() {
  const [reels, setReels] = useState<Reel[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  useEffect(() => {
    let active = true
    fetch('/api/account/instagram-published-reels', { cache: 'no-store' })
      .then(async response => {
        const payload = await response.json().catch(() => ({}))
        if (!response.ok) throw new Error(payload.error || 'REELS_LOAD_FAILED')
        if (active) setReels(Array.isArray(payload.publications) ? payload.publications : [])
      })
      .catch(reason => { if (active) setError(reason instanceof Error ? reason.message : 'REELS_LOAD_FAILED') })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [])

  return <main className="min-h-screen bg-slate-50 px-4 py-8 text-slate-950">
    <div className="mx-auto max-w-4xl">
      <Link href="/account/monetization/instagram" className="text-sm font-bold text-emerald-700">← Instagram xizmatlari</Link>
      <header className="mt-4 rounded-3xl bg-slate-950 p-7 text-white">
        <span className="text-xs font-black tracking-widest text-pink-300">ROYALHOUSE INSTAGRAM</span>
        <h1 className="mt-2 text-2xl font-black">Joylangan Reels’ga Target yoqish</h1>
        <p className="mt-2 text-sm text-slate-300">Avval joylangan Reels’ni tanlang. U qayta nashr qilinmaydi — reklama aynan shu Instagram postiga ulanadi.</p>
      </header>
      {error && <p className="mt-4 rounded-xl bg-red-50 p-4 text-sm text-red-700">Reels ro‘yxatini yuklab bo‘lmadi: {error}</p>}
      {loading ? <p className="mt-6 rounded-xl bg-white p-8 text-center">Yuklanmoqda…</p> :
        reels.length === 0 ? <section className="mt-6 rounded-2xl border bg-white p-8 text-center">
          <h2 className="font-black">Target yoqish mumkin bo‘lgan Reels topilmadi</h2>
          <p className="mt-2 text-sm text-slate-500">Bu yerda faqat sizning RoyalHouse Instagram sahifasida muvaffaqiyatli joylangan Reels’laringiz ko‘rinadi.</p>
          <Link href="/account/monetization/instagram" className="mt-4 inline-block rounded-xl bg-emerald-700 px-5 py-3 text-sm font-bold text-white">Reels xizmatiga qaytish</Link>
        </section> :
        <div className="mt-5 space-y-4">{reels.map(reel => <article key={reel.mediaId} className="rounded-2xl border bg-white p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div><h2 className="font-black">{reel.title}</h2><p className="mt-1 text-xs text-slate-500">{reel.listing.title || 'E’lon'} · {[reel.listing.district,reel.listing.city].filter(Boolean).join(' · ')}</p><p className="mt-1 text-xs text-slate-400">Joylangan: {new Date(reel.publishedAt).toLocaleDateString('uz-UZ')}</p></div>
            {reel.permalink && <a href={reel.permalink} target="_blank" rel="noreferrer" className="text-sm font-bold text-pink-700">Instagram’da ko‘rish ↗</a>}
          </div>
          <div className="mt-4 grid gap-2 sm:grid-cols-3">
            {[1,3,7].map(days => <Link key={days} href={`/account/monetization/checkout?product=instagram_listing_${days}d&listingId=${encodeURIComponent(reel.listingId)}&instagramMediaId=${encodeURIComponent(reel.mediaId)}`} className="rounded-xl border border-pink-200 bg-pink-50 px-3 py-3 text-center text-sm font-bold text-pink-800 hover:bg-pink-100">Target — {days} kun →</Link>)}
          </div>
        </article>)}</div>}
    </div>
  </main>
}
