import express from 'express'
import crypto from 'node:crypto'
import { z } from 'zod'

const wrap = fn => (req, res, next) => Promise.resolve(fn(req, res)).catch(next)
export const realMoneyAvailable = () => process.env.REAL_MONEY_ENABLED === 'true' &&
  process.env.PAYSTACK_BETTING_APPROVED === 'true' &&
  /^sk_(test|live)_/.test(process.env.PAYSTACK_SECRET_KEY || '') &&
  (process.env.NODE_ENV !== 'production' || process.env.PAYSTACK_SECRET_KEY.startsWith('sk_live_'))
const enabled = realMoneyAvailable
const secret = () => process.env.PAYSTACK_SECRET_KEY || ''
const referenceSchema = z.string().regex(/^png_[a-f0-9]{32}$/)

async function paystack(path, options = {}) {
  const response = await fetch('https://api.paystack.co' + path, {
    ...options, signal: AbortSignal.timeout(15000),
    headers: { Authorization: 'Bearer ' + secret(), 'Content-Type': 'application/json' },
  })
  const data = await response.json()
  if (!response.ok || !data.status) throw new Error('Payment provider request failed.')
  return data.data
}

// Both callbacks and webhooks go through the same verified, idempotent credit path.
async function confirmDeposit(pool, reference, owner) {
  if (!secret() || !referenceSchema.safeParse(reference).success) return { error: 'Payment verification unavailable.' }
  const saved = await pool.query(`SELECT d.*, u.email FROM payment_deposits d
    JOIN users u ON u.address = d.user_address WHERE d.reference = $1`, [reference])
  const deposit = saved.rows[0]
  if (!deposit || (owner && deposit.user_address !== owner)) return { error: 'Deposit not found.' }
  if (deposit.status === 'CREDITED') return { status: 'CREDITED' }
  const payment = await paystack('/transaction/verify/' + encodeURIComponent(reference))
  if (payment.status !== 'success') return { status: 'PENDING' }
  if (payment.reference !== reference || payment.currency !== 'NGN' ||
      !Number.isSafeInteger(payment.amount) || BigInt(payment.amount) !== BigInt(deposit.amount_kobo) ||
      String(payment.customer?.email || '').toLowerCase() !== String(deposit.email).toLowerCase()) {
    return { error: 'Payment details do not match the deposit.' }
  }
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const locked = await client.query('SELECT * FROM payment_deposits WHERE reference = $1 FOR UPDATE', [reference])
    if (locked.rows[0].status === 'CREDITED') {
      await client.query('COMMIT')
      return { status: 'CREDITED' }
    }
    await client.query(`INSERT INTO prediction_wallets (user_address, account_mode, balance_kobo)
      VALUES ($1,'REAL',0) ON CONFLICT DO NOTHING`, [deposit.user_address])
    await client.query(`UPDATE prediction_wallets SET balance_kobo = balance_kobo + $2
      WHERE user_address = $1 AND account_mode = 'REAL'`, [deposit.user_address, deposit.amount_kobo])
    await client.query(`INSERT INTO prediction_ledger (user_address, amount_kobo, kind, account_mode)
      VALUES ($1,$2,'DEPOSIT','REAL')`, [deposit.user_address, deposit.amount_kobo])
    await client.query("UPDATE payment_deposits SET status = 'CREDITED', credited_at = now() WHERE reference = $1", [reference])
    await client.query('COMMIT')
    return { status: 'CREDITED' }
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {})
    throw error
  } finally { client.release() }
}

export function paymentWebhook(pool) {
  return [express.raw({ type: 'application/json', limit: '100kb' }), wrap(async (req, res) => {
    if (!secret() || !Buffer.isBuffer(req.body)) return res.sendStatus(503)
    const signature = req.get('x-paystack-signature') || ''
    const expected = crypto.createHmac('sha512', secret()).update(req.body).digest('hex')
    if (!/^[a-f0-9]{128}$/i.test(signature) ||
        !crypto.timingSafeEqual(Buffer.from(signature, 'hex'), Buffer.from(expected, 'hex'))) return res.sendStatus(401)
    let event
    try { event = JSON.parse(req.body.toString('utf8')) } catch { return res.sendStatus(400) }
    if (event.event === 'charge.success' && referenceSchema.safeParse(event.data?.reference).success) {
      const result = await confirmDeposit(pool, event.data.reference)
      if (result.error) return res.status(409).json(result)
    }
    res.sendStatus(200)
  })]
}

export function accountRouter({ pool, requireSession, requireSameOrigin, requireTerms, requireAdmin, appOrigin }) {
  const router = express.Router()
  router.use(requireSession, requireTerms)
  router.get('/status', wrap(async (req, res) => {
    const result = await pool.query('SELECT status, attested_at FROM real_accounts WHERE user_address = $1', [req.address])
    res.json({ enabled: enabled(), account: result.rows[0] || null })
  }))
  router.post('/register', requireSameOrigin, wrap(async (req, res) => {
    const parsed = z.object({
      legalName: z.string().trim().min(2).max(100),
      dateOfBirth: z.iso.date(),
      adultAndEligible: z.literal(true),
    }).strict().safeParse(req.body)
    if (!parsed.success) return res.status(400).json({ error: 'Enter your legal name, date of birth and eligibility confirmation.' })
    const age = await pool.query("SELECT $1::date <= CURRENT_DATE - interval '18 years' AND $1::date >= DATE '1900-01-01' AS eligible", [parsed.data.dateOfBirth])
    if (!age.rows[0].eligible) return res.status(400).json({ error: 'You must be at least 18 to register a real account.' })
    const result = await pool.query(`INSERT INTO real_accounts (user_address, legal_name, date_of_birth)
      VALUES ($1,$2,$3) ON CONFLICT DO NOTHING RETURNING status`, [req.address, parsed.data.legalName, parsed.data.dateOfBirth])
    if (!result.rowCount) return res.status(409).json({ error: 'A real account is already registered. Contact support for changes.' })
    res.status(201).json({ status: 'PENDING' })
  }))
  router.patch('/review/:address', requireSameOrigin, requireAdmin, wrap(async (req, res) => {
    const body = z.object({ status: z.enum(['APPROVED','REJECTED']), verificationConfirmed: z.literal(true) }).strict().safeParse(req.body)
    if (!body.success) return res.status(400).json({ error: 'Confirm external identity and eligibility review first.' })
    const result = await pool.query(`UPDATE real_accounts SET status = $2, reviewed_at = now(), reviewed_by = $3
      WHERE user_address = $1 AND status = 'PENDING' RETURNING status`, [req.params.address, body.data.status, req.userEmail])
    if (!result.rowCount) return res.status(404).json({ error: 'Pending account not found.' })
    res.json(result.rows[0])
  }))
  router.get('/review', requireAdmin, wrap(async (_req, res) => {
    const result = await pool.query(`SELECT a.user_address, a.legal_name, a.date_of_birth, a.attested_at, u.email
      FROM real_accounts a JOIN users u ON u.address = a.user_address
      WHERE a.status = 'PENDING' ORDER BY a.attested_at LIMIT 100`)
    res.json({ accounts: result.rows })
  }))
  router.post('/deposits', requireSameOrigin, wrap(async (req, res) => {
    if (!enabled()) return res.status(503).json({ error: 'Real-money deposits are not enabled.' })
    const body = z.object({ amountNaira: z.number().int().min(1000).max(1000000) }).strict().safeParse(req.body)
    if (!body.success) return res.status(400).json({ error: 'Enter a whole naira amount between ₦1,000 and ₦1,000,000.' })
    const account = await pool.query('SELECT status FROM real_accounts WHERE user_address = $1', [req.address])
    if (account.rows[0]?.status !== 'APPROVED') return res.status(403).json({ error: 'Real account verification is required.' })
    const reference = 'png_' + crypto.randomBytes(16).toString('hex')
    const amount = body.data.amountNaira * 100
    await pool.query('INSERT INTO payment_deposits (reference, user_address, amount_kobo) VALUES ($1,$2,$3)', [reference, req.address, amount])
    const payment = await paystack('/transaction/initialize', { method: 'POST', body: JSON.stringify({
      email: req.userEmail, amount, currency: 'NGN', reference,
      callback_url: appOrigin + '/dashboard.html?reference=' + reference + '#/wallet',
    }) })
    const url = new URL(payment.authorization_url)
    if (url.protocol !== 'https:' || url.hostname !== 'checkout.paystack.com') throw new Error('Invalid checkout URL.')
    res.status(201).json({ reference, checkoutUrl: url.href })
  }))
  router.post('/deposits/:reference/confirm', requireSameOrigin, wrap(async (req, res) => {
    const result = await confirmDeposit(pool, req.params.reference, req.address)
    res.status(result.error ? 400 : 200).json(result)
  }))
  router.get('/deposits', wrap(async (req, res) => {
    const result = await pool.query(`SELECT reference, amount_kobo::text, status, created_at FROM payment_deposits
      WHERE user_address = $1 ORDER BY created_at DESC LIMIT 20`, [req.address])
    res.json({ deposits: result.rows })
  }))
  return router
}
