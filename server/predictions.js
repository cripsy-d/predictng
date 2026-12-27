import express from 'express'
import crypto from 'node:crypto'
import { z } from 'zod'
import { programAuthorization, realAccess, lockRealAccount, complianceEvent } from './compliance.js'

const STAKE = 100000n
const DEMO_CREDIT = 1000000n
const idSchema = z.string().uuid()
const adminEmails = new Set((process.env.PREDICTION_ADMIN_EMAILS || '').split(',').map(x => x.trim().toLowerCase()).filter(Boolean))
const isAdmin = req => Boolean(req.userEmail && adminEmails.has(req.userEmail.toLowerCase()))
function authorizedAdmin(req) {
  const expected = process.env.PREDICTION_ADMIN_KEY || ''
  const provided = req.get('X-Prediction-Admin-Key') || ''
  if (!isAdmin(req) || expected.length < 32) return false
  return crypto.timingSafeEqual(crypto.createHash('sha256').update(expected).digest(), crypto.createHash('sha256').update(provided).digest())
}

export function predictionRouter({ pool, requireSession, requireSameOrigin, requireTerms }) {
  const router = express.Router()
  const wrap = fn => (req, res, next) => Promise.resolve(fn(req, res)).catch(next)
  async function transaction(fn) {
    const client = await pool.connect()
    try {
      await client.query('BEGIN')
      const result = await fn(client)
      await client.query('COMMIT')
      return result
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {})
      throw error
    } finally { client.release() }
  }
  async function ensureWallet(client, address, mode = 'DEMO') {
    const created = await client.query('INSERT INTO prediction_wallets (user_address, balance_kobo, account_mode) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING RETURNING user_address', [address, mode === 'DEMO' ? DEMO_CREDIT.toString() : '0', mode])
    if (created.rowCount && mode === 'DEMO') await client.query("INSERT INTO prediction_ledger (user_address, amount_kobo, kind) VALUES ($1,$2,'DEMO_CREDIT')", [address, DEMO_CREDIT.toString()])
  }
  router.use(requireSession)
  router.use(requireTerms)
  router.use(async (req, res, next) => {
    const mode = req.get('X-Account-Mode') || 'DEMO'
    if (!['DEMO','REAL'].includes(mode)) return res.status(400).json({ error: 'Invalid account mode.' })
    req.accountMode = mode
    if (mode === 'REAL') {
      const account = await pool.query('SELECT status FROM real_accounts WHERE user_address = $1', [req.address])
      if (!account.rowCount) return res.status(403).json({ error: 'Real account registration is required.' })
      // Keep wallet history accessible when trading is paused or authorization expires.
      if (req.method !== 'GET') {
        if (!await programAuthorization(pool)) return res.status(503).json({ error: 'Real money is not authorized.' })
        if (account.rows[0].status !== 'APPROVED') return res.status(403).json({ error: 'Real account verification is required.' })
      }
    }
    next()
  })
  router.get('/markets', wrap(async (req, res) => {
    const result = await pool.query(`SELECT m.*, COALESCE(t.total,0)::text AS total_kobo,
      COALESCE(t.true_total,0)::text AS true_kobo, COALESCE(t.count,0)::int AS participants,
      b.choice AS my_choice, b.payout_kobo::text AS my_payout_kobo
      FROM prediction_markets m
      LEFT JOIN LATERAL (SELECT SUM(stake_kobo) AS total, SUM(stake_kobo) FILTER (WHERE choice) AS true_total, COUNT(*) AS count
        FROM prediction_bets WHERE market_id = m.id AND account_mode = $2) t ON true
      LEFT JOIN prediction_bets b ON b.market_id = m.id AND b.user_address = $1 AND b.account_mode = $2
      WHERE $2 = 'DEMO' OR m.real_enabled = true
      ORDER BY m.created_at DESC, m.id`, [req.address, req.accountMode])
    res.json({ markets: result.rows, canManage: isAdmin(req) })
  }))
  router.get('/wallet', wrap(async (req, res) => {
    const result = await transaction(async client => {
      await ensureWallet(client, req.address, req.accountMode)
      const wallet = await client.query('SELECT balance_kobo::text FROM prediction_wallets WHERE user_address = $1 AND account_mode = $2', [req.address, req.accountMode])
      const ledger = await client.query('SELECT id, amount_kobo::text, kind, created_at FROM prediction_ledger WHERE user_address = $1 AND account_mode = $2 ORDER BY created_at DESC LIMIT 100', [req.address, req.accountMode])
      const bets = await client.query(`SELECT b.id, b.choice, b.stake_kobo::text, b.payout_kobo::text, b.created_at, m.title, m.status
        FROM prediction_bets b JOIN prediction_markets m ON m.id = b.market_id WHERE b.user_address = $1 AND b.account_mode = $2 ORDER BY b.created_at DESC LIMIT 100`, [req.address, req.accountMode])
      return { balanceKobo: wallet.rows[0].balance_kobo, ledger: ledger.rows, bets: bets.rows }
    })
    res.json({ ...result, demo: req.accountMode === 'DEMO' })
  }))
  router.post('/markets/:id/bets', requireSameOrigin, wrap(async (req, res) => {
    const id = idSchema.safeParse(req.params.id)
    const body = z.object({ choice: z.boolean() }).strict().safeParse(req.body)
    if (!id.success || !body.success) return res.status(400).json({ error: 'Choose True or False for a valid market.' })
    const result = await transaction(async client => {
      if (req.accountMode === 'REAL') {
        const account = await lockRealAccount(client, req.address)
        const error = await realAccess(client, req, account)
        if (error) return { error }
        const used = await client.query(`SELECT COALESCE(sum(stake_kobo),0)::text AS total FROM prediction_bets
          WHERE user_address=$1 AND account_mode='REAL' AND created_at > now()-interval '24 hours'`, [req.address])
        if (BigInt(used.rows[0].total) + STAKE > BigInt(account.stake_limit_kobo)) return { error: 'Your rolling 24-hour stake limit would be exceeded.' }
      }
      const market = await client.query('SELECT status, real_enabled, closes_at > now() AS is_open FROM prediction_markets WHERE id = $1 FOR UPDATE', [id.data])
      if (!market.rowCount || market.rows[0].status !== 'OPEN' || !market.rows[0].is_open ||
          (req.accountMode === 'REAL' && !market.rows[0].real_enabled)) return { error: 'This market is closed or unavailable.' }
      const prior = await client.query('SELECT 1 FROM prediction_bets WHERE market_id = $1 AND user_address = $2 AND account_mode = $3', [id.data, req.address, req.accountMode])
      if (prior.rowCount) return { error: 'You already placed a prediction in this market.' }
      await ensureWallet(client, req.address, req.accountMode)
      const debit = await client.query('UPDATE prediction_wallets SET balance_kobo = balance_kobo - $2 WHERE user_address = $1 AND balance_kobo >= $2 AND account_mode = $3 RETURNING balance_kobo', [req.address, STAKE.toString(), req.accountMode])
      if (!debit.rowCount) return { error: 'Insufficient balance.' }
      const bet = await client.query('INSERT INTO prediction_bets (market_id, user_address, choice, stake_kobo, account_mode) VALUES ($1,$2,$3,$4,$5) RETURNING id', [id.data, req.address, body.data.choice, STAKE.toString(), req.accountMode])
      await client.query("INSERT INTO prediction_ledger (user_address, amount_kobo, kind, bet_id, account_mode) VALUES ($1,$2,'STAKE',$3,$4)", [req.address, (-STAKE).toString(), bet.rows[0].id, req.accountMode])
      if (req.accountMode === 'REAL') await complianceEvent(client, req.address, req.userEmail, 'REAL_STAKE', { betId:bet.rows[0].id })
      return { betId: bet.rows[0].id, balanceKobo: debit.rows[0].balance_kobo.toString() }
    })
    res.status(result.error ? 409 : 201).json(result)
  }))
  router.post('/markets', requireSameOrigin, wrap(async (req, res) => {
    if (!authorizedAdmin(req)) return res.status(403).json({ error: 'A valid administrator key is required.' })
    const body = z.object({ title: z.string().trim().min(8).max(180), description: z.string().trim().min(20).max(1500), category: z.enum(['Sports','Politics','Business','Technology','Weather','Other']), closesAt: z.string().datetime().refine(x => new Date(x) > new Date()), realEnabled: z.boolean().default(false) }).strict().safeParse(req.body)
    if (!body.success) return res.status(400).json({ error: 'Check the title, resolution criteria, category and future closing time.' })
    const m = await pool.query('INSERT INTO prediction_markets (title, description, category, closes_at, real_enabled) VALUES ($1,$2,$3,$4,$5) RETURNING id', [body.data.title, body.data.description, body.data.category, body.data.closesAt, body.data.realEnabled])
    res.status(201).json({ id: m.rows[0].id })
  }))
  router.post('/markets/:id/resolve', requireSameOrigin, wrap(async (req, res) => {
    if (!authorizedAdmin(req)) return res.status(403).json({ error: 'A valid administrator key is required.' })
    const id = idSchema.safeParse(req.params.id)
    const body = z.object({ outcome: z.enum(['TRUE','FALSE','VOID']) }).strict().safeParse(req.body)
    if (!id.success || !body.success) return res.status(400).json({ error: 'Invalid market or outcome.' })
    const result = await transaction(async client => {
      const m = await client.query('SELECT status, closes_at <= now() AS closed FROM prediction_markets WHERE id = $1 FOR UPDATE', [id.data])
      if (!m.rowCount || m.rows[0].status !== 'OPEN' || !m.rows[0].closed) return { error: 'Only closed, unresolved markets can be settled.' }
      const allBets = (await client.query('SELECT id, user_address, choice, stake_kobo, account_mode FROM prediction_bets WHERE market_id = $1 ORDER BY user_address', [id.data])).rows
      const outcome = body.data.outcome
      for (const mode of ['DEMO','REAL']) {
        const bets = allBets.filter(b => b.account_mode === mode)
        const winners = bets.filter(b => b.choice === (outcome === 'TRUE'))
        const refund = outcome === 'VOID' || winners.length === 0
        const total = bets.reduce((sum, b) => sum + BigInt(b.stake_kobo), 0n)
        let remaining = total
        const recipients = refund ? bets : winners
        for (let i = 0; i < recipients.length; i++) {
          const bet = recipients[i]
          const amount = refund ? BigInt(bet.stake_kobo) : i === recipients.length - 1 ? remaining : total / BigInt(winners.length)
          remaining -= amount
          await client.query('UPDATE prediction_wallets SET balance_kobo = balance_kobo + $3 WHERE user_address = $1 AND account_mode = $2', [bet.user_address, mode, amount.toString()])
          await client.query('UPDATE prediction_bets SET payout_kobo = $2 WHERE id = $1', [bet.id, amount.toString()])
          await client.query('INSERT INTO prediction_ledger (user_address, amount_kobo, kind, bet_id, account_mode) VALUES ($1,$2,$3,$4,$5)', [bet.user_address, amount.toString(), refund ? 'REFUND' : 'PAYOUT', bet.id, mode])
        }
      }
      const refund = outcome === 'VOID'
      await client.query('UPDATE prediction_markets SET status = $2 WHERE id = $1', [id.data, refund ? 'VOID' : outcome])
      return { status: refund ? 'VOID' : outcome }
    })
    res.status(result.error ? 409 : 200).json(result)
  }))
  return router
}
