'use client'

import Link from 'next/link'
import { useEffect, useMemo, useState } from 'react'
import { createClient } from '@/utils/supabase/client'
import { pickLocalized } from '@/lib/i18n'
import { useI18n } from '@/app/components/I18nProvider'

type Listing = { id:string; title:string|null; title_ru?:string|null; status:string; city:string|null; district:string|null; image_url?:string|null; is_promotable:boolean }
type Product = { code:string; name:string; name_ru:string|null; description:string|null; description_ru:string|null; price_uzs:number; duration_days:number; active:boolean }
type Service = 'reels'|'target'

export default function InstagramServicesPage(){
 const {lang,t}=useI18n(); const ru=lang==='ru'
 const [listings,setListings]=useState<Listing[]>([]); const [products,setProducts]=useState<Product[]>([])
 const [listingId,setListingId]=useState(''); const [service,setService]=useState<Service>('reels')
 const [loading,setLoading]=useState(true); const [error,setError]=useState('')
 const money=(v:number)=>new Intl.NumberFormat(ru?'ru-RU':'uz-UZ').format(Number(v)||0)+(ru?' сум':' so‘m')
 useEffect(()=>{let alive=true;(async()=>{
   try{
    const db=createClient(); const {data:{user}}=await db.auth.getUser()
    if(!user){window.location.href='/register?redirect='+encodeURIComponent('/account/monetization/instagram');return}
    const [listingResponse,productResponse]=await Promise.all([
      fetch('/api/monetization/listings',{cache:'no-store'}),
      db.from('monetization_products').select('code,name,name_ru,description,description_ru,price_uzs,duration_days,active').in('code',['instagram_listing_1d','instagram_listing_3d','instagram_listing_7d']).eq('active',true).order('duration_days')
    ])
    const listingData=await listingResponse.json().catch(()=>({}))
    if(!listingResponse.ok)throw new Error(listingData.error||(ru?'Не удалось загрузить объявления':'E’lonlarni yuklab bo‘lmadi'))
    if(alive){setListings(Array.isArray(listingData.listings)?listingData.listings:[]);setProducts((productResponse.data||[]) as Product[])}
   }catch(e){if(alive)setError(e instanceof Error?e.message:'Xatolik')}
   finally{if(alive)setLoading(false)}
  })();return()=>{alive=false}},[ru])
 const eligible=useMemo(()=>listings.filter(x=>x.is_promotable&&x.status==='active'),[listings])
 const selected=eligible.find(x=>x.id===listingId)
 const checkout=(code:string)=>'/account/monetization/checkout?'+new URLSearchParams({product:code,listingId}).toString()
 return <main className="min-h-screen bg-slate-50 px-4 py-8 text-slate-950"><div className="mx-auto max-w-5xl">
  <Link href="/account/monetization" className="text-sm font-bold text-emerald-700">← {ru?'Монетизация':'Monetizatsiya'}</Link>
  <header className="mt-4 overflow-hidden rounded-[2rem] bg-gradient-to-br from-slate-950 via-slate-900 to-fuchsia-950 p-7 text-white sm:p-9"><span className="text-xs font-black uppercase tracking-[0.2em] text-pink-300">ROYALHOUSE INSTAGRAM</span><h1 className="mt-3 text-3xl font-black">{ru?'Продвижение вашего объявления':'E’loningizni Instagram’da targ‘ib qiling'}</h1><p className="mt-3 max-w-2xl text-sm leading-6 text-slate-300">{ru?'Выберите объявление и формат. Контент проходит проверку до публикации.':'E’loningizni va xizmat turini tanlang. Kontent joylashtirishdan oldin tekshiruvdan o‘tadi.'}</p></header>
  {error&&<div className="mt-5 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error}</div>}
  {loading?<div className="mt-6 rounded-2xl bg-white p-8 text-center text-slate-500">{t('loading')}</div>:<>
   <section className="mt-6 rounded-2xl border bg-white p-5"><h2 className="text-lg font-black">{ru?'1. Выберите объявление':'1. E’lonni tanlang'}</h2>{eligible.length===0?<div className="mt-3 rounded-xl bg-amber-50 p-4 text-sm text-amber-900">{ru?'Нет активных объявлений, доступных для продвижения. Сначала опубликуйте объявление и пройдите модерацию.':'Reklama qilish mumkin bo‘lgan faol e’lon topilmadi. Avval e’lonni joylashtirib, moderatsiyadan o‘tkazing.'}</div>:<div className="mt-4 grid gap-3 sm:grid-cols-2">{eligible.map(item=><button type="button" key={item.id} onClick={()=>setListingId(item.id)} className={'rounded-xl border p-4 text-left transition '+(listingId===item.id?'border-pink-500 bg-pink-50 ring-2 ring-pink-100':'border-slate-200 hover:border-pink-200')}><span className="text-xs font-bold text-slate-400">{item.city||''}{item.district?' · '+item.district:''}</span><b className="mt-1 block">{ru?item.title_ru||item.title||'Объявление':item.title||'E’lon'}</b><span className="mt-2 block text-xs text-emerald-700">{ru?'Активно':'Faol'} · {ru?'Можно продвигать':'Reklama qilish mumkin'}</span></button>)}</div>}</section>
   <section className="mt-5 rounded-2xl border bg-white p-5"><h2 className="text-lg font-black">{ru?'2. Выберите услугу':'2. Xizmat turini tanlang'}</h2><div className="mt-4 grid gap-3 sm:grid-cols-2">
    <button type="button" onClick={()=>setService('reels')} className={'rounded-2xl border p-5 text-left '+(service==='reels'?'border-pink-500 bg-pink-50 ring-2 ring-pink-100':'border-slate-200')}><span className="text-3xl">🎬</span><b className="mt-3 block text-lg">Oddiy Reels</b><p className="mt-2 text-sm leading-6 text-slate-500">{ru?'Подготовка и публикация Reels на официальной странице RoyalHouse без платного таргетинга.':'E’loningizdan Reels tayyorlash va RoyalHouse rasmiy Instagram sahifasida targetingsiz joylashtirish.'}</p><span className="mt-3 inline-flex rounded-full bg-amber-100 px-3 py-1 text-xs font-bold text-amber-900">{ru?'Скоро':'Tez kunda'}</span></button>
    <button type="button" onClick={()=>setService('target')} className={'rounded-2xl border p-5 text-left '+(service==='target'?'border-fuchsia-500 bg-fuchsia-50 ring-2 ring-fuchsia-100':'border-slate-200')}><span className="text-3xl">🎯</span><b className="mt-3 block text-lg">Reels + Target</b><p className="mt-2 text-sm leading-6 text-slate-500">{ru?'Reels, выбор аудитории и рекламная кампания с бюджетом и сроком.':'Reels, maqsadli auditoriya va muddat/budjet asosida pullik reklama kampaniyasi.'}</p><span className="mt-3 inline-flex rounded-full bg-emerald-100 px-3 py-1 text-xs font-bold text-emerald-900">{ru?'Доступные пакеты':'Mavjud tariflar'}</span></button>
   </div></section>
   {service==='target'&&<section className="mt-5 rounded-2xl border bg-white p-5"><h2 className="text-lg font-black">{ru?'3. Выберите срок рекламы':'3. Reklama muddatini tanlang'}</h2>{!listingId&&<p className="mt-3 text-sm text-amber-800">{ru?'Сначала выберите объявление выше.':'Avval yuqoridan e’lonni tanlang.'}</p>}{products.length===0&&<p className="mt-3 rounded-xl bg-amber-50 p-4 text-sm text-amber-900">{ru?'Пакеты пока не активированы администратором.':'Tariflar admin tomonidan hali faollashtirilmagan.'}</p>}<div className="mt-4 grid gap-3 md:grid-cols-3">{products.map(p=><article key={p.code} className="rounded-xl border border-fuchsia-100 p-4"><b>{pickLocalized(lang,p.name,p.name_ru)}</b><p className="mt-2 text-sm text-slate-500">{pickLocalized(lang,p.description,p.description_ru)}</p><b className="mt-4 block text-xl">{money(p.price_uzs)}</b><span className="text-xs text-slate-400">{p.duration_days} {ru?'дн.':'kun'}</span><Link aria-disabled={!listingId} href={listingId?checkout(p.code):'#'} onClick={e=>{if(!listingId)e.preventDefault()}} className={'mt-4 block rounded-xl px-4 py-3 text-center text-sm font-black text-white '+(listingId?'bg-fuchsia-600 hover:bg-fuchsia-700':'bg-slate-300 pointer-events-none')}>{ru?'Продолжить к оплате →':'To‘lovga o‘tish →'}</Link></article>)}</div></section>}
   <section className="mt-5 rounded-2xl border border-slate-200 bg-slate-100 p-5"><h2 className="font-black">{ru?'Что произойдёт после заказа':'Buyurtmadan keyin nima bo‘ladi?'}</h2><ol className="mt-3 list-inside list-decimal space-y-2 text-sm leading-6 text-slate-600"><li>{ru?'Проверка объявления и рекламного материала модератором.':'E’lon va reklama kontenti moderator tomonidan tekshiriladi.'}</li><li>{ru?'После подтверждения оплаты заказ попадёт в очередь на подготовку.':'To‘lov tasdiqlangach, buyurtma tayyorlash navbatiga tushadi.'}</li><li>{ru?'Кампания не запускается до проверки Meta и подтверждения администратором.':'Meta sozlamalari tekshirilmaguncha va admin tasdiqlamaguncha kampaniya ishga tushmaydi.'}</li></ol></section>
  </>}
 </div></main>
}
