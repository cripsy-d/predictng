import express from 'express'
import { z } from 'zod'

// Public discovery uses demo aggregates exclusively. No member identifiers are returned.
export function discoveryRouter({ pool }) {
  const router = express.Router()
  const wrap = fn => (req, res, next) => Promise.resolve(fn(req, res)).catch(next)
  router.use((_req, res, next) => { res.set('Cache-Control', 'no-store'); next() })
  router.get('/markets', wrap(async (_req, res) => {
    const result = await pool.query(`SELECT m.id, m.title, m.description, m.category, m.market_type,
      m.created_at, m.closes_at, COALESCE(t.total,0)::text AS total_kobo,
      COALESCE(t.true_total,0)::text AS true_kobo, COALESCE(t.count,0)::int AS participants,
      COALESCE((SELECT jsonb_agg(jsonb_build_object('id', o.id, 'label', o.label, 'total_kobo',
        COALESCE((SELECT SUM(b.stake_kobo) FROM prediction_bets b WHERE b.option_id=o.id
          AND b.account_mode='DEMO'),0)::text) ORDER BY o.position)
        FROM prediction_options o WHERE o.market_id=m.id), '[]'::jsonb) AS options
      FROM prediction_markets m
      LEFT JOIN LATERAL (SELECT SUM(stake_kobo) AS total, SUM(stake_kobo) FILTER (WHERE choice) AS true_total,
        COUNT(*) AS count FROM prediction_bets WHERE market_id=m.id AND account_mode='DEMO') t ON true
      WHERE m.status='OPEN' AND m.closes_at > now()
      ORDER BY COALESCE(t.count,0) DESC, m.created_at DESC LIMIT 100`)
    res.json({ markets: result.rows })
  }))
  router.get('/activity', wrap(async (_req, res) => {
    const result = await pool.query(`SELECT m.id AS market_id, m.title, m.category,
      CASE WHEN b.option_id IS NOT NULL THEN o.label WHEN b.choice THEN 'True' ELSE 'False' END AS outcome,
      b.stake_kobo::text, date_trunc('minute',b.created_at) AS created_at
      FROM prediction_bets b JOIN prediction_markets m ON m.id=b.market_id
      LEFT JOIN prediction_options o ON o.id=b.option_id
      WHERE b.account_mode='DEMO' ORDER BY b.created_at DESC, b.id DESC LIMIT 20`)
    res.json({ activity: result.rows })
  }))
  router.get('/markets/:id/history', wrap(async (req, res) => {
    const id = z.string().uuid().safeParse(req.params.id)
    if (!id.success) return res.status(400).json({ error: 'Invalid market.' })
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
