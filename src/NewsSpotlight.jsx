import React, { useEffect, useState } from 'react'
import { ExternalLink, Newspaper, RefreshCw } from 'lucide-react'
import { NEWS_TOPICS, newsTopicForCategory } from '../shared/news-topics.js'
import './news-spotlight.css'

const timeLabel = value => value ? new Date(value).toLocaleString('en-NG', { dateStyle:'medium', timeStyle:'short' }) : 'Time unavailable'
async function newsRequest(path, options = {}) {
  const response = await fetch('/api/news'+path, { credentials:'same-origin', ...options,
    headers:{ 'Content-Type':'application/json', ...options.headers } })
  const data = await response.json().catch(()=>({}))
  if (!response.ok) throw Error(data.error || 'News updates are unavailable.')
  return data
}
let relatedCache = null, relatedPending = null
async function relatedSnapshot() {
  if (relatedCache && relatedCache.until>Date.now()) return relatedCache.items
  if (!relatedPending) relatedPending = newsRequest('').then(data=>{
    relatedCache = { items:data.items, until:Date.now()+45000 }
    return data.items
  }).finally(()=>{relatedPending=null})
  return relatedPending
}
export function RelatedNews({ category, collapsible = false }) {
  const topic = newsTopicForCategory(category)
  const [open,setOpen] = useState(!collapsible), [items,setItems] = useState([])
  useEffect(()=>{
    if (!open) return
    let active=true
    async function refresh() {
      if (document.hidden) return
      try { const data=await relatedSnapshot(); if(active) setItems(data.filter(i=>i.topic===topic).slice(0,2)) }
      catch { if(active) setItems([]) }
    }
    void refresh()
    const timer=setInterval(refresh,60000)
    return ()=>{active=false;clearInterval(timer)}
  },[topic,open])
  const content = <div className="related-news-content">
    {items.map(i=><a key={i.id} href={i.url} target="_blank" rel="noopener noreferrer">{i.title} <ExternalLink size={12}/><small>{i.source}</small></a>)}
    <a href={'/news.html?topic='+encodeURIComponent(topic)}>View {topic.toLowerCase()} news <ExternalLink size={12}/></a>
  </div>
  return collapsible ? <details className="related-news" onToggle={e=>setOpen(e.currentTarget.open)}>
    <summary>Related {topic.toLowerCase()} news</summary>{content}</details>
    : <div className="related-news"><strong>Related {topic.toLowerCase()} news</strong>{content}</div>
}
function Editor({ onUpdate, member = false }) {
  const [error,setError] = useState(''), [busy,setBusy] = useState(false)
  async function publish(e) {
    e.preventDefault()
    const fields = Object.fromEntries(new FormData(e.currentTarget))
    const form = e.currentTarget
    const { adminKey, ...body } = fields
    setBusy(true); setError('')
    try {
      await newsRequest(member?'/submit':'/', { method:'POST', headers:member?{}:{ 'X-Prediction-Admin-Key':adminKey }, body:JSON.stringify(body) })
      form.reset(); await onUpdate()
    } catch(err) { setError(err.message) } finally { setBusy(false) }
  }
  return <details className="news-editor"><summary>{member?'Submit a news update':'Publish an editorial update'}</summary>
    {member && <p className="news-status">Submissions are reviewed before appearing in both account modes.</p>}
    <form onSubmit={publish}>
      <label>Topic<select name="topic">{NEWS_TOPICS.map(t=><option key={t}>{t}</option>)}</select></label>
      <label>Headline<input name="title" minLength={8} maxLength={180} required/></label>
      <label>Original summary<textarea name="summary" minLength={10} maxLength={500} required/></label>
      <label>Source link (HTTPS)<input name="sourceUrl" type="url" placeholder="https://…" required/></label>
      {!member && <label>Administrator key<input name="adminKey" type="password" minLength={32} autoComplete="off" required/></label>}
      {error && <p role="alert">{error}</p>}
      <button disabled={busy}>{member?'Submit for review':'Publish to both account modes'}</button>
    </form>
  </details>
}
function ReviewQueue({ onUpdate }) {
  const [key,setKey] = useState(''), [items,setItems] = useState(null), [error,setError] = useState('')
  async function load(e) {
    e?.preventDefault()
    try { const result=await newsRequest('/review',{headers:{'X-Prediction-Admin-Key':key}}); setItems(result.updates); setError('') }
    catch(err) { setError(err.message) }
  }
  async function decide(id, approve) {
    if (!window.confirm(approve?'Publish this update in both account modes?':'Withdraw this submission?')) return
    try {
      await newsRequest('/'+id+(approve?'/approve':'/withdraw'),{method:'PATCH',headers:{'X-Prediction-Admin-Key':key},body:'{}'})
      await load(); await onUpdate()
    } catch(err) { setError(err.message) }
  }
  return <details className="news-editor"><summary>Review member submissions</summary><form onSubmit={load}>
    <label>Administrator key<input type="password" autoComplete="off" value={key} onChange={e=>{setKey(e.target.value);setItems(null)}} minLength={32} required/></label>
    <button>Load submissions</button></form>
    {error && <p role="alert">{error}</p>}
    {items?.length===0 && <p className="news-status">No submissions awaiting review.</p>}
    {items?.map(item=><article className="news-card" key={item.id}><small>{item.topic}</small><strong>{item.title}</strong>
      <p>{item.summary}</p><a href={item.source_url} target="_blank" rel="noopener noreferrer">Review source <ExternalLink size={14}/></a>
      <div><button onClick={()=>void decide(item.id,true)}>Approve</button> <button onClick={()=>void decide(item.id,false)}>Withdraw</button></div>
    </article>)}
  </details>
}
function MySubmissions({ revision }) {
  const [items,setItems] = useState(null), [error,setError] = useState('')
  useEffect(()=>{
    let active=true
    newsRequest('/mine').then(d=>{if(active){setItems(d.updates);setError('')}}).catch(e=>{if(active)setError(e.message)})
    return ()=>{active=false}
  },[revision])
  return <details className="news-editor"><summary>My submissions</summary>
    {error && <p role="alert">{error}</p>}
    {items?.length===0 && <p className="news-status">No submissions yet.</p>}
    {items?.map(i=><p className="news-status" key={i.id}>{i.title} · {i.withdrawn_at?'Withdrawn':i.status.toLowerCase()}</p>)}
  </details>
}
export default function NewsSpotlight({ compact = false, canManage = false, canSubmit = false }) {
  const [data,setData] = useState({ items:[], configured:false, delayed:false })
  const [topic,setTopic] = useState(()=>{
    const requested = new URLSearchParams(location.search).get('topic')
    return NEWS_TOPICS.includes(requested) ? requested : 'All'
  }), [loading,setLoading] = useState(true)
  const [error,setError] = useState(''), [expanded,setExpanded] = useState(false)
  const [withdrawId,setWithdrawId] = useState(null)
  const [revision,setRevision] = useState(0)
  async function load() {
    try { const result = await newsRequest(''); setData(result); setError(''); setRevision(n=>n+1) }
    catch(err) { setError(err.message) } finally { setLoading(false) }
  }
  useEffect(() => {
    let active = true, timer
    async function poll() {
      if (document.hidden) return
      try {
        const result = await newsRequest('')
        if (active) { setData(result); setError('') }
      } catch(err) { if (active) setError(err.message) }
      finally { if (active) { setLoading(false); clearTimeout(timer); timer=setTimeout(poll,60000) } }
    }
    const resume = () => { if (!document.hidden) { clearTimeout(timer); void poll() } }
    void poll()
    document.addEventListener('visibilitychange',resume)
    return () => { active=false; clearTimeout(timer); document.removeEventListener('visibilitychange',resume) }
  }, [])
  const filtered = data.items.filter(item=>topic==='All' || item.topic===topic)
  const limit = compact ? 4 : 9
  async function withdraw(e) {
    e.preventDefault()
    const adminKey = new FormData(e.currentTarget).get('adminKey')
    if (!window.confirm('Withdraw this editorial update from both account modes?')) return
    try { await newsRequest('/'+withdrawId+'/withdraw',{ method:'PATCH', headers:{ 'X-Prediction-Admin-Key':adminKey }, body:'{}' }); setWithdrawId(null); await load() }
    catch(err) { setError(err.message) }
  }
  return <section className={'news-spotlight'+(compact?' compact':'')} aria-label="Live news spotlight">
    <div className="news-heading"><div><div className="news-kicker"><Newspaper size={15}/> MARKET NEWS</div>
      <h2>Live news spotlight</h2><p>Recent coverage and editorial updates across market topics.</p></div>
      <button className="news-refresh" onClick={()=>void load()} aria-label="Refresh news"><RefreshCw size={17}/></button></div>
    <div className="news-tabs" aria-label="Filter news topics">{['All',...NEWS_TOPICS].map(t=><button key={t} aria-pressed={topic===t}
      onClick={()=>{setTopic(t);setExpanded(false)}}>{t}</button>)}</div>
    {error && <p className="news-status" role="status">{error} Retrying automatically.</p>}
    {data.pending && <p className="news-status" role="status">Some news sources are still connecting.</p>}
    {data.delayed && <p className="news-status" role="status">Some sources are delayed. Showing the last available updates.</p>}
    {loading?<p className="news-status">Loading news…</p>:!filtered.length?<p className="news-status">
      {data.configured?'No updates for this topic yet.':'No news updates are available yet.'}</p>:
      <div className="news-grid">{filtered.slice(0,expanded?undefined:limit).map(item=><article key={item.id} className="news-card">
        <div className="news-meta"><span>{item.topic}</span><span>{timeLabel(item.publishedAt || item.fetchedAt)}</span></div>
        <h3><a href={item.url} target="_blank" rel="noopener noreferrer">{item.title} <ExternalLink size={14}/></a></h3>
        {item.summary && <p>{item.summary}</p>}
        <div className="news-source">{item.source} {canManage && item.kind==='editorial' &&
          <button onClick={()=>setWithdrawId(item.id)}>Withdraw</button>}</div>
      </article>)}</div>}
    {filtered.length>limit && <button className="news-more" onClick={()=>setExpanded(!expanded)}>{expanded?'Show less':'Show more updates'}</button>}
    {canManage && withdrawId && <form className="news-editor" onSubmit={withdraw}><label>Administrator key
      <input name="adminKey" type="password" autoComplete="off" minLength={32} required/></label>
      <button>Confirm withdrawal</button> <button type="button" onClick={()=>setWithdrawId(null)}>Cancel</button></form>}
    {canManage && <Editor onUpdate={load}/>}
    {canSubmit && <><Editor member onUpdate={load}/><MySubmissions revision={revision}/></>}
    {canManage && <ReviewQueue onUpdate={load}/>}
    {compact && <a className="news-more" href="/news.html">View all news</a>}
    <p className="news-disclaimer">News links provide context. Market outcomes follow each market’s published resolution rules.</p>
  </section>
}
