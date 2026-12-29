'use client'

import Link from 'next/link'
import { renderInstagramReel } from '@/lib/meta/instagram-reel-renderer'
import { useEffect, useMemo, useState } from 'react'

type Listing = { id:string; title:string|null; titleRu?:string|null; status:string; price:number|string|null; currency:string|null; city:string|null; district:string|null }
type Media = { id:string; url:string; source:string }
type StudioData = { listing:Listing; media:Media[]; video:{id:string;url:string;thumbnailUrl:string|null;durationSeconds:number|null;provider:string}|null; mediaExpiresInSeconds:number }
type Format = 'reel_storyboard'|'feed_portrait'|'story'

const TEST_LISTING_ID = '9288622c-26c8-4e84-9aaa-597b7aeb88a8'

export default function InstagramContentStudioPage() {
  const [listingId,setListingId] = useState(TEST_LISTING_ID)
  const [data,setData] = useState<StudioData|null>(null)
  const [format,setFormat] = useState<Format>('reel_storyboard')
  const [selected,setSelected] = useState<string[]>([])
  const [useExistingVideo,setUseExistingVideo] = useState(false)
  const [headline,setHeadline] = useState('')
  const [caption,setCaption] = useState('')
  const [cta,setCta] = useState('Batafsil')
  const [loading,setLoading] = useState(false)
  const [saving,setSaving] = useState(false)
  const [error,setError] = useState('')
  const [saved,setSaved] = useState<{id:string;status:string}|null>(null)
  const [reviewing,setReviewing] = useState(false)
  const [publishingId,setPublishingId] = useState<string|null>(null)
  const [drafts,setDrafts] = useState<Array<{id:string;listing_id:string;status:string;format:string;creative:Record<string,string>;created_at:string;listing:{title:string|null}|null;renderedVideoUrl?:string|null;mediaReady?:boolean}>>([])
  const [queueLoading,setQueueLoading] = useState(false)
  const [mp4Url,setMp4Url] = useState('')
  const [rendering,setRendering] = useState(false)
  const [renderProgress,setRenderProgress] = useState(0)
  const [localTestUrls,setLocalTestUrls] = useState<string[]>([])

  const selectedMedia = useMemo(()=>data?.media.filter(item=>selected.includes(item.id))||[],[data,selected])
  const listing = data?.listing
  const ratioClass = format==='feed_portrait'?'aspect-[4/5]':'aspect-[9/16]'

  async function loadListing() {
    setLoading(true);setError('');setSaved(null)
    try {
      const response=await fetch('/api/admin/instagram-content-studio?listingId='+encodeURIComponent(listingId),{cache:'no-store'})
      const result=await response.json().catch(()=>({}))
      if(!response.ok) throw new Error(result.error||'E’lon ma’lumotlari olinmadi')
      const next=result as StudioData
      setData(next)
      setUseExistingVideo(Boolean(next.video))
      const first=next.media[0]
      setSelected(first?[first.id]:[])
      const title=next.listing.title||'Ko‘chmas mulk'
      const place=[next.listing.district,next.listing.city].filter(Boolean).join(', ')
      const price=next.listing.price?new Intl.NumberFormat('uz-UZ').format(Number(next.listing.price))+' '+(next.listing.currency||'so‘m'):''
      setHeadline(title.slice(0,90))
      setCaption([title,place,price,'Batafsil ma’lumot va ko‘rish uchun RoyalHouse saytiga o‘ting.'].filter(Boolean).join('\n'))
    } catch(e) { setData(null);setError(e instanceof Error?e.message:'Xatolik') }
    finally { setLoading(false) }
  }

  async function loadDraftQueue() {
    setQueueLoading(true)
    try {
      const response=await fetch('/api/admin/instagram-content-studio',{cache:'no-store'})
      const result=await response.json().catch(()=>({}))
      if(response.ok) setDrafts(result.drafts||[]); else { setDrafts([]); setError(result.message||result.error||'Moderatsiya navbati yuklanmadi') }
    } catch(e) {
      setError(e instanceof Error?e.message:'Moderatsiya navbati yuklanmadi')
    } finally { setQueueLoading(false) }
  }

  useEffect(()=>{void loadListing();void loadDraftQueue()},[])

  function toggleMedia(id:string) {
    setSelected(current=>current.includes(id)?current.filter(x=>x!==id):[...current,id].slice(0,8))
  }

  async function approveDraft() {
    if(!saved?.id) return
    setReviewing(true);setError('')
    try {
      const response=await fetch('/api/admin/instagram-content-studio',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({draftId:saved.id,action:'approve'})})
      const result=await response.json().catch(()=>({}))
      if(!response.ok) throw new Error(result.error||'Admin tasdig‘i saqlanmadi')
      setSaved(result.draft)
      await loadDraftQueue()
    } catch(e) { setError(e instanceof Error?e.message:'Xatolik') }
    finally { setReviewing(false) }
  }

  async function publishApprovedReel(draftId:string) {
    setPublishingId(draftId);setError('')
    try {
      const response=await fetch('/api/admin/instagram-content-studio/publish',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({draftId})})
      const result=await response.json().catch(()=>({}))
      if(!response.ok) throw new Error(result.detail||result.error||'Instagram Reels nashr qilinmadi')
      await loadDraftQueue()
      setError(result.publication?.permalink?'Reels @royal.houseuz profiliga joylandi: '+result.publication.permalink:'Reels nashr qilindi.')
    } catch(e) { setError(e instanceof Error?e.message:'Nashr qilishda xatolik') }
    finally { setPublishingId(null) }
  }

  async function reviewQueueDraft(draftId:string, action:'approve'|'request_changes'|'reject') {
    setReviewing(true);setError('')
    try {
      const response=await fetch('/api/admin/instagram-content-studio',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({draftId,action})})
      const result=await response.json().catch(()=>({}))
      if(!response.ok) throw new Error(result.error||'Moderatsiya bajarilmadi')
      await loadDraftQueue()
    } catch(e) { setError(e instanceof Error?e.message:'Xatolik') }
    finally { setReviewing(false) }
  }

  async function renderReel() {
    if (!selectedMedia.length) return
    setRendering(true);setRenderProgress(0);setError('')
    try {
      const blob = await renderInstagramReel({
        images: selectedMedia,
        headline,
        location: [listing?.district,listing?.city].filter(Boolean).join(' · '),
        cta,
        onProgress: setRenderProgress,
      })
      setMp4Url(current=>{if(current)URL.revokeObjectURL(current);return URL.createObjectURL(blob)})
    } catch(e) {
      setError(e instanceof Error?e.message:'MP4 video yaratilmadi')
    } finally { setRendering(false) }
  }

  useEffect(()=>()=>{if(mp4Url)URL.revokeObjectURL(mp4Url)},[mp4Url])
  function loadLocalTestImages(files: FileList | null) {
    if (!files?.length) return
    const images = Array.from(files).filter(file => file.type.startsWith('image/')).slice(0, 8)
    if (!images.length) { setError('Kamida bitta rasm faylini tanlang'); return }
    localTestUrls.forEach(url => URL.revokeObjectURL(url))
    const urls = images.map(file => URL.createObjectURL(file))
    setLocalTestUrls(urls)
    setData({
      listing: { id: 'local-mp4-test', title: 'RoyalHouse MP4 test', status: 'preview', price: null, currency: 'UZS', city: 'Toshkent', district: 'Test' },
      media: urls.map((url, index) => ({ id: 'local-' + index, url, source: 'local-test' })),
      video: null,
      mediaExpiresInSeconds: 0,
    })
    setSelected(urls.map((_, index) => 'local-' + index))
    setUseExistingVideo(false)
    setHeadline('RoyalHouse — MP4 eksport sinovi')
    setCaption('Mahalliy test rasmlari asosida tayyorlangan Reels video.')
    setFormat('reel_storyboard')
    setSaved(null)
    setError('Mahalliy test rejimi: rasmlar brauzerda, Supabase’ga yuklanmaydi.')
  }

  async function saveDraft() {
    setSaving(true);setError('');setSaved(null)
    try {
      const response=await fetch('/api/admin/instagram-content-studio',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({
        listingId,format,mediaKind:format==='reel_storyboard'?(useExistingVideo?'video':'photo_slideshow'):'single_image',
        selectedMedia:format==='reel_storyboard'&&useExistingVideo&&data?.video?['video:'+data.video.id]:selected,headline,caption,cta
      })})
      const result=await response.json().catch(()=>({}))
      if(!response.ok) throw new Error(result.error||'Qoralama saqlanmadi')
      setSaved(result.draft)
      await loadDraftQueue()
    } catch(e) { setError(e instanceof Error?e.message:'Xatolik') }
    finally { setSaving(false) }
  }

  return <main className="min-h-screen bg-slate-50 text-slate-950">
    <header className="border-b bg-white"><div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-4">
      <Link href="/admin/instagram-promotions" className="text-sm font-bold text-emerald-700">← Instagram buyurtmalari</Link>
      <h1 className="text-lg font-black">Instagram kontent studiyasi</h1><Link href="/admin/instagram-music" className="rounded-lg bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-800">Musiqa kutubxonasi</Link><span className="text-xs text-slate-500">Admin</span>
    </div></header>
    <div className="mx-auto max-w-7xl px-4 py-7">
      <div className="mb-5 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">
        <b>Kontent tayyorlash va moderatsiya.</b> Reels uchun avval e’londagi tayyor videoobzor ishlatiladi. Video bo‘lmasa, tanlangan rasmlardan slayd-video tayyorlanadi. Bu modul Instagram’ga nashr qilmaydi va reklama xarajati yaratmaydi.
      </div>
      <section className="mb-5 flex flex-wrap items-end gap-3 rounded-2xl border bg-white p-4">
        <label className="min-w-[280px] flex-1 text-sm font-semibold">RoyalHouse e’lon ID
          <input value={listingId} onChange={e=>setListingId(e.target.value)} className="mt-1 w-full rounded-lg border px-3 py-2 font-mono text-xs" />
        </label>
        <button onClick={()=>void loadListing()} disabled={loading} className="rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-bold text-white disabled:opacity-50">{loading?'Yuklanmoqda…':'E’lonni yuklash'}</button>
      </section>
      {error&&<p className="mb-4 rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      <section className="mb-5 rounded-2xl border border-sky-200 bg-sky-50 p-4">
        <h2 className="font-bold text-sky-950">Mahalliy MP4 test rejimi</h2>
        <p className="mt-1 text-sm text-sky-900">Kompyuteringizdan 1–8 ta rasm tanlang. Rasmlar faqat brauzerda ishlatiladi; Supabase’ga yuklanmaydi va qoralama saqlanmaydi.</p>
        <input className="mt-3 block w-full text-sm" type="file" accept="image/*" multiple onChange={event=>loadLocalTestImages(event.target.files)} />
      </section>
      {saved&&<div className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900"><p className="font-semibold">Qoralama: {saved.id} · {saved.status}</p>{saved.status==='pending_review'&&<button onClick={()=>void approveDraft()} disabled={reviewing} className="mt-2 rounded-lg bg-emerald-800 px-4 py-2 text-xs font-bold text-white disabled:opacity-50">{reviewing?'Tasdiqlanmoqda…':'Admin sifatida kontentni tasdiqlash'}</button>}{saved.status==='approved'&&<p className="mt-1 text-xs">Kontent admin tomonidan tasdiqlandi. Bu hali Instagram’ga nashr etmaydi va reklama yaratmaydi.</p>}</div>}
      <section className="mb-5 rounded-2xl border bg-white p-5">
        <div className="flex items-center justify-between"><h2 className="font-black">Kontent moderatsiyasi</h2><button onClick={()=>void loadDraftQueue()} className="text-xs font-bold text-fuchsia-800">Yangilash</button></div>
        {queueLoading?<p className="mt-3 text-sm text-slate-500">Navbat yuklanmoqda…</p>:!drafts.length?<p className="mt-3 text-sm text-slate-500">Hozircha qoralamalar yo‘q.</p>:<div className="mt-3 space-y-2">{drafts.map(draft=><div key={draft.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3">
          <div><p className="text-sm font-bold">{draft.listing?.title||draft.listing_id}</p><p className="text-xs text-slate-500">{draft.format} · {draft.status} · {new Date(draft.created_at).toLocaleString('uz-UZ')}</p><p className="text-xs">{draft.creative?.headline||''}</p>{draft.creative?.serviceType==='reels_target'&&<p className="mt-1 text-xs text-fuchsia-800">Target: {draft.creative?.targeting?.locationScope==='country'?'Butun O‘zbekiston':draft.creative?.targeting?.locationName||'Hudud ko‘rsatilmagan'} · 18+ · barcha jinslar · Instagram Feed / Stories / Reels</p>}{draft.renderedVideoUrl?<video src={draft.renderedVideoUrl} controls playsInline className="mt-2 max-h-48 rounded-lg bg-black" />:<p className="mt-2 rounded-lg bg-amber-50 p-2 text-xs font-semibold text-amber-800">MP4 fayli yuklanmagan yoki ochilmadi. To‘liq video kelmaguncha tasdiqlamang.</p>}</div>
          <div className="flex flex-wrap gap-2">{draft.status==='pending_review'&&<><button disabled={reviewing||!draft.mediaReady} title={!draft.mediaReady?'MP4 yuklanishi shart':''} onClick={()=>void reviewQueueDraft(draft.id,'approve')} className="rounded-lg bg-emerald-700 px-3 py-2 text-xs font-bold text-white disabled:opacity-50">Tasdiqlash</button><button disabled={reviewing} onClick={()=>void reviewQueueDraft(draft.id,'request_changes')} className="rounded-lg border px-3 py-2 text-xs font-bold disabled:opacity-50">Tuzatishga</button><button disabled={reviewing} onClick={()=>void reviewQueueDraft(draft.id,'reject')} className="rounded-lg border border-red-200 px-3 py-2 text-xs font-bold text-red-700 disabled:opacity-50">Rad etish</button></>}{draft.status==='approved'&&draft.format==='reel_storyboard'&&<button disabled={publishingId===draft.id} onClick={()=>void publishApprovedReel(draft.id)} className="rounded-lg bg-fuchsia-700 px-3 py-2 text-xs font-bold text-white disabled:opacity-50">{publishingId===draft.id?'Instagram’ga yuborilmoqda…':'@royal.houseuz profiliga nashr qilish'}</button>}{draft.creative?.instagramPublication?.status==='published'&&<span className="rounded-lg bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-800">Instagram’da joylangan</span>}</div>
        </div>)}</div>}
      </section>
      {listing&&<div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
        <section className="space-y-5">
          <div className="rounded-2xl border bg-white p-5">
            <h2 className="font-black">1. Instagram formatini tanlang</h2>
            <div className="mt-3 grid gap-2 sm:grid-cols-3">
              {([{id:'reel_storyboard',label:'Reels storyboard',detail:'9:16 · foto slaydlar'},{id:'story',label:'Stories',detail:'9:16 · bitta kreativ'},{id:'feed_portrait',label:'Feed',detail:'4:5 · portret'}] as const).map(item=><button key={item.id} onClick={()=>setFormat(item.id)} className={'rounded-xl border p-3 text-left '+(format===item.id?'border-fuchsia-500 bg-fuchsia-50':'border-slate-200')}><b className="block text-sm">{item.label}</b><span className="text-xs text-slate-500">{item.detail}</span></button>)}
            </div>
            <p className="mt-3 text-xs text-slate-500">Reels uchun tanlangan rasmlardan 1080×1920, H.264 MP4 video brauzerning WebCodecs imkoniyati orqali yaratiladi. Video faqat yuklab olinadi; Instagram’ga avtomatik joylanmaydi.</p>
            {!useExistingVideo&&<div className="mt-4 flex flex-wrap items-center gap-3">
              <button type="button" onClick={()=>void renderReel()} disabled={rendering||!selectedMedia.length} className="rounded-xl bg-fuchsia-700 px-4 py-2.5 text-sm font-bold text-white disabled:opacity-50">{rendering?`MP4 tayyorlanmoqda… ${renderProgress}%`:'Reels uchun MP4 yaratish'}</button>
              {mp4Url&&<a href={mp4Url} download={'royalhouse-reel-'+listingId+'.mp4'} className="rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-2.5 text-sm font-bold text-emerald-800">MP4 videoni yuklab olish</a>}
              {rendering&&<span className="text-xs text-slate-500">Brauzer oynasini yopmang.</span>}
            </div>}
            {useExistingVideo&&<p className="mt-3 text-xs text-slate-500">Tayyor videoobzor manbasi tanlangan. Rasmlardan yangi MP4 yaratish uchun yuqoridagi belgini olib tashlang.</p>}
          </div>
          {format==='reel_storyboard'&&<div className="rounded-2xl border bg-white p-5">
            <h2 className="font-black">2. Reels uchun manba videosi</h2>
            {data?.video?<div className="mt-3 grid gap-4 sm:grid-cols-[180px_1fr]">
              <video src={data.video.url} poster={data.video.thumbnailUrl||undefined} controls playsInline className="aspect-[9/16] w-full rounded-xl bg-black object-contain" />
              <div className="space-y-2 text-sm"><p className="font-bold text-emerald-700">E’londa tayyor videoobzor topildi</p><p className="text-slate-600">Tayyor videoobzor asosiy manba sifatida tanlandi.</p><label className="flex items-center gap-2 rounded-lg border p-3"><input type="checkbox" checked={useExistingVideo} onChange={e=>setUseExistingVideo(e.target.checked)} /><span className="font-semibold">Tayyor videoobzordan foydalanish</span></label><p className="text-xs text-slate-500">Belgini olib tashlasangiz, rasmlardan slayd-video yo‘li tanlanadi.</p></div>
            </div>:<div className="mt-3 rounded-xl bg-slate-50 p-4"><p className="font-semibold">Tayyor videoobzor topilmadi.</p><p className="mt-1 text-sm text-slate-600">Quyidagi rasmlardan 9:16 slayd-video tayyorlash tanlanadi.</p></div>}
          </div>}
          <div className="rounded-2xl border bg-white p-5">
            <h2 className="font-black">{format==='reel_storyboard'?'3. Slayd-video va muqova rasmlari':'2. E’lon rasmlarini tanlang'}</h2>
            <p className="mt-1 text-xs text-slate-500">8 tagacha rasm tanlash mumkin. Birinchi tanlangan rasm preview muqovasi bo‘ladi.</p>
            <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
              {data?.media.map(item=><button type="button" key={item.id} onClick={()=>toggleMedia(item.id)} className={'overflow-hidden rounded-xl border-2 text-left '+(selected.includes(item.id)?'border-fuchsia-600':'border-slate-200')}>
                <img src={item.url} alt="E’lon rasmi" className="aspect-square w-full object-cover" />
                <span className="block p-2 text-xs font-semibold">{selected.includes(item.id)?'✓ Tanlangan':'Tanlash'}</span>
              </button>)}
            </div>
            {!data?.media.length&&<p className="mt-3 text-sm text-amber-700">Ishonchli Supabase storage manzilida rasm topilmadi.</p>}
          </div>
          <div className="rounded-2xl border bg-white p-5">
            <h2 className="font-black">4. Matn va dizayn</h2>
            <label className="mt-3 block text-sm font-semibold">Rasm/Reels sarlavhasi
              <input value={headline} maxLength={90} onChange={e=>setHeadline(e.target.value)} className="mt-1 w-full rounded-lg border px-3 py-2" />
              <span className="text-xs text-slate-400">{headline.length}/90</span>
            </label>
            <label className="mt-3 block text-sm font-semibold">Instagram tavsifi
              <textarea value={caption} maxLength={2200} onChange={e=>setCaption(e.target.value)} rows={5} className="mt-1 w-full rounded-lg border px-3 py-2" />
              <span className="text-xs text-slate-400">{caption.length}/2200</span>
            </label>
            <label className="mt-3 block text-sm font-semibold">Tugma matni
              <input value={cta} maxLength={32} onChange={e=>setCta(e.target.value)} className="mt-1 w-full rounded-lg border px-3 py-2" />
            </label>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border bg-white p-5">
            <p className="max-w-xl text-xs text-slate-500">Saqlash reklama yaratmaydi. Qoralama admin moderatsiyasiga yuboriladi; tasdiqlash alohida amalga oshiriladi.</p>
            <button onClick={()=>void saveDraft()} disabled={saving||(!useExistingVideo&&!selected.length)||!headline.trim()} className="rounded-xl bg-slate-900 px-5 py-3 text-sm font-bold text-white disabled:opacity-50">{saving?'Saqlanmoqda…':'Qoralamani moderatsiyaga yuborish'}</button>
          </div>
        </section>
        <aside className="h-fit rounded-2xl border bg-white p-5">
          <h2 className="font-black">5. Instagram preview</h2>
          <p className="mt-1 text-xs text-slate-500">{format==='feed_portrait'?'Feed 4:5':format==='story'?'Stories 9:16':'Reels 9:16 storyboard'} · birinchi tanlangan rasm muqova</p>
          <div className={'relative mx-auto mt-4 w-full max-w-[280px] overflow-hidden rounded-2xl bg-slate-900 text-white '+ratioClass}>
            {format==='reel_storyboard'&&useExistingVideo&&data?.video?<video src={data.video.url} poster={data.video.thumbnailUrl||undefined} muted playsInline controls className="absolute inset-0 h-full w-full object-cover" />:selectedMedia[0]&&<img src={selectedMedia[0].url} alt="Kreativ preview" className="absolute inset-0 h-full w-full object-cover" />}
            <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/10 to-black/20" />
            <div className="absolute left-4 right-4 top-4"><span className="rounded bg-white/90 px-2 py-1 text-[10px] font-black tracking-widest text-slate-900">ROYALHOUSE</span></div>
            <div className="absolute bottom-5 left-4 right-4">
              <p className="text-xl font-black leading-tight drop-shadow">{headline||'E’lon sarlavhasi'}</p>
              <p className="mt-2 text-xs font-medium">{[listing.district,listing.city].filter(Boolean).join(' · ')}</p>
              <span className="mt-3 inline-block rounded-full bg-white px-4 py-2 text-xs font-bold text-slate-950">{cta||'Batafsil'}</span>
            </div>
          </div>
          <p className="mt-3 whitespace-pre-wrap text-xs text-slate-600">{caption}</p>
          <p className="mt-3 text-[11px] text-slate-400">RoyalHouse e’loni: {listing.title||listing.id}</p>
        </aside>
      </div>}
    </div>
  </main>
}
