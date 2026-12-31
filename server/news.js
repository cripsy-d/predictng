import express from 'express'
import { XMLParser } from 'fast-xml-parser'
import { createHash } from 'node:crypto'
import { isIP } from 'node:net'
import { z } from 'zod'
import { NEWS_TOPICS } from '../shared/news-topics.js'

export { NEWS_TOPICS }
const previewFeeds = [
  ['bbc-top','Trending','https://feeds.bbci.co.uk/news/rss.xml'],
  ['bbc-africa','Trending','https://feeds.bbci.co.uk/news/world/africa/rss.xml'],
  ['bbc-politics','Politics','https://feeds.bbci.co.uk/news/politics/rss.xml'],
  ['bbc-sport','Sports','https://feeds.bbci.co.uk/sport/rss.xml'],
  ['bbc-arts','Entertainment','https://feeds.bbci.co.uk/news/entertainment_and_arts/rss.xml'],
  ['bbc-tech','Technology','https://feeds.bbci.co.uk/news/technology/rss.xml'],
  ['bbc-business','Business','https://feeds.bbci.co.uk/news/business/rss.xml'],
  ['bbc-science','Science','https://feeds.bbci.co.uk/news/science_and_environment/rss.xml'],
].map(([id,topic,url]) => ({ id, topic, url, name:'BBC News', classifyMusic:['bbc-arts','bbc-africa'].includes(id) }))
const music = /\b(music|musician|singer|song|songs|album|albums|rapper|rap|afrobeats|grammy|grammys|band|concert|concerts|tour|singer|artist|record|single)\b/i
const cacheKey = feed => feed.id + ':' + createHash('sha256').update(JSON.stringify(feed)).digest('hex').slice(0,12)

export function safeNewsUrl(value) {
  try {
    const url = new URL(value)
    const host = url.hostname.replace(/^\[|\]$/g,'').toLowerCase()
    if (url.protocol !== 'https:' || url.username || url.password || url.port ||
        isIP(host) || !host.includes('.') || /(^|\.)(localhost|local|internal|test|invalid)$/.test(host)) return null
    url.hash = ''
    for (const key of [...url.searchParams.keys()]) if (/^(utm_|at_medium$|at_campaign$)/i.test(key)) url.searchParams.delete(key)
    return url.href
  } catch { return null }
}
function configuredRssFeeds(env) {
  if (!env.NEWS_FEEDS_JSON) return env.NODE_ENV === 'production' ? [] : previewFeeds
  if (env.NODE_ENV === 'production' && env.NEWS_FEEDS_LICENSED !== 'true') return []
  let feeds
  try { feeds = JSON.parse(env.NEWS_FEEDS_JSON) } catch { throw Error('NEWS_FEEDS_JSON must be valid JSON.') }
  const schema = z.array(z.object({
    id:z.string().regex(/^[a-z0-9-]{1,60}$/), name:z.string().trim().min(1).max(80),
    topic:z.enum(NEWS_TOPICS), url:z.string().refine(v=>Boolean(safeNewsUrl(v))),
  }).strict()).max(20)
  const parsed = schema.safeParse(feeds)
  if (!parsed.success || new Set(parsed.data.map(f=>f.id)).size !== parsed.data.length)
    throw Error('NEWS_FEEDS_JSON must contain unique, valid HTTPS feed definitions.')
  return parsed.data
}
export function configuredNewsFeeds(env = process.env) {
  const providers = []
  if (env.BENZINGA_NEWS_LICENSED === 'true') {
    const channel = (env.BENZINGA_NEWS_CHANNEL || '').trim()
    if (!env.BENZINGA_API_KEY?.trim() || !channel || channel.length > 120 || channel.includes(','))
      throw Error('Licensed Benzinga news requires an API key and one channel name or ID.')
    providers.push({ id:'benzinga-prediction', name:'Benzinga', topic:'Trending', provider:'benzinga', channel })
  }
  if (env.NAN_NEWS_LICENSED === 'true') {
    const url = safeNewsUrl(env.NAN_NEWS_FEED_URL)
    if (!url) throw Error('Licensed NAN news requires an authorized HTTPS RSS or Atom feed URL.')
    providers.push({ id:'nan-news', name:'News Agency of Nigeria', topic:'Trending', provider:'nan', url, classifyTopics:true })
  }
  // Preview sources are only a development fallback when no providers were configured.
  const rssEnv = providers.length && !env.NEWS_FEEDS_JSON ? { ...env, NODE_ENV:'production' } : env
  const feeds = [...providers, ...configuredRssFeeds(rssEnv)]
  if (new Set(feeds.map(f=>f.id)).size !== feeds.length) throw Error('News feed IDs must be unique.')
  return feeds
}
const decode = text => String(text).replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi, (all, code) => {
  const named = { amp:'&', lt:'<', gt:'>', quot:'"', apos:"'", nbsp:' ' }
  if (code[0] !== '#') return named[code.toLowerCase()] || all
  const n = code[1]?.toLowerCase()==='x' ? parseInt(code.slice(2),16) : Number(code.slice(1))
  return n > 0 && n <= 0x10ffff && !(n>=0xd800 && n<=0xdfff) ? String.fromCodePoint(n) : ''
})
export function classifyNewsTopic(title, labels = []) {
  const text = [title, ...labels].join(' ')
  if (music.test(text)) return 'Music'
  if (/\b(football|soccer|sports?|basketball|tennis|athletics|fifa|nba|premier league)\b/i.test(text)) return 'Sports'
  if (/\b(politics|political|election|parliament|senate|president|governor|minister|voting)\b/i.test(text)) return 'Politics'
  if (/\b(technology|tech|artificial intelligence|AI|software|cybersecurity|computing)\b/i.test(text)) return 'Technology'
  if (/\b(business|finance|markets?|stocks?|shares|economy|economic|earnings|bank)\b/i.test(text)) return 'Business'
  if (/\b(science|scientists?|research|space|physics|biology)\b/i.test(text)) return 'Science'
  if (/\b(entertainment|film|cinema|movie|television|celebrity)\b/i.test(text)) return 'Entertainment'
  return 'Trending'
}
const cleanTitle = value => decode(typeof value === 'string' ? value : '').replace(/<[^>]*>/g,'').replace(/\s+/g,' ').trim().slice(0,220)
const newsDate = value => {
  const date = new Date(value || '')
  return Number.isFinite(date.getTime()) && date.getTime() <= Date.now()+3600000 ? date.toISOString() : null
}
export function parseBenzingaNews(data, feed) {
  if (!Array.isArray(data)) throw Error('Unexpected Benzinga response.')
  return data.slice(0,50).flatMap(item => {
    if (!item || typeof item !== 'object') return []
    const title = cleanTitle(item.title)
    const url = safeNewsUrl(item.url)
    if (title.length < 8 || !url) return []
    const labels = [...(Array.isArray(item.channels) ? item.channels : []), ...(Array.isArray(item.tags) ? item.tags : [])]
      .map(v=>typeof v === 'string' ? v : v?.name || '').filter(v=>typeof v === 'string')
    return [{ id:createHash('sha256').update(url).digest('hex').slice(0,24), title, url, source:feed.name,
      topic:classifyNewsTopic(title, labels), publishedAt:newsDate(item.created), kind:'news' }]
  })
}
export function parseNewsFeed(xml, feed) {
  if (typeof xml !== 'string' || /<!DOCTYPE|<!ENTITY/i.test(xml)) throw Error('Unsupported feed XML.')
  const data = new XMLParser({ ignoreAttributes:false, processEntities:false, parseTagValue:false, trimValues:true }).parse(xml)
  const raw = data.rss?.channel?.item || data.feed?.entry || []
  return (Array.isArray(raw) ? raw : [raw]).slice(0,50).flatMap(item => {
    if (!item || typeof item !== 'object') return []
    const title = decode(typeof item.title === 'string' ? item.title : item.title?.['#text'] || '').replace(/<[^>]*>/g,'').replace(/\s+/g,' ').trim().slice(0,220)
    const links = Array.isArray(item.link) ? item.link : [item.link]
    const link = links.find(l=>typeof l==='string' || (l?.['@_href'] && (!l['@_rel'] || l['@_rel']==='alternate')))
    const url = safeNewsUrl(decode(typeof link==='string' ? link : link?.['@_href'] || ''))
    if (title.length < 8 || !url) return []
    const date = new Date(item.pubDate || item.published || item.updated || '')
    const publishedAt = Number.isFinite(date.getTime()) && date.getTime() <= Date.now()+3600000 ? date.toISOString() : null
    return [{ id:createHash('sha256').update(url).digest('hex').slice(0,24), title, url, source:feed.name,
      topic:feed.classifyTopics ? classifyNewsTopic(title, (Array.isArray(item.category) ? item.category : [item.category])
        .map(v=>typeof v === 'string' ? v : v?.['#text'] || '').filter(Boolean))
        : feed.classifyMusic && music.test(title) ? 'Music' : feed.topic, publishedAt, kind:'news' }]
  })
}
async function readFeed(url, fetcher, accept = 'application/rss+xml, application/atom+xml, application/xml, text/xml', extraHeaders = {}) {
  const response = await fetcher(url, { redirect:'error', signal:AbortSignal.timeout(15000),
    headers:{ 'Accept':accept, 'User-Agent':'KawfeeOdds-News/1.0', ...extraHeaders } })
  if (!response.ok || !response.body) throw Error('Feed unavailable.')
  const reader = response.body.getReader()
  const chunks = []
  let size = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > 2_000_000) throw Error('Feed is too large.')
      chunks.push(Buffer.from(value))
    }
  } finally { await reader.cancel().catch(()=>{}) }
  return Buffer.concat(chunks).toString('utf8')
}
export async function fetchNewsItems(feed, fetcher = fetch, env = process.env) {
  if (feed.provider === 'benzinga') {
    if (!env.BENZINGA_API_KEY) throw Error('Benzinga API key is missing.')
    const url = new URL('https://api.benzinga.com/api/v2/news')
    url.searchParams.set('token', env.BENZINGA_API_KEY)
    url.searchParams.set('channels', feed.channel)
    url.searchParams.set('pageSize', '25')
    try {
      return parseBenzingaNews(JSON.parse(await readFeed(url.href, fetcher, 'application/json')), feed)
    } catch {
      // Never propagate a URL or provider response that could contain the API token.
      throw Error('Benzinga news is unavailable or the channel is not entitled.')
    }
  }
  if (feed.provider === 'nan') {
    try {
      const headers = env.NAN_NEWS_BEARER_TOKEN ? { Authorization:'Bearer ' + env.NAN_NEWS_BEARER_TOKEN } : {}
      return parseNewsFeed(await readFeed(feed.url, fetcher, undefined, headers), feed)
    } catch {
      throw Error('NAN news feed is unavailable or unsupported.')
    }
  }
  return parseNewsFeed(await readFeed(feed.url, fetcher), feed)
}
export async function refreshNewsFeeds(pool, feeds, fetcher = fetch, env = process.env) {
  if (!feeds.length) return
  const client = await pool.connect()
  let locked = false
  try {
    locked = (await client.query('SELECT pg_try_advisory_lock(7320420) AS locked')).rows[0].locked
    if (!locked) return
    for (const feed of feeds) {
      const key = cacheKey(feed)
      const recent = await client.query("SELECT 1 FROM news_feed_cache WHERE feed_id=$1 AND attempted_at > now()-interval '4 minutes'", [key])
      if (recent.rowCount) continue
      try {
        const items = await fetchNewsItems(feed, fetcher, env)
        if (!items.length) throw Error('Feed has no usable items.')
        await client.query(`INSERT INTO news_feed_cache (feed_id,items,fetched_at,attempted_at,failed)
          VALUES ($1,$2::jsonb,now(),now(),false) ON CONFLICT (feed_id) DO UPDATE
          SET items=EXCLUDED.items, fetched_at=now(), attempted_at=now(), failed=false`, [key,JSON.stringify(items)])
      } catch {
        await client.query(`INSERT INTO news_feed_cache (feed_id,attempted_at,failed) VALUES ($1,now(),true)
          ON CONFLICT (feed_id) DO UPDATE SET attempted_at=now(), failed=true`, [key])
      }
    }
  } finally {
    if (locked) await client.query('SELECT pg_advisory_unlock(7320420)').catch(()=>{})
    client.release()
  }
}
export function startNewsWorker(pool, feeds) {
  if (!feeds.length) return () => {}
  const run = () => void refreshNewsFeeds(pool,feeds).catch(err=>console.error('News refresh failed:',err.message))
  run()
  const timer = setInterval(run, 5*60_000)
  timer.unref()
  return () => clearInterval(timer)
}
export function newsRouter({ pool, feeds, requireSession, requireSameOrigin, requireTerms, requireAdmin }) {
  const router = express.Router()
  const wrap = fn => (req,res,next) => Promise.resolve(fn(req,res)).catch(next)
  router.get('/', wrap(async (_req,res) => {
    const [cache, editorial] = await Promise.all([
      pool.query('SELECT feed_id, items, fetched_at, failed FROM news_feed_cache WHERE feed_id=ANY($1::text[])', [feeds.map(cacheKey)]),
      pool.query("SELECT id, topic, title, summary, source_url, published_at FROM news_updates WHERE withdrawn_at IS NULL AND status='PUBLISHED' ORDER BY published_at DESC LIMIT 50"),
    ])
    const active = new Map(feeds.map(f=>[cacheKey(f),f]))
    const items = cache.rows.flatMap(row => {
      const feed = active.get(row.feed_id)
      // Reapply current source labels to cached records.
      return row.items.map(item=>({ ...item, source:feed.name, fetchedAt:row.fetched_at }))
    })
    const posts = editorial.rows.map(p=>({ id:p.id, topic:p.topic, title:p.title, summary:p.summary, url:p.source_url,
      source:'Kawfee Odds · reviewed update', publishedAt:p.published_at, kind:'editorial' }))
    const seen = new Set()
    const counts = new Map()
    const combined = [...posts,...items].sort((a,b)=>new Date(b.publishedAt || b.fetchedAt || 0)-new Date(a.publishedAt || a.fetchedAt || 0))
      .filter(item=>{
        if(seen.has(item.url) || (counts.get(item.topic) || 0)>=30) return false
        seen.add(item.url); counts.set(item.topic,(counts.get(item.topic) || 0)+1); return true
      })
    res.set('Cache-Control','no-store').json({ items:combined, topics:NEWS_TOPICS, configured:feeds.length>0,
      pending:cache.rows.length<feeds.length,
      delayed:cache.rows.some(r=>r.failed || !r.fetched_at || Date.now()-new Date(r.fetched_at).getTime()>15*60_000) })
  }))
  const updateSchema = z.object({ topic:z.enum(NEWS_TOPICS), title:z.string().trim().min(8).max(180),
    summary:z.string().trim().min(10).max(500), sourceUrl:z.string().refine(v=>Boolean(safeNewsUrl(v))) }).strict()
  router.post('/', requireSameOrigin, requireSession, requireTerms, requireAdmin, wrap(async (req,res) => {
    const body = updateSchema.safeParse(req.body)
    if (!body.success) return res.status(400).json({ error:'Provide a topic, title, summary and valid HTTPS source link.' })
    const b = body.data
    const result = await pool.query(`INSERT INTO news_updates (topic,title,summary,source_url,author_address,status)
      VALUES ($1,$2,$3,$4,$5,'PUBLISHED') RETURNING id`, [b.topic,b.title,b.summary,safeNewsUrl(b.sourceUrl),req.address])
    res.status(201).json(result.rows[0])
  }))
  router.post('/submit', requireSameOrigin, requireSession, requireTerms, wrap(async (req,res) => {
    const body = updateSchema.safeParse(req.body)
    if (!body.success) return res.status(400).json({ error:'Provide a topic, title, summary and valid HTTPS source link.' })
    const client = await pool.connect()
    try {
      await client.query('BEGIN')
      await client.query('SELECT 1 FROM users WHERE address=$1 FOR UPDATE',[req.address])
      const count = await client.query("SELECT count(*)::int AS n FROM news_updates WHERE author_address=$1 AND published_at>now()-interval '1 hour'",[req.address])
      if (count.rows[0].n >= 5) {
        await client.query('ROLLBACK')
        return res.status(429).json({ error:'You can submit up to five updates per hour.' })
      }
      const b = body.data
      const result = await client.query(`INSERT INTO news_updates (topic,title,summary,source_url,author_address)
        VALUES ($1,$2,$3,$4,$5) RETURNING id`, [b.topic,b.title,b.summary,safeNewsUrl(b.sourceUrl),req.address])
      await client.query('COMMIT')
      res.status(201).json({ ...result.rows[0], status:'PENDING' })
    } catch(error) { await client.query('ROLLBACK').catch(()=>{}); throw error }
    finally { client.release() }
  }))
  router.get('/mine', requireSession, wrap(async (req,res) => {
    const result = await pool.query(`SELECT id, topic, title, status, withdrawn_at FROM news_updates
      WHERE author_address=$1 ORDER BY published_at DESC LIMIT 20`,[req.address])
    res.set('Cache-Control','no-store').json({ updates:result.rows })
  }))
  router.get('/review', requireSession, requireTerms, requireAdmin, wrap(async (_req,res) => {
    const result = await pool.query(`SELECT id, topic, title, summary, source_url, published_at FROM news_updates
      WHERE status='PENDING' AND withdrawn_at IS NULL ORDER BY published_at LIMIT 50`)
    res.set('Cache-Control','no-store').json({ updates:result.rows })
  }))
  router.patch('/:id/approve', requireSameOrigin, requireSession, requireTerms, requireAdmin, wrap(async (req,res) => {
    if (!z.string().uuid().safeParse(req.params.id).success) return res.status(400).json({ error:'Invalid update.' })
    const result = await pool.query(`UPDATE news_updates SET status='PUBLISHED', published_at=now()
      WHERE id=$1 AND status='PENDING' AND withdrawn_at IS NULL RETURNING id`,[req.params.id])
    if (!result.rowCount) return res.status(404).json({ error:'Pending update not found.' })
    res.json({ id:result.rows[0].id })
  }))
  router.patch('/:id/withdraw', requireSameOrigin, requireSession, requireTerms, requireAdmin, wrap(async (req,res) => {
    if (!z.string().uuid().safeParse(req.params.id).success) return res.status(400).json({ error:'Invalid update.' })
    const result = await pool.query('UPDATE news_updates SET withdrawn_at=now() WHERE id=$1 AND withdrawn_at IS NULL RETURNING id',[req.params.id])
    if (!result.rowCount) return res.status(404).json({ error:'Update not found.' })
    res.json({ id:result.rows[0].id })
  }))
  return router
}
