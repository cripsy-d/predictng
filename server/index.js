import 'dotenv/config'
import crypto from 'node:crypto'
import path from 'node:path'
import { promisify } from 'node:util'
import { fileURLToPath } from 'node:url'
import express from 'express'
import cookieParser from 'cookie-parser'
import cors from 'cors'
import helmet from 'helmet'
import { rateLimit } from 'express-rate-limit'
import { z } from 'zod'
import { pool } from './db.js'
import { predictionRouter } from './predictions.js'
import { discoveryRouter } from './discovery.js'
import { productionConfigErrors } from './config-validation.js'
import { configuredNewsFeeds, newsRouter, startNewsWorker } from './news.js'
import { accountRouter, paymentWebhook } from './accounts.js'
import { TERMS_VERSION } from '../shared/policies.js'

const app = express()
const configErrors = productionConfigErrors(process.env)
if (configErrors.length) throw new Error('Invalid production configuration: ' + configErrors.join(' '))
const newsFeeds = configuredNewsFeeds()
const production = process.env.NODE_ENV === 'production'
const appOrigin = new URL(process.env.APP_ORIGIN || 'http://localhost:5173').origin
const appHost = new URL(appOrigin).host
const port = Number(process.env.PORT || 3000)
const sessionDays = Number(process.env.SESSION_DAYS || 7)
const sessionCookie = 'w3d_session'
const emailSchema = z.string().trim().email().max(254)
const adminEmails = new Set((process.env.PREDICTION_ADMIN_EMAILS || '').split(',').map(email => email.trim().toLowerCase()).filter(Boolean))
const dirname = path.dirname(fileURLToPath(import.meta.url))
const scryptAsync = promisify(crypto.scrypt)
const passwordN = 16384
const passwordR = 8
const passwordP = 1
const resetSecret = process.env.PASSWORD_RESET_SECRET || ''
const dummyPasswordHash = `scrypt$${passwordN}$${passwordR}$${passwordP}$${crypto.createHash('sha256').update('w3d-password-dummy-salt').digest('hex').slice(0, 32)}$${'00'.repeat(64)}`

async function hashPassword(password) {
  const salt = crypto.randomBytes(16)
  const derived = await scryptAsync(password, salt, 64, { N: passwordN, r: passwordR, p: passwordP, maxmem: 64 * 1024 * 1024 })
  return `scrypt$${passwordN}$${passwordR}$${passwordP}$${salt.toString('hex')}$${Buffer.from(derived).toString('hex')}`
}

async function verifyPassword(password, encoded) {
  const [algorithm, n, r, p, saltHex, hashHex] = encoded.split('$')
  if (algorithm !== 'scrypt' || Number(n) !== passwordN || Number(r) !== passwordR || Number(p) !== passwordP || !/^[a-f0-9]{32}$/.test(saltHex) || !/^[a-f0-9]{128}$/.test(hashHex)) return false
  const expected = Buffer.from(hashHex, 'hex')
  const actual = Buffer.from(await scryptAsync(password, Buffer.from(saltHex, 'hex'), expected.length, { N: Number(n), r: Number(r), p: Number(p), maxmem: 64 * 1024 * 1024 }))
  return crypto.timingSafeEqual(actual, expected)
}

function resetCodeHash(email, code) {
  return crypto.createHmac('sha256', resetSecret).update(`${email}:${code}`).digest('hex')
}

async function sendPasswordResetEmail(email, code) {
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    signal: AbortSignal.timeout(10_000),
    headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: process.env.EMAIL_FROM,
      reply_to: process.env.EMAIL_REPLY_TO || undefined,
      to: [email],
      subject: 'Your Kawfee Odds password reset code',
      text: `Your password reset code is ${code}. It expires in 10 minutes. If you did not request this, ignore this email.`,
      html: `<p>Your Kawfee Odds password reset code is <strong>${code}</strong>.</p><p>It expires in 10 minutes. If you did not request this, ignore this email.</p>`,
    }),
  })
  if (!response.ok) throw new Error(`Email provider rejected the reset message (${response.status}).`)
}

async function issueSession(client, identityKey) {
  const token = crypto.randomBytes(32).toString('base64url')
  const expiresAt = new Date(Date.now() + sessionDays * 24 * 60 * 60_000)
  await client.query('INSERT INTO sessions (token_hash, address, expires_at) VALUES ($1, $2, $3)', [hashToken(token), identityKey, expiresAt])
  return { token, expiresAt }
}

app.disable('x-powered-by')
app.set('trust proxy', Number(process.env.TRUST_PROXY || 0))
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"], scriptSrc: ["'self'"], styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
      fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'], imgSrc: ["'self'", 'data:'],
      connectSrc: ["'self'"], objectSrc: ["'none'"], baseUri: ["'self'"], frameAncestors: ["'none'"],
    },
  },
  crossOriginEmbedderPolicy: false,
  referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
}))
app.use(cors({ origin: appOrigin, credentials: true, methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'], allowedHeaders: ['Content-Type', 'X-Prediction-Admin-Key', 'X-Account-Mode'] }))
app.post('/api/payments/paystack/webhook', ...paymentWebhook(pool))
app.use(express.json({ limit: '20kb', strict: true }))
app.use(cookieParser())

const apiLimiter = rateLimit({ windowMs: 60_000, limit: 120, standardHeaders: 'draft-7', legacyHeaders: false })
const authLimiter = rateLimit({ windowMs: 15 * 60_000, limit: 20, standardHeaders: 'draft-7', legacyHeaders: false, message: { error: 'Too many sign-in attempts. Try again later.' } })
const resetRequestLimiter = rateLimit({ windowMs: 15 * 60_000, limit: 5, standardHeaders: 'draft-7', legacyHeaders: false, message: { error: 'Too many reset requests. Try again later.' } })
const resetConfirmLimiter = rateLimit({ windowMs: 15 * 60_000, limit: 10, standardHeaders: 'draft-7', legacyHeaders: false, message: { error: 'Too many code attempts. Request a new code later.' } })
const supportLimiter = rateLimit({ windowMs: 15 * 60_000, limit: 5, standardHeaders: 'draft-7', legacyHeaders: false, message: { error: 'Too many support requests. Please try again later.' } })
const discoveryLimiter = rateLimit({ windowMs: 60_000, limit: 300, standardHeaders: 'draft-7', legacyHeaders: false })
app.use('/api/discover', discoveryLimiter, discoveryRouter({ pool }))
app.use('/api', apiLimiter)

function requireSameOrigin(req, res, next) {
  const origin = req.get('origin')
  if (origin !== appOrigin) return res.status(403).json({ error: 'Request origin is not allowed.' })
  next()
}

function asyncRoute(handler) {
  return (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next)
}

function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex')
}

function setSessionCookie(res, token) {
  res.cookie(sessionCookie, token, {
    httpOnly: true,
    secure: production || process.env.COOKIE_SECURE === 'true',
    sameSite: 'lax',
    path: '/',
    maxAge: sessionDays * 24 * 60 * 60 * 1000,
  })
}

const requireSession = asyncRoute(async (req, res, next) => {
  const token = req.cookies[sessionCookie]
  if (!token || token.length < 40 || token.length > 200) return res.status(401).json({ error: 'Sign in to continue.' })
  const result = await pool.query(`SELECT s.address, u.name, u.username, u.email FROM sessions s JOIN users u ON u.address = s.address WHERE s.token_hash = $1 AND s.expires_at > now()`, [hashToken(token)])
  if (!result.rowCount) {
    res.clearCookie(sessionCookie, { httpOnly: true, secure: production || process.env.COOKIE_SECURE === 'true', sameSite: 'lax', path: '/' })
    return res.status(401).json({ error: 'Your sign-in session has expired. Sign in again.' })
  }
  req.address = result.rows[0].address
  req.userName = result.rows[0].name
  req.userUsername = result.rows[0].username
  req.userEmail = result.rows[0].email
  next()
})

const requireAdmin = (req, res, next) => {
  const key = process.env.PREDICTION_ADMIN_KEY || ''
  const supplied = req.get('X-Prediction-Admin-Key') || ''
  const matches = key.length >= 32 && crypto.timingSafeEqual(crypto.createHash('sha256').update(key).digest(), crypto.createHash('sha256').update(supplied).digest())
  if (!adminEmails.has(String(req.userEmail || '').toLowerCase()) || !matches) return res.status(403).json({ error: 'Administrator access required.' })
  next()
}

const requireTerms = asyncRoute(async (req, res, next) => {
  const result = await pool.query('SELECT terms_version FROM users WHERE address = $1', [req.address])
  if (result.rows[0]?.terms_version !== TERMS_VERSION) return res.status(403).json({ error: 'Accept the current Terms & Conditions to continue.' })
  next()
})

app.post('/api/support', requireSameOrigin, supportLimiter, asyncRoute(async (req, res) => {
  const body = z.object({
    email: emailSchema,
    topic: z.enum(['Account access','Predictions','Privacy request','Other']),
    message: z.string().trim().min(20).max(2000),
  }).strict().safeParse(req.body)
  if (!body.success) return res.status(400).json({ error: 'Enter a valid email, topic and message of 20–2,000 characters.' })
  const result = await pool.query('INSERT INTO support_requests (email, topic, message) VALUES ($1,$2,$3) RETURNING id', [body.data.email.toLowerCase(), body.data.topic, body.data.message])
  res.status(201).json({ reference: result.rows[0].id })
}))

app.get('/api/admin/support', requireSession, requireAdmin, asyncRoute(async (_req, res) => {
  const result = await pool.query("SELECT id, email, topic, message, status, created_at FROM support_requests ORDER BY created_at DESC LIMIT 100")
  res.json({ requests: result.rows })
}))
app.patch('/api/admin/support/:id', requireSameOrigin, requireSession, requireAdmin, asyncRoute(async (req, res) => {
  const id = z.string().uuid().safeParse(req.params.id)
  if (!id.success) return res.status(400).json({ error: 'Invalid request ID.' })
  const result = await pool.query("UPDATE support_requests SET status = 'CLOSED' WHERE id = $1 RETURNING id", [id.data])
  if (!result.rowCount) return res.status(404).json({ error: 'Support request not found.' })
  res.json({ id: result.rows[0].id })
}))

app.get('/healthz', asyncRoute(async (_req, res) => {
  try {
    const schema = await pool.query("SELECT 1 FROM schema_migrations WHERE id='013_news_spotlights'")
    if (!schema.rowCount) return res.status(503).json({ status:'not_ready' })
    res.json({ status: 'ok', database: 'connected' })
  } catch { res.status(503).json({ status:'not_ready' }) }
}))

app.post('/api/auth/password-reset/request', requireSameOrigin, resetRequestLimiter, asyncRoute(async (req, res) => {
  const parsed = z.object({ email: emailSchema }).safeParse(req.body)
  if (!parsed.success) return res.status(400).json({ error: 'Enter a valid email address.' })
  if (resetSecret.length < 32 || !process.env.RESEND_API_KEY || !process.env.EMAIL_FROM) {
    return res.status(503).json({ error: 'Password reset email is not configured. Set PASSWORD_RESET_SECRET, RESEND_API_KEY, and EMAIL_FROM on the server.' })
  }
  const email = parsed.data.email.toLowerCase()
  const user = await pool.query('SELECT address FROM users WHERE lower(email) = $1 AND password_hash IS NOT NULL', [email])
  if (user.rowCount) {
    const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0')
    await pool.query(`INSERT INTO password_reset_codes (email, code_hash, expires_at, attempts, created_at)
      VALUES ($1, $2, now() + interval '10 minutes', 0, now())
      ON CONFLICT (email) DO UPDATE SET code_hash = EXCLUDED.code_hash, expires_at = EXCLUDED.expires_at, attempts = 0, created_at = now()`, [email, resetCodeHash(email, code)])
    try { await sendPasswordResetEmail(email, code) }
    catch (error) {
      await pool.query('DELETE FROM password_reset_codes WHERE email = $1', [email])
      console.error('Password reset email delivery failed:', error.message)
      return res.json({ message: 'If an account exists for that address, a reset code has been sent. The code expires in 10 minutes.' })
    }
  }
  res.json({ message: 'If an account exists for that address, a reset code has been sent. The code expires in 10 minutes.' })
}))

app.post('/api/auth/password-reset/confirm', requireSameOrigin, resetConfirmLimiter, asyncRoute(async (req, res) => {
  const parsed = z.object({ email: emailSchema, code: z.string().regex(/^\d{6}$/), password: z.string().min(12).max(128), confirmPassword: z.string().min(12).max(128) }).refine(data => data.password === data.confirmPassword).safeParse(req.body)
  if (!parsed.success) return res.status(400).json({ error: 'Enter the six-digit code and matching passwords of at least 12 characters.' })
  if (resetSecret.length < 32) return res.status(503).json({ error: 'Password reset is not configured on the server.' })
  const email = parsed.data.email.toLowerCase()
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const challenge = await client.query('SELECT code_hash, expires_at, attempts FROM password_reset_codes WHERE email = $1 FOR UPDATE', [email])
    const row = challenge.rows[0]
    if (!row || new Date(row.expires_at) <= new Date() || row.attempts >= 5) {
      await client.query('DELETE FROM password_reset_codes WHERE email = $1', [email])
      await client.query('COMMIT')
      return res.status(400).json({ error: 'That code is invalid or expired. Request a new code and try again.' })
    }
    const expected = Buffer.from(row.code_hash, 'hex')
    const actual = Buffer.from(resetCodeHash(email, parsed.data.code), 'hex')
    if (expected.length !== actual.length || !crypto.timingSafeEqual(expected, actual)) {
      const attempts = row.attempts + 1
      await client.query(attempts >= 5 ? 'DELETE FROM password_reset_codes WHERE email = $1' : 'UPDATE password_reset_codes SET attempts = $2 WHERE email = $1', attempts >= 5 ? [email] : [email, attempts])
      await client.query('COMMIT')
      return res.status(400).json({ error: 'That code is invalid or expired. Request a new code and try again.' })
    }
    const user = await client.query('SELECT address FROM users WHERE lower(email) = $1 AND password_hash IS NOT NULL FOR UPDATE', [email])
    if (!user.rowCount) {
      await client.query('DELETE FROM password_reset_codes WHERE email = $1', [email])
      await client.query('COMMIT')
      return res.status(400).json({ error: 'That code is invalid or expired. Request a new code and try again.' })
    }
    const passwordHash = await hashPassword(parsed.data.password)
    await client.query('UPDATE users SET password_hash = $2 WHERE address = $1', [user.rows[0].address, passwordHash])
    await client.query('DELETE FROM sessions WHERE address = $1', [user.rows[0].address])
    await client.query('DELETE FROM password_reset_codes WHERE email = $1', [email])
    await client.query('COMMIT')
    res.json({ message: 'Password reset. Sign in with your new password.' })
  } catch (error) { await client.query('ROLLBACK').catch(() => {}); throw error }
  finally { client.release() }
}))

app.post('/api/auth/register', requireSameOrigin, authLimiter, asyncRoute(async (req, res) => {
  const parsed = z.object({
    name: z.string().trim().min(2).max(80),
    username: z.string().trim().toLowerCase().regex(/^[a-z0-9_]{3,24}$/),
    email: emailSchema,
    phone: z.string().trim().regex(/^\+?[0-9\s().-]{7,24}$/),
    password: z.string().min(12).max(128),
    confirmPassword: z.string().min(12).max(128),
    termsAccepted: z.literal(true),
    termsVersion: z.literal(TERMS_VERSION),
  }).refine(data => data.password === data.confirmPassword, { path: ['confirmPassword'] }).safeParse(req.body)
  if (!parsed.success) return res.status(400).json({ error: 'Check your name, username, email, phone number, and password. Usernames use 3–24 letters, numbers, or underscores; passwords must be at least 12 characters and match.' })
  const { name, username, phone, password } = parsed.data
  const email = parsed.data.email.toLowerCase()
  const passwordHash = await hashPassword(password)
  const identityKey = `account:${crypto.randomUUID()}`
  const client = await pool.connect()
  let session
  try {
    await client.query('BEGIN')
    const existing = await client.query('SELECT email, username FROM users WHERE lower(email) = $1 OR lower(username) = $2', [email, username])
    if (existing.rowCount) { await client.query('ROLLBACK'); return res.status(409).json({ error: existing.rows[0].email?.toLowerCase() === email ? 'An account with this email already exists. Sign in instead.' : 'That username is already taken. Choose another one.' }) }
    await client.query('INSERT INTO users (address, name, username, email, phone, password_hash, terms_version, terms_accepted_at) VALUES ($1, $2, $3, $4, $5, $6, $7, now())', [identityKey, name, username, email, phone, passwordHash, TERMS_VERSION])
    await client.query('INSERT INTO user_activity (user_address) VALUES ($1) ON CONFLICT DO NOTHING', [identityKey])
    session = await issueSession(client, identityKey)
    await client.query('COMMIT')
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {})
    if (error.code === '23505') return res.status(409).json({ error: error.constraint === 'users_username_lower_unique' ? 'That username is already taken. Choose another one.' : 'An account with this email already exists. Sign in instead.' })
    throw error
  } finally { client.release() }
  setSessionCookie(res, session.token)
  res.status(201).json({ user: { authenticated: true, name, username, email, address: null }, expiresAt: session.expiresAt.toISOString() })
}))

app.post('/api/auth/login', requireSameOrigin, authLimiter, asyncRoute(async (req, res) => {
  const parsed = z.object({ email: emailSchema, password: z.string().min(1).max(128) }).safeParse(req.body)
  if (!parsed.success) return res.status(400).json({ error: 'Enter your email address and password.' })
  const email = parsed.data.email.toLowerCase()
  const result = await pool.query('SELECT address, name, username, email, password_hash FROM users WHERE lower(email) = $1', [email])
  const user = result.rows[0]
  const passwordMatches = await verifyPassword(parsed.data.password, user?.password_hash || dummyPasswordHash)
  if (!user || !user.password_hash || !passwordMatches) return res.status(401).json({ error: 'Email or password is incorrect.' })
  const client = await pool.connect()
  let session
  try {
    await client.query('BEGIN')
    await client.query('UPDATE users SET last_seen_at = now() WHERE address = $1', [user.address])
    await client.query('INSERT INTO user_activity (user_address) VALUES ($1) ON CONFLICT DO NOTHING', [user.address])
    session = await issueSession(client, user.address)
    await client.query('COMMIT')
  } catch (error) { await client.query('ROLLBACK').catch(() => {}); throw error } finally { client.release() }
  setSessionCookie(res, session.token)
  res.json({ user: { authenticated: true, name: user.name, username: user.username, email: user.email }, expiresAt: session.expiresAt.toISOString() })
}))

app.patch('/api/profile', requireSameOrigin, requireSession, asyncRoute(async (req, res) => {
  const parsed = z.object({
    name: z.string().trim().min(2).max(80),
    username: z.string().trim().toLowerCase().regex(/^[a-z0-9_]{3,24}$/),
  }).strict().safeParse(req.body)
  if (!parsed.success) return res.status(400).json({ error: 'Use a name of 2–80 characters and a username of 3–24 letters, numbers or underscores.' })
  try {
    const { name, username } = parsed.data
    const result = await pool.query('UPDATE users SET name = $1, username = $2 WHERE address = $3 RETURNING name, username', [name, username, req.address])
    res.json({ user: result.rows[0] })
  } catch (error) {
    if (error.code === '23505') return res.status(409).json({ error: 'That username is already taken.' })
    throw error
  }
}))

app.get('/api/auth/me', requireSession, asyncRoute(async (req, res) => {
  const result = await pool.query('SELECT name, username, email, created_at, terms_version FROM users WHERE address = $1', [req.address])
  res.json({ user: { ...result.rows[0], authenticated: true, termsAccepted: result.rows[0].terms_version === TERMS_VERSION }, termsVersion: TERMS_VERSION })
}))

app.post('/api/auth/accept-terms', requireSameOrigin, requireSession, asyncRoute(async (req, res) => {
  if (req.body?.accepted !== true || req.body?.version !== TERMS_VERSION) return res.status(400).json({ error: 'Accept the current Terms & Conditions to continue.' })
  await pool.query('UPDATE users SET terms_version = $2, terms_accepted_at = now() WHERE address = $1', [req.address, TERMS_VERSION])
  res.json({ accepted: true, version: TERMS_VERSION })
}))

app.post('/api/auth/logout', requireSameOrigin, asyncRoute(async (req, res) => {
  const token = req.cookies[sessionCookie]
  if (token) await pool.query('DELETE FROM sessions WHERE token_hash = $1', [hashToken(token)])
  res.clearCookie(sessionCookie, { httpOnly: true, secure: production || process.env.COOKIE_SECURE === 'true', sameSite: 'lax', path: '/' })
  res.status(204).end()
}))

app.get('/api/feed', asyncRoute(async (req, res) => {
  const limit = Math.min(Math.max(Number(req.query.limit) || 20, 1), 50)
  const tokenHash = req.cookies[sessionCookie] ? hashToken(req.cookies[sessionCookie]) : ''
  const result = await pool.query(`SELECT p.id, p.body, p.created_at, u.name AS author_name,
      (SELECT COUNT(*)::int FROM posts reply WHERE reply.parent_id = p.id AND reply.visibility = 'PUBLIC') AS reply_count,
      COUNT(r.user_address)::int AS reactions, BOOL_OR(mine.user_address IS NOT NULL) AS liked
    FROM posts p JOIN users u ON u.address = p.author_address LEFT JOIN post_reactions r ON r.post_id = p.id
    LEFT JOIN LATERAL (SELECT address FROM sessions WHERE token_hash = $2 AND expires_at > now()) current_session ON true
    LEFT JOIN post_reactions mine ON mine.post_id = p.id AND mine.user_address = current_session.address
    WHERE p.visibility = 'PUBLIC' AND p.parent_id IS NULL GROUP BY p.id, u.name ORDER BY p.created_at DESC, p.id DESC LIMIT $1`, [limit, tokenHash])
  res.json({ posts: result.rows })
}))

app.get('/api/feed/:id/replies', asyncRoute(async (req, res) => {
  const id = z.string().uuid().safeParse(req.params.id)
  if (!id.success) return res.status(400).json({ error: 'Invalid post ID.' })
  const result = await pool.query(`SELECT r.id, r.body, r.created_at, u.name AS author_name
    FROM posts r JOIN users u ON u.address = r.author_address JOIN posts p ON p.id = r.parent_id
    WHERE r.parent_id = $1 AND r.visibility = 'PUBLIC' AND p.visibility = 'PUBLIC'
    ORDER BY r.created_at ASC LIMIT 100`, [id.data])
  res.json({ replies: result.rows })
}))

app.post('/api/feed', requireSameOrigin, requireSession, requireTerms, asyncRoute(async (req, res) => {
  const parsed = z.object({ body: z.string().trim().min(1).max(500), parentId: z.string().uuid().optional() }).safeParse(req.body)
  if (!parsed.success) return res.status(400).json({ error: 'Posts must be between 1 and 500 characters.' })
  const result = await pool.query(`INSERT INTO posts (author_address, body, parent_id)
    SELECT $1, $2, $3::uuid WHERE $3::uuid IS NULL OR EXISTS
    (SELECT 1 FROM posts WHERE id = $3 AND visibility = 'PUBLIC' AND parent_id IS NULL)
    RETURNING id, body, created_at`, [req.address, parsed.data.body, parsed.data.parentId || null])
  if (!result.rowCount) return res.status(404).json({ error: 'The original post is unavailable.' })
  await pool.query('INSERT INTO user_activity (user_address) VALUES ($1) ON CONFLICT DO NOTHING', [req.address])
  res.status(201).json({ post: { ...result.rows[0], author_name: req.userName, reactions: 0 } })
}))

app.post('/api/feed/:id/reports', requireSameOrigin, requireSession, asyncRoute(async (req, res) => {
  const postId = z.string().uuid().safeParse(req.params.id)
  const body = z.object({ reason: z.enum(['SPAM', 'HARASSMENT', 'SCAM', 'OTHER']), details: z.string().trim().max(500).default('') }).safeParse(req.body)
  if (!postId.success || !body.success) return res.status(400).json({ error: 'Choose a valid report reason and provide at most 500 characters of context.' })
  const result = await pool.query(`INSERT INTO post_reports (post_id, reporter_address, reason, details)
    SELECT p.id, $2, $3, $4 FROM posts p WHERE p.id = $1 AND p.visibility = 'PUBLIC'
    ON CONFLICT (post_id, reporter_address) DO NOTHING RETURNING id`, [postId.data, req.address, body.data.reason, body.data.details])
  if (!result.rowCount) return res.status(409).json({ error: 'This post is unavailable, or you have already reported it.' })
  res.status(201).json({ reportId: result.rows[0].id })
}))

app.get('/api/admin/reports', requireSession, requireAdmin, asyncRoute(async (req, res) => {
  const status = z.enum(['OPEN', 'REVIEWED', 'DISMISSED', 'REMOVED']).optional().safeParse(req.query.status)
  if (!status.success) return res.status(400).json({ error: 'Invalid moderation status.' })
  const result = await pool.query(`SELECT r.id, r.post_id, r.reporter_address, r.reason, r.details, r.status, r.created_at,
      p.author_address, p.body FROM post_reports r JOIN posts p ON p.id = r.post_id
    WHERE ($1::text IS NULL OR r.status = $1) ORDER BY r.created_at ASC LIMIT 100`, [status.data || null])
  res.json({ reports: result.rows })
}))

app.patch('/api/admin/reports/:id', requireSameOrigin, requireSession, requireAdmin, asyncRoute(async (req, res) => {
  const reportId = z.string().uuid().safeParse(req.params.id)
  const body = z.object({ status: z.enum(['REVIEWED', 'DISMISSED', 'REMOVED']) }).safeParse(req.body)
  if (!reportId.success || !body.success) return res.status(400).json({ error: 'Provide a report ID and a valid review status.' })
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const updated = await client.query(`UPDATE post_reports SET status = $2, reviewed_at = now(), reviewed_by = $3
      WHERE id = $1 RETURNING post_id, status`, [reportId.data, body.data.status, req.address])
    if (!updated.rowCount) { await client.query('ROLLBACK'); return res.status(404).json({ error: 'Report not found.' }) }
    if (body.data.status === 'REMOVED') await client.query("UPDATE posts SET visibility = 'HIDDEN' WHERE id = $1", [updated.rows[0].post_id])
    await client.query('COMMIT')
    res.json({ report: updated.rows[0] })
  } catch (error) { await client.query('ROLLBACK').catch(() => {}); throw error } finally { client.release() }
}))

app.post('/api/feed/:id/reactions', requireSameOrigin, requireSession, asyncRoute(async (req, res) => {
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const removed = await client.query('DELETE FROM post_reactions WHERE post_id = $1 AND user_address = $2 RETURNING post_id', [req.params.id, req.address])
    const active = removed.rowCount ? false : Boolean((await client.query(`INSERT INTO post_reactions (post_id, user_address) VALUES ($1,$2)
      ON CONFLICT DO NOTHING RETURNING post_id`, [req.params.id, req.address])).rowCount)
    const count = await client.query('SELECT COUNT(*)::int AS count FROM post_reactions WHERE post_id = $1', [req.params.id])
    await client.query('COMMIT')
    res.json({ active, count: count.rows[0].count })
  } catch (error) { await client.query('ROLLBACK').catch(() => {}); throw error } finally { client.release() }
}))

app.use('/api/accounts', accountRouter({ pool, requireSession, requireSameOrigin, requireTerms, requireAdmin, appOrigin }))
app.use('/api/predictions', predictionRouter({ pool, requireSession, requireSameOrigin, requireTerms }))
app.use('/api/news', newsRouter({ pool, feeds:newsFeeds, requireSession, requireSameOrigin, requireTerms, requireAdmin }))
app.use('/api', (_req, res) => res.status(404).json({ error: 'API route not found.' }))

const distDir = path.resolve(dirname, '../dist')
const memberPages = new Set(['/dashboard.html', '/get_started.html', '/quests&bounties.html', '/community.html', '/governance.html', '/learn.html', '/quests', '/community', '/governance', '/learn'])
app.use(asyncRoute(async (req, res, next) => {
  if (req.method !== 'GET' || !memberPages.has(decodeURIComponent(req.path).toLowerCase())) return next()
  const token = req.cookies[sessionCookie]
  if (token && token.length >= 40 && token.length <= 200) {
    const session = await pool.query('SELECT 1 FROM sessions WHERE token_hash = $1 AND expires_at > now()', [hashToken(token)])
    if (session.rowCount) return next()
  }
  if (token) res.clearCookie(sessionCookie, { httpOnly: true, secure: production || process.env.COOKIE_SECURE === 'true', sameSite: 'lax', path: '/' })
  const nextPath = encodeURIComponent(req.originalUrl)
  return res.redirect(302, `/login.html?next=${nextPath}`)
}))
app.use(express.static(distDir, { maxAge: production ? '1h' : 0, immutable: false }))
app.use((req, res, next) => {
  if (req.method !== 'GET' || req.path.startsWith('/api/') || req.path === '/healthz') return next()
  res.sendFile(path.join(distDir, 'index.html'), error => { if (error) next(error) })
})

app.use((error, _req, res, _next) => {
  if (error?.type === 'entity.parse.failed') return res.status(400).json({ error: 'Request body is not valid JSON.' })
  if (error?.code === '23503') return res.status(404).json({ error: 'The requested community item was not found.' })
  console.error('Request failed:', error?.message || error)
  res.status(500).json({ error: 'An unexpected server error occurred.' })
})

let server
let shuttingDown = false
let stopNewsWorker = () => {}

async function startServer() {
  const timeoutMs = Math.max(1_000, Number(process.env.DB_STARTUP_TIMEOUT_MS || 30_000))
  const deadline = Date.now() + timeoutMs
  let databaseError
  let waitingLogged = false

  while (!shuttingDown && Date.now() < deadline) {
    try {
      const schema = await pool.query("SELECT 1 FROM schema_migrations WHERE id='013_news_spotlights'")
      if (!schema.rowCount) throw new Error('Run npm run db:migrate before starting the API.')
      databaseError = null
      break
    } catch (error) {
      databaseError = error
      if (!waitingLogged) {
        console.info('Waiting for the database before starting the API…')
        waitingLogged = true
      }
      const remainingMs = deadline - Date.now()
      if (remainingMs > 0) await new Promise(resolve => setTimeout(resolve, Math.min(1_000, remainingMs)))
    }
  }

  if (shuttingDown) return
  if (databaseError) {
    console.error(`API startup failed: database unavailable after ${timeoutMs}ms. Check DATABASE_URL and start PostgreSQL or PGlite. ${databaseError.message}`)
    await pool.end()
    process.exitCode = 1
    return
  }

  server = app.listen(port, '0.0.0.0', () => {
    console.info(`Kawfee Odds API listening on port ${port}; database connected.`)
    stopNewsWorker = startNewsWorker(pool, newsFeeds)
  })
  server.requestTimeout = 30_000
  server.headersTimeout = 15_000
  server.keepAliveTimeout = 5_000
  server.on('error', error => {
    console.error(`API could not listen on port ${port}: ${error.message}`)
    void pool.end()
    process.exitCode = 1
  })
}

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    shuttingDown = true
    stopNewsWorker()
    if (server) server.close(async () => { await pool.end(); process.exit(0) })
    else pool.end().finally(() => process.exit(0))
  })
}

void startServer()
