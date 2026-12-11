'use client'

import Link from 'next/link'
import { useEffect, useMemo, useState } from 'react'

type Config = { daily_budget_usd: number|string; fx_rate_uzs:number|string; markup_multiplier:number|string; rounding_step_uzs:number|string; sales_enabled:boolean; updated_at:string }
type Product = { code:string; name:string; price_uzs:number|string; duration_days:number; active:boolean }

const money=(value:number)=>new Intl.NumberFormat('uz-UZ',{maximumFractionDigits:0}).format(value)+' so‘m'

export default function InstagramPricingPage(){
  const [config,setConfig]=useState<Config|null>(null)
  const [products,setProducts]=useState<Product[]>([])
  const [salesEnabled,setSalesEnabled]=useState(false)
  const [draft,setDraft]=useState({dailyBudgetUsd:'2.50',fxRateUzs:'12101.96',markupMultiplier:'3',roundingStepUzs:'1000'})
  const [loading,setLoading]=useState(true)
  const [saving,setSaving]=useState(false)
  const [error,setError]=useState('')
  const [notice,setNotice]=useState('')

  async function load(){
    setLoading(true);setError('')
    try{
      const response=await fetch('/api/admin/instagram-pricing',{cache:'no-store'})
      const data=await response.json().catch(()=>({}))
      if(response.status===401||response.status===403){window.location.href='/admin';return}
      if(!response.ok)throw new Error(data.error||'Sozlamalar yuklanmadi')
      setConfig(data.config);setProducts(data.products||[]);setSalesEnabled(Boolean(data.config?.sales_enabled))
      if(data.config)setDraft({
        dailyBudgetUsd:String(data.config.daily_budget_usd),
        fxRateUzs:String(data.config.fx_rate_uzs),
        markupMultiplier:String(data.config.markup_multiplier),
        roundingStepUzs:String(data.config.rounding_step_uzs),
      })
    }catch(e){setError(e instanceof Error?e.message:'Xatolik')}finally{setLoading(false)}
  }
  useEffect(()=>{void load()},[])

  const preview=useMemo(()=>{
    const d=Number(draft.dailyBudgetUsd),fx=Number(draft.fxRateUzs),m=Number(draft.markupMultiplier),step=Number(draft.roundingStepUzs)
    if(![d,fx,m,step].every(Number.isFinite)||d<2.5||fx<=0||m<1||step<=0)return []
    return [1,3,7].map(days=>({days,price:Math.ceil((d*days*fx*m)/step)*step,media:d*days*fx}))
  },[draft])

  async function save(){
    setSaving(true);setError('');setNotice('')
    try{
      const response=await fetch('/api/admin/instagram-pricing',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({
        dailyBudgetUsd:Number(draft.dailyBudgetUsd),fxRateUzs:Number(draft.fxRateUzs),
        markupMultiplier:Number(draft.markupMultiplier),roundingStepUzs:Number(draft.roundingStepUzs),salesEnabled
      })})
      const data=await response.json().catch(()=>({}))
      if(!response.ok)throw new Error(data.error||'Saqlanmadi')
      setNotice(salesEnabled?'Instagram paketlari faollashtirildi.':'Instagram tariflari saqlandi; paketlar sotuvdan yopildi.')
      await load()
    }catch(e){setError(e instanceof Error?e.message:'Saqlashda xatolik')}finally{setSaving(false)}
  }

  return <main className="min-h-screen bg-slate-50 text-slate-950">
    <header className="border-b bg-white"><div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-4"><Link href="/admin/monetization-pricing" className="text-sm font-bold text-emerald-700">← Tariflar</Link><h1 className="text-lg font-black">Instagram reklama narxlari</h1></div></header>
    <div className="mx-auto max-w-5xl space-y-5 px-4 py-7">
      <section className="rounded-3xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-900">
        <b>Sotuv hozircha yopiq.</b> Bu bo‘lim 1/3/7 kunlik narxlarni hisoblaydi. Meta kampaniyani yaratish, jadval bo‘yicha yoqish/o‘chirish va to‘lovdan keyingi bajarish jarayoni tugamaguncha paketlar mijozlarga faollashtirilmaydi.
      </section>
      {error&&<div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error}</div>}
      {notice&&<div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800">{notice}</div>}
      {loading?<div className="rounded-2xl bg-white p-8 text-center text-slate-500">Yuklanmoqda…</div>:<>
        <section className="rounded-3xl bg-white p-6 shadow-sm">
          <h2 className="text-xl font-black">Narx hisoblash sozlamalari</h2>
          <p className="mt-1 text-sm text-slate-500">Media budjeti × kun × USD/UZS kursi × ustama; natija belgilangan qadam bo‘yicha yuqoriga yaxlitlanadi.</p>
          <div className="mt-5 grid gap-4 sm:grid-cols-2">
            <label className="text-sm font-bold">Kunlik Meta budjeti (USD)<input type="number" min="2.5" step="0.5" value={draft.dailyBudgetUsd} onChange={e=>setDraft(v=>({...v,dailyBudgetUsd:e.target.value}))} className="mt-1 w-full rounded-xl border p-3"/></label>
            <label className="text-sm font-bold">USD/UZS kursi<input type="number" min="1" step="0.01" value={draft.fxRateUzs} onChange={e=>setDraft(v=>({...v,fxRateUzs:e.target.value}))} className="mt-1 w-full rounded-xl border p-3"/></label>
            <label className="text-sm font-bold">RoyalHouse ustamasi (×)<input type="number" min="1" max="20" step="0.1" value={draft.markupMultiplier} onChange={e=>setDraft(v=>({...v,markupMultiplier:e.target.value}))} className="mt-1 w-full rounded-xl border p-3"/></label>
            <label className="text-sm font-bold">Yaxlitlash qadami (UZS)<input type="number" min="1" step="1000" value={draft.roundingStepUzs} onChange={e=>setDraft(v=>({...v,roundingStepUzs:e.target.value}))} className="mt-1 w-full rounded-xl border p-3"/></label>
          </div>
          <div className="mt-6 overflow-x-auto"><table className="w-full text-left text-sm"><thead className="border-b text-xs text-slate-500"><tr><th className="py-3">Paket</th><th className="py-3">Meta media xarajati</th><th className="py-3">Mijoz narxi (3× qoida)</th></tr></thead><tbody>{preview.map(row=><tr key={row.days} className="border-b"><td className="py-3 font-bold">{row.days} kun</td><td className="py-3">{money(row.media)}</td><td className="py-3 font-black text-emerald-700">{money(row.price)}</td></tr>)}</tbody></table></div>
          <label className="mt-5 flex items-start gap-3 rounded-xl border p-4 text-sm"><input type="checkbox" checked={salesEnabled} onChange={e=>setSalesEnabled(e.target.checked)} className="mt-1"/><span><b>Instagram paketlarini sotuvga chiqarish</b><span className="mt-1 block text-xs text-slate-500">Faqat META_ADS_LIVE_ENABLED, META_ADS_SCHEDULER_ENABLED, META_ADS_BILLING_VERIFIED va Meta aktivlari serverda tasdiqlangan bo‘lsa saqlanadi.</span></span></label>
          <button onClick={()=>void save()} disabled={saving||preview.length!==3} className="mt-5 rounded-xl bg-slate-950 px-5 py-3 text-sm font-bold text-white disabled:opacity-50">{saving?'Saqlanmoqda…':'Hisoblash va saqlash'}</button>
        </section>
        <section className="rounded-3xl bg-white p-6 shadow-sm"><h2 className="text-xl font-black">Katalogdagi paketlar</h2><div className="mt-4 space-y-3">{products.map(p=><div key={p.code} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border p-4"><div><b>{p.name}</b><p className="text-xs text-slate-500">{p.code} · {p.duration_days} kun</p></div><div className="text-right"><b>{money(Number(p.price_uzs))}</b><p className="text-xs text-amber-700">{p.active?'Faol':'Sotuv yopiq'}</p></div></div>)}</div></section>
      </>}
    </div>
  </main>
}
