import express from 'express'
import crypto from 'node:crypto'
import { z } from 'zod'
import { realMoneyConfigured, programAuthorization, verifiedLocation, realAccess, lockRealAccount, complianceEvent } from './compliance.js'

const wrap = fn => (req, res, next) => Promise.resolve(fn(req, res)).catch(next)
const secret = () => process.env.PAYSTACK_SECRET_KEY || ''
const referenceSchema = z.string().regex(/^png_[a-f0-9]{32}$/)
const evidence = z.string().trim().regex(/^[A-Za-z0-9][A-Za-z0-9._/-]{2,99}$/)

async function accountTransaction(pool, fn) {
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const result = await fn(client)
    await client.query('COMMIT')
    return result
  } catch (error) {
    await client.query('ROLLBACK').catch(()=>{})
    throw error
  } finally { client.release() }
}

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
    await complianceEvent(client, deposit.user_address, 'payment-provider', 'DEPOSIT_CREDITED', { reference, amountKobo:deposit.amount_kobo })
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
  router.use(requireSession)
  router.get('/status', wrap(async (req, res) => {
    const result = await pool.query(`SELECT status, attested_at, deposit_limit_kobo::text, stake_limit_kobo::text,
      excluded_until, excluded_permanently, verification_expires_at FROM real_accounts WHERE user_address = $1`, [req.address])
    const authorization = await programAuthorization(pool)
    const location = verifiedLocation(req)
    res.json({ enabled: Boolean(authorization), locationAllowed: Boolean(location && authorization?.jurisdictions.includes(location)),
      account: result.rows[0] || null })
  }))
  router.post('/register', requireSameOrigin, requireTerms, wrap(async (req, res) => {
    const parsed = z.object({
      legalName: z.string().trim().min(2).max(100),
      dateOfBirth: z.iso.date(),
      adultAndEligible: z.literal(true),
    }).strict().safeParse(req.body)
    if (!parsed.success) return res.status(400).json({ error: 'Enter your legal name, date of birth and eligibility confirmation.' })
    const age = await pool.query("SELECT $1::date <= CURRENT_DATE - interval '18 years' AND $1::date >= DATE '1900-01-01' AS eligible", [parsed.data.dateOfBirth])
    if (!age.rows[0].eligible) return res.status(400).json({ error: 'You must be at least 18 to register a real account.' })
    const created = await accountTransaction(pool, async client => {
      const result = await client.query(`INSERT INTO real_accounts (user_address, legal_name, date_of_birth)
        VALUES ($1,$2,$3) ON CONFLICT DO NOTHING RETURNING status`, [req.address, parsed.data.legalName, parsed.data.dateOfBirth])
      if (result.rowCount) await complianceEvent(client, req.address, req.userEmail, 'ACCOUNT_REGISTERED')
      return result.rowCount > 0
    })
    if (!created) return res.status(409).json({ error: 'A real account is already registered. Contact support for changes.' })
    res.status(201).json({ status: 'PENDING' })
  }))
  router.patch('/review/:address', requireSameOrigin, requireTerms, requireAdmin, wrap(async (req, res) => {
    const body = z.object({
      status: z.enum(['APPROVED','REJECTED','SUSPENDED']), reference: evidence,
      jurisdiction: z.string().regex(/^NG-[A-Z]{2}$/).optional(),
      expiresAt: z.iso.datetime().optional(),
      checks: z.object({ identity:z.boolean(), age:z.boolean(), eligibility:z.boolean(), aml:z.boolean() }).strict().optional(),
    }).strict().safeParse(req.body)
    if (!body.success) return res.status(400).json({ error: 'Provide a review reference and valid decision.' })
    const b = body.data
    if (b.status === 'APPROVED') {
      const program = await pool.query('SELECT jurisdictions FROM compliance_authorizations WHERE singleton = true AND valid_until > now()')
      const expiry = new Date(b.expiresAt || '')
      if (!b.jurisdiction || !program.rows[0]?.jurisdictions.includes(b.jurisdiction) ||
          !Number.isFinite(expiry.getTime()) || expiry <= new Date() || expiry > new Date(Date.now()+366*86400000) ||
          !b.checks || !Object.values(b.checks).every(Boolean)) {
        return res.status(400).json({ error: 'Approval requires all external checks, an authorized jurisdiction and a future expiry within one year.' })
      }
    }
    const result = await accountTransaction(pool, async client => {
      const account = await lockRealAccount(client, req.params.address)
      if (!account || (b.status !== 'SUSPENDED' && !(b.status === 'APPROVED' && ['PENDING','SUSPENDED','APPROVED'].includes(account.status)) &&
          !(b.status === 'REJECTED' && account.status === 'PENDING'))) return null
      await client.query(`UPDATE real_accounts SET status=$2, reviewed_at=now(), reviewed_by=$3,
        verification_reference=$4, verified_jurisdiction=$5, verification_expires_at=$6 WHERE user_address=$1`,
      [req.params.address, b.status, req.userEmail, b.reference, b.jurisdiction || null, b.expiresAt || null])
      await complianceEvent(client, req.params.address, req.userEmail, 'ACCOUNT_' + b.status,
        { reference:b.reference, jurisdiction:b.jurisdiction, expiresAt:b.expiresAt, checks:b.checks })
      return { status:b.status }
    })
    if (!result) return res.status(409).json({ error: 'Account not found or decision no longer applies.' })
    res.json(result)
  }))
  router.get('/review', requireTerms, requireAdmin, wrap(async (_req, res) => {
    const result = await pool.query(`SELECT a.user_address, a.legal_name, a.date_of_birth, a.attested_at, a.status, u.email
      FROM real_accounts a JOIN users u ON u.address = a.user_address
      WHERE a.status IN ('PENDING','APPROVED','SUSPENDED') ORDER BY a.attested_at LIMIT 100`)
    res.json({ accounts: result.rows })
  }))
  router.get('/audit', requireTerms, requireAdmin, wrap(async (_req, res) => {
    const result = await pool.query(`SELECT id, user_address, actor, event, details, created_at
      FROM compliance_events ORDER BY created_at DESC LIMIT 100`)
    res.json({ events: result.rows })
  }))
  router.post('/controls', requireSameOrigin, wrap(async (req, res) => {
    const body = z.object({ depositNaira:z.number().int().min(1).max(10000),
      stakeNaira:z.number().int().min(1).max(5000) }).strict().safeParse(req.body)
    if (!body.success) return res.status(400).json({ error: 'Enter valid daily limits within the platform maximums.' })
    const result = await accountTransaction(pool, async client => {
      const account = await lockRealAccount(client, req.address)
      if (!account || BigInt(body.data.depositNaira*100) > BigInt(account.deposit_limit_kobo) ||
          BigInt(body.data.stakeNaira*100) > BigInt(account.stake_limit_kobo)) return false
      await client.query('UPDATE real_accounts SET deposit_limit_kobo=$2, stake_limit_kobo=$3 WHERE user_address=$1',
        [req.address, body.data.depositNaira*100, body.data.stakeNaira*100])
      await complianceEvent(client, req.address, req.userEmail, 'LIMITS_LOWERED', body.data)
      return true
    })
    if (!result) return res.status(409).json({ error: 'Limits can only be lowered. Contact support for assistance.' })
    res.json({ status:'SAVED' })
  }))
  router.post('/exclude', requireSameOrigin, wrap(async (req, res) => {
    const body = z.object({ period:z.enum(['24H','7D','30D','PERMANENT']) }).strict().safeParse(req.body)
    if (!body.success) return res.status(400).json({ error: 'Choose an exclusion period.' })
    const days = { '24H':1, '7D':7, '30D':30, PERMANENT:0 }[body.data.period]
    const result = await accountTransaction(pool, async client => {
      const account = await lockRealAccount(client, req.address)
      if (!account) return false
      await client.query(`UPDATE real_accounts SET excluded_permanently=excluded_permanently OR $2,
        excluded_until=CASE WHEN $2 THEN excluded_until ELSE GREATEST(COALESCE(excluded_until,now()), now()+($3 * interval '1 day')) END
        WHERE user_address=$1`, [req.address, days === 0, days])
      await complianceEvent(client, req.address, req.userEmail, 'SELF_EXCLUSION', body.data)
      return true
    })
    if (!result) return res.status(404).json({ error: 'Real account not found.' })
    res.json({ status:'EXCLUDED' })
  }))
  router.post('/deposits', requireSameOrigin, requireTerms, wrap(async (req, res) => {
    if (!realMoneyConfigured()) return res.status(503).json({ error: 'Real-money deposits are not enabled.' })
    const body = z.object({ amountNaira: z.number().int().min(1000).max(1000000) }).strict().safeParse(req.body)
    if (!body.success) return res.status(400).json({ error: 'Enter a whole naira amount between ₦1,000 and ₦1,000,000.' })
    const reference = 'png_' + crypto.randomBytes(16).toString('hex')
    const amount = body.data.amountNaira * 100
    const denied = await accountTransaction(pool, async client => {
      const account = await lockRealAccount(client, req.address)
      const error = await realAccess(client, req, account)
      if (error) return error
      const used = await client.query(`SELECT COALESCE(sum(amount_kobo),0)::text AS total FROM payment_deposits
        WHERE user_address=$1 AND created_at > now()-interval '24 hours'`, [req.address])
      if (BigInt(used.rows[0].total)+BigInt(amount) > BigInt(account.deposit_limit_kobo)) return 'Your rolling 24-hour deposit limit would be exceeded.'
      await client.query('INSERT INTO payment_deposits (reference, user_address, amount_kobo) VALUES ($1,$2,$3)', [reference, req.address, amount])
      await complianceEvent(client, req.address, req.userEmail, 'DEPOSIT_INITIATED', { reference, amountKobo:amount })
      return null
    })
    if (denied) return res.status(403).json({ error: denied })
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
