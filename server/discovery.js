import express from 'express'
import { createHash } from 'node:crypto'
import { z } from 'zod'

export const showExamples = () => process.env.NODE_ENV !== 'production'

// Public discovery uses demo aggregates exclusively. No member identifiers are returned.
export function discoveryRouter({ pool, includeExamples = showExamples, cacheMs = 5000 }) {
  const router = express.Router()
  const wrap = fn => (req, res, next) => Promise.resolve(fn(req, res)).catch(next)
  let cached = null, pending = null
  router.use((_req, res, next) => { res.set('Cache-Control', 'no-store'); next() })

  async function markets() {
    const result = await pool.query(`SELECT m.id, m.title, m.description, m.category, m.market_type, m.is_example,
      m.created_at, m.closes_at, COALESCE(t.total,0)::text AS total_kobo,
      COALESCE(t.true_total,0)::text AS true_kobo, COALESCE(t.count,0)::int AS participants,
      COALESCE((SELECT jsonb_agg(jsonb_build_object('id', o.id, 'label', o.label, 'total_kobo',
        COALESCE((SELECT SUM(b.stake_kobo) FROM prediction_bets b WHERE b.option_id=o.id
          AND b.account_mode='DEMO'),0)::text) ORDER BY o.position)
        FROM prediction_options o WHERE o.market_id=m.id), '[]'::jsonb) AS options
      FROM prediction_markets m
      LEFT JOIN LATERAL (SELECT SUM(stake_kobo) AS total, SUM(stake_kobo) FILTER (WHERE choice) AS true_total,
        COUNT(*) AS count FROM prediction_bets WHERE market_id=m.id AND account_mode='DEMO') t ON true
      WHERE m.status='OPEN' AND m.closes_at > now() AND ($1 OR NOT m.is_example)
      ORDER BY COALESCE(t.count,0) DESC, m.created_at DESC, m.id LIMIT 100`, [includeExamples()])
    return result.rows
  }
  async function activity() {
    const result = await pool.query(`SELECT m.id AS market_id, m.title, m.category,
      CASE WHEN b.option_id IS NOT NULL THEN o.label WHEN b.choice THEN 'True' ELSE 'False' END AS outcome,
      SUM(b.stake_kobo)::text AS stake_kobo, COUNT(*)::int AS predictions,
      date_trunc('minute',b.created_at) AS created_at
      FROM prediction_bets b JOIN prediction_markets m ON m.id=b.market_id
      LEFT JOIN prediction_options o ON o.id=b.option_id
      WHERE b.account_mode='DEMO' AND m.status='OPEN' AND m.closes_at > now() AND ($1 OR NOT m.is_example)
      GROUP BY m.id, m.title, m.category, outcome, date_trunc('minute',b.created_at)
      ORDER BY created_at DESC, m.id, outcome LIMIT 20`, [includeExamples()])
    return result.rows
  }
  async function snapshot() {
    const examples = includeExamples()
    if (cached && cached.examples === examples && cached.until > Date.now()) return cached
    if (!pending) {
      pending = Promise.all([markets(), activity()]).then(([markets, activity]) => {
        const body = JSON.stringify({ markets, activity })
        cached = { body, tag:'"' + createHash('sha256').update(body).digest('hex') + '"', examples, until:Date.now()+cacheMs }
        return cached
      }).finally(() => { pending = null })
    }
    return pending
  }
  router.get('/snapshot', wrap(async (req, res) => {
    const data = await snapshot()
    res.set('Cache-Control', 'private, no-cache')
    res.set('ETag', data.tag)
    if (req.get('If-None-Match') === data.tag) return res.status(304).end()
    res.type('application/json').send(data.body)
  }))
  router.get('/markets', wrap(async (_req, res) => res.json({ markets:await markets() })))
  router.get('/activity', wrap(async (_req, res) => res.json({ activity:await activity() })))
  router.get('/markets/:id/history', wrap(async (req, res) => {
    const id = z.string().uuid().safeParse(req.params.id)
    if (!id.success) return res.status(400).json({ error: 'Invalid market.' })
    const visible = await pool.query('SELECT 1 FROM prediction_markets WHERE id=$1 AND ($2 OR NOT is_example)', [id.data,includeExamples()])
    if (!visible.rowCount) return res.status(404).json({ error:'Market not found.' })
    const result = await pool.query(`SELECT date_trunc('minute',created_at) AS time, choice, option_id,
      SUM(stake_kobo)::text AS amount FROM prediction_bets
      WHERE market_id=$1 AND account_mode='DEMO'
      GROUP BY date_trunc('minute',created_at), choice, option_id ORDER BY time`, [id.data])
    const buckets = new Map()
    for (const row of result.rows) {
      const time = new Date(row.time).toISOString()
      if (!buckets.has(time)) buckets.set(time, [])
      buckets.get(time).push(row)
    }
    let total = 0
    const amounts = {}
    const history = []
    for (const [time, rows] of buckets) {
      for (const row of rows) {
        const key = row.option_id || String(row.choice)
        const amount = Number(row.amount)
        total += amount
        amounts[key] = (amounts[key] || 0) + amount
      }
      history.push({ time, shares: Object.fromEntries(Object.entries(amounts).map(([key, value]) => [key, value / total * 100])) })
    }
    const stride = Math.max(1, Math.ceil(history.length / 120))
    res.json({ history: history.filter((_, i) => i % stride === 0 || i === history.length - 1) })
  }))
  return router
}
