import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Activity, ArrowRight, ChevronLeft, ChevronRight, Compass, Flame, Menu, Pause, Play, Search, X } from 'lucide-react'
import { MARKET_CATEGORIES } from '../shared/market-categories.js'
import BrandMark from './BrandMark.jsx'
import { categoryIcons } from './categoryIcons.jsx'
import { RelatedNews } from './NewsSpotlight.jsx'
import './market-home.css'

const marketLink = id => '/dashboard.html?market=' + encodeURIComponent(id) + '#/markets'
const money = kobo => '₦' + (Number(kobo) / 100).toLocaleString('en-NG', { maximumFractionDigits: 0 })
const shortTime = time => new Date(time).toLocaleString('en-NG', { month:'short', day:'numeric', hour:'numeric', minute:'2-digit' })
function outcomes(market) {
  return market.market_type === 'CUSTOM'
    ? market.options.map(o => ({ key:o.id, label:o.label, amount:Number(o.total_kobo) }))
    : [{ key:'true', label:'True', amount:Number(market.true_kobo) }, { key:'false', label:'False', amount:Number(market.total_kobo)-Number(market.true_kobo) }]
}
function useDiscovery() {
  const [data,setData] = useState({ markets:[], activity:[], loading:true, error:false })
  useEffect(() => {
    let active = true, timer, tag, inFlight = false, failures = 0
    const controller = new AbortController()
    async function refresh() {
      if (!active || document.hidden || inFlight) return
      inFlight = true
      try {
        const response = await fetch('/api/discover/snapshot', { signal:controller.signal, cache:'no-store',
          headers:tag ? { 'If-None-Match':tag } : {} })
        if (response.status !== 304) {
          if (!response.ok) throw Error('Discovery unavailable')
          const snapshot = await response.json()
          tag = response.headers.get('ETag')
          if (active) setData({ ...snapshot, loading:false, error:false })
        } else if (active && failures) {
          setData(old => ({ ...old, error:false }))
        }
        failures = 0
      } catch {
        failures++
        if (active) setData(old => ({ ...old, loading:false, error:true }))
      } finally {
        inFlight = false
        if (active) {
          clearTimeout(timer)
          timer = setTimeout(refresh, Math.min(60000, 15000 * 2 ** Math.min(failures, 2)))
        }
      }
    }
    const resume = () => {
      clearTimeout(timer)
      if (!document.hidden) void refresh()
    }
    void refresh()
    document.addEventListener('visibilitychange', resume)
    window.addEventListener('online', resume)
    return () => {
      active = false; controller.abort(); clearTimeout(timer)
      document.removeEventListener('visibilitychange', resume)
      window.removeEventListener('online', resume)
    }
  }, [])
  return data
}
function TrendChart({ market, outcome }) {
  const [history,setHistory] = useState(null)
  useEffect(() => {
    if (!market) return
    let active = true
    const controller = new AbortController()
    setHistory(null)
    async function load() {
      try {
        const r = await fetch('/api/discover/markets/'+market.id+'/history', { signal:controller.signal })
        if (!r.ok) throw Error()
        const data = await r.json()
        if (active) setHistory(data.history)
      } catch { if (active) setHistory(false) }
    }
    void load()
    const timer = setInterval(load,15000)
    return () => { active = false; controller.abort(); clearInterval(timer) }
  }, [market?.id])
  if (!market || !outcome) return null
  const actual = Boolean(history && history.length)
  const values = actual ? history.map(p => p.shares[outcome.key] || 0) : [20,24,22,32,29,42,46,39,55,58,53,66,61,64,60,72,68,75]
  const start = actual ? new Date(history[0].time).getTime() : 0
  const duration = actual ? new Date(history.at(-1).time).getTime() - start : 0
  const points = values.map((v,i) => [
    8 + (actual && duration ? (new Date(history[i].time).getTime()-start)/duration : i/Math.max(1,values.length-1)) * 384,
    150 - v * 1.3,
  ])
  let path = 'M '+points[0][0]+' '+points[0][1]
  for (let i=1;i<points.length;i++) {
    const [x,y] = points[i], [px,py] = points[i-1], mid = (px+x)/2
    path += ' C '+mid+' '+py+' '+mid+' '+y+' '+x+' '+y
  }
  const last = points[points.length-1]
  return <div className="mh-chart">
    <div className="mh-chart-heading"><span>{outcome.label}</span><strong>{actual ? Math.round(values.at(-1))+'%' : '—'}</strong></div>
    <div className="mh-chart-label">{history === null ? 'Loading trend…' : history === false ? 'Trend temporarily unavailable' : actual ? 'Share of demo stakes' : 'Illustrative trend · No demo predictions yet'}</div>
    {history !== false && <><div className="mh-plot">
      <svg viewBox="0 0 400 160" preserveAspectRatio="none" role="img" aria-label={actual ? 'Historical share of demo stakes for '+outcome.label : 'Illustrative trend, no prediction data'}>
        <defs><linearGradient id="mh-area" x1="0" x2="0" y1="0" y2="1"><stop stopColor="#54d9ce" stopOpacity=".25"/><stop offset="1" stopColor="#54d9ce" stopOpacity="0"/></linearGradient></defs>
        {[20,52.5,85,117.5,150].map(y => <line key={y} x1="0" x2="400" y1={y} y2={y} stroke="#39434b" strokeDasharray="2 5"/>)}
        {values.length>1 && <path d={path+' L '+last[0]+' 150 L 8 150 Z'} fill="url(#mh-area)"/>}
        <path d={path} fill="none" stroke="#54d9ce" strokeWidth="2.5" vectorEffect="non-scaling-stroke"/>
        <circle cx={last[0]} cy={last[1]} r="3.5" fill="#54d9ce"/>
      </svg>
      <div className="mh-axis">{[100,75,50,25,0].map(n=><span key={n}>{n}%</span>)}</div>
    </div>
    <div className="mh-chart-foot">{actual ? <><span>{shortTime(history[0].time)}</span><span>{shortTime(history.at(-1).time)}</span></> : <><span>Preview</span><span>Time →</span></>}</div></>}
  </div>
}
export default function MarketHome() {
  const { markets, activity, loading, error } = useDiscovery()
  const [category,setCategory] = useState('Trending'), [query,setQuery] = useState('')
  const [selected,setSelected] = useState(null), [outcomeKey,setOutcomeKey] = useState(null)
  const [playing,setPlaying] = useState(true), [paused,setPaused] = useState(false)
  const [activityIndex,setActivityIndex] = useState(0), [menu,setMenu] = useState(false)
  const [reduced,setReduced] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches)
  const search = useRef(null)
  useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)')
    const change = () => setReduced(media.matches)
    const key = e => {
      if (e.key === '/' && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || '')) { e.preventDefault(); search.current?.focus() }
      if (e.key === 'Escape') { setMenu(false); search.current?.blur() }
    }
    media.addEventListener('change',change); window.addEventListener('keydown',key)
    return () => { media.removeEventListener('change',change); window.removeEventListener('keydown',key) }
  }, [])
  const filtered = useMemo(() => markets.filter(m => (['Trending','New','Live activity'].includes(category) || m.category===category)
    && (!query.trim() || [m.title,m.category,...outcomes(m).map(o=>o.label)].join(' ').toLowerCase().includes(query.trim().toLowerCase()))
    && (category!=='Live activity' || m.participants>0))
    .sort((a,b)=>category==='New' ? new Date(b.created_at)-new Date(a.created_at) : 0), [markets,category,query])
  const featured = filtered.slice(0,5)
  const market = filtered.find(m=>m.id===selected) || filtered[0]
  const choices = market ? outcomes(market) : []
  const outcome = choices.find(o=>o.key===outcomeKey) || choices.reduce((best,o)=>!best || o.amount>best.amount ? o : best,null)
  const items = activity.length ? activity : markets.map(m=>({ market_id:m.id, title:m.title, category:m.category }))
  const currentActivity = items[activityIndex % Math.max(1,items.length)]
  useEffect(() => {
    if (!playing || paused || reduced) return
    const timer = setInterval(() => {
      if (filtered.length>1) {
        const index = featured.findIndex(m=>m.id===market?.id)
        setSelected(featured[(index+1)%featured.length].id); setOutcomeKey(null)
      }
      if (items.length>1) setActivityIndex(i=>(i+1)%items.length)
    }, 9000)
    return () => clearInterval(timer)
  }, [playing,paused,reduced,filtered,market?.id,items.length])
  function selectMarket(id) { setSelected(id); setOutcomeKey(null) }
  function chooseCategory(c) { setCategory(c); setSelected(null); setOutcomeKey(null) }
  function step(direction) {
    if (!filtered.length) return
    const index = featured.findIndex(m=>m.id===market?.id)
    selectMarket(featured[(index+direction+featured.length)%featured.length].id)
  }
  const topics = [...MARKET_CATEGORIES].sort((a,b)=>markets.filter(m=>m.category===b).reduce((s,m)=>s+m.participants,0)-markets.filter(m=>m.category===a).reduce((s,m)=>s+m.participants,0)
    || markets.filter(m=>m.category===b).length-markets.filter(m=>m.category===a).length).slice(0,5)
  return <div className="market-home">
    <a className="skip-link" href="#main-markets">Skip to markets</a>
    <header className="mh-header">
      <div className="mh-top">
        <a className="mh-brand" href="/index.html"><BrandMark/><span>Kawfee Odds</span></a>
        <span className="mh-divider"/><span className="mh-product">Predict</span>
        <label className="mh-search"><Search size={20}/><input ref={search} value={query} onChange={e=>{setQuery(e.target.value);setSelected(null);setCategory('Trending')}} placeholder="Search prediction markets" aria-label="Search prediction markets"/>{query?<button onClick={()=>setQuery('')} aria-label="Clear search"><X size={16}/></button>:<kbd>/</kbd>}</label>
        <div className="mh-actions"><a className="mh-how" href="/how-it-works.html"><Compass size={17}/> How it works</a><a className="mh-login" href="/login.html">Log in</a><a className="mh-signup" href="/signup.html">Sign up</a>
          <button className="mh-menu-button" onClick={()=>setMenu(!menu)} aria-expanded={menu} aria-label="More links">{menu?<X size={21}/>:<Menu size={21}/>}</button></div>
          {menu && <nav className="mh-menu"><a href="/news.html">Live news</a><a href="/about.html">About</a><a href="/how-it-works.html">How it works</a><a href="/rules.html">Market rules</a><a href="/responsible-play.html">Responsible play</a><a href="/help.html">Help & support</a><a href="/terms.html">Terms</a><a href="/privacy.html">Privacy</a></nav>}
      </div>
      <nav className="mh-nav" aria-label="Market categories">{['Trending','New','Live activity',...MARKET_CATEGORIES].map(c=><button key={c} className={category===c?'active':''} aria-pressed={category===c} onClick={()=>chooseCategory(c)}>{c==='Live activity' && <span className="mh-live-dot"/>}{c}</button>)}</nav>
    </header>
    <section className="mh-content" id="main-markets" onMouseEnter={()=>setPaused(true)} onMouseLeave={()=>setPaused(false)} onFocus={()=>setPaused(true)} onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget))setPaused(false)}}>
      <div className="mh-spotlight">
        <div className="mh-panel-title"><span className="mh-title-icon"><Activity size={23}/></span><div><div className="mh-eyebrow">KAWFEE ODDS · DEMO MARKETS</div><h1>{category==='Trending'?'Market spotlight':category}</h1></div></div>
        {error && markets.length>0 && <p className="mh-chart-label" role="status">Updates are delayed. Retrying automatically.</p>}
        {loading?<p className="mh-empty">Loading markets…</p>:error && !markets.length?<p className="mh-empty" role="status">Market updates are temporarily unavailable. Retrying automatically.</p>:!market?<p className="mh-empty">No matching markets yet. Try another category or search.</p>:
          <div className="mh-spot-grid">
            <div className="mh-market-list">{featured.map(m=>{
              const Icon=categoryIcons[m.category] || Compass
              return <button key={m.id} className={m.id===market.id?'selected':''} onClick={()=>selectMarket(m.id)} aria-pressed={m.id===market.id}>
                <span className="mh-market-icon"><Icon size={21}/></span><span className="mh-market-name"><strong>{m.title.replace(/^Example · /,'')}</strong><small>{m.category} · {m.participants} predictions</small></span>
              </button>
            })}</div>
            <div className="mh-detail" key={market.id}>
              <div className="mh-detail-top"><span>{market.is_example ? 'Example market' : 'Selected market'}</span><a href={marketLink(market.id)}>View market <ArrowRight size={15}/></a></div>
              <h2>{market.title.replace(/^Example · /,'')}</h2>
              <div className="mh-outcomes">{choices.map(o=><button key={o.key} aria-pressed={outcome?.key===o.key} onClick={()=>setOutcomeKey(o.key)}>{o.label}</button>)}</div>
              <TrendChart market={market} outcome={outcome}/>
              <div className="mh-detail-foot"><span>{money(market.total_kobo)} demo stakes</span><span>{market.participants} predictions</span></div>
              <RelatedNews category={market.category}/>
            </div>
          </div>}
        <div className="mh-controls"><span>Explore featured markets</span><div><button onClick={()=>step(-1)} aria-label="Previous market" disabled={filtered.length<2}><ChevronLeft size={17}/></button><button onClick={()=>step(1)} aria-label="Next market" disabled={filtered.length<2}><ChevronRight size={17}/></button><button onClick={()=>setPlaying(!playing)} aria-label={playing?'Pause sliding updates':'Play sliding updates'}>{playing?<Pause size={16}/>:<Play size={16}/>}</button></div></div>
      </div>
      <aside className="mh-sidebar">
        <div className="mh-update"><div className="mh-update-head"><span><span className="mh-live-dot"/> {activity.length?'Demo activity':'Market updates'}</span><Activity size={18}/></div>
          {currentActivity?<div className="mh-slide" key={currentActivity.market_id+'-'+activityIndex}>
            <small>{activity.length?'DEMO ACTIVITY':'MARKET SPOTLIGHT'}</small>
            <a href={marketLink(currentActivity.market_id)}>{currentActivity.title.replace(/^Example · /,'')}</a>
            <p>{activity.length?currentActivity.outcome+' · '+currentActivity.predictions+' prediction'+(currentActivity.predictions===1?'':'s')+' · '+money(currentActivity.stake_kobo)+' · '+shortTime(currentActivity.created_at):currentActivity.category+' · Explore outcomes'}</p>
          </div>:<p className="mh-empty">Updates will appear when markets are available.</p>}
          <div className="mh-update-controls"><button onClick={()=>setActivityIndex(i=>(i-1+Math.max(1,items.length))%Math.max(1,items.length))} aria-label="Previous update"><ChevronLeft size={16}/></button><span>{items.length?activityIndex%items.length+1:0} / {items.length}</span><button onClick={()=>setActivityIndex(i=>(i+1)%Math.max(1,items.length))} aria-label="Next update"><ChevronRight size={16}/></button></div>
        </div>
        <div className="mh-intro"><div className="mh-eyebrow">WELCOME TO KAWFEE ODDS</div><h2>Explore the possibilities.</h2><p>Compare outcomes, make a ₦1,000 prediction and follow the result. Start with demo credits.</p><a href="/how-it-works.html">How it works <ArrowRight size={16}/></a></div>
        <div className="mh-topics"><h2><Flame size={20}/> Popular topics</h2>{topics.map((c,i)=><button key={c} onClick={()=>chooseCategory(c)}><span>{i+1}</span><strong>{c}</strong><ChevronRight size={16}/></button>)}</div>
      </aside>
    </section>
  </div>
}
