import crypto from 'node:crypto'
import { isIP } from 'node:net'

export function realMoneyConfigured() {
  const production = process.env.NODE_ENV === 'production'
  try {
    const origin = new URL(process.env.APP_ORIGIN)
    return process.env.REAL_MONEY_ENABLED === 'true' && process.env.PAYSTACK_BETTING_APPROVED === 'true' &&
      (production ? /^sk_live_./.test(process.env.PAYSTACK_SECRET_KEY || '') : /^sk_test_./.test(process.env.PAYSTACK_SECRET_KEY || '')) &&
      (!production || origin.protocol === 'https:') && (process.env.COMPLIANCE_GATEWAY_SECRET || '').length >= 32
  } catch { return false }
}

export async function programAuthorization(db) {
  if (!realMoneyConfigured()) return null
  const result = await db.query(`SELECT jurisdictions FROM compliance_authorizations
    WHERE singleton = true AND valid_until > now() FOR SHARE`)
  return result.rows[0] || null
}

// The trusted ingress must strip client-supplied headers and sign its verified location.
// The assertion is short-lived and bound to the client IP and application origin.
export function verifiedLocation(req) {
  const secret = process.env.COMPLIANCE_GATEWAY_SECRET || ''
  const header = req.get('X-Verified-Location') || ''
  if (secret.length < 32 || header.length > 1024) return null
  const [payload, signature, extra] = header.split('.')
  if (extra || !payload || !/^[A-Za-z0-9_-]+$/.test(payload) || !/^[a-f0-9]{64}$/i.test(signature || '')) return null
  const expected = crypto.createHmac('sha256', secret).update(payload).digest()
  if (!crypto.timingSafeEqual(expected, Buffer.from(signature, 'hex'))) return null
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'))
    const normalize = ip => String(ip || '').replace(/^::ffff:/, '')
    const ip = normalize(req.ip)
    const now = Math.floor(Date.now() / 1000)
    if (!isIP(ip) || normalize(data.ip) !== ip || data.aud !== new URL(process.env.APP_ORIGIN).origin ||
        !Number.isSafeInteger(data.exp) || data.exp <= now || data.exp > now + 120 ||
        !/^NG-[A-Z]{2}$/.test(data.jurisdiction || '')) return null
    return data.jurisdiction
  } catch { return null }
}

export async function realAccess(db, req, account) {
  const authorization = await programAuthorization(db)
  if (!authorization) return 'Real money is not authorized.'
  const jurisdiction = verifiedLocation(req)
  if (!jurisdiction || !authorization.jurisdictions.includes(jurisdiction)) return 'Verified location in an authorized jurisdiction is required.'
  if (!account || account.status !== 'APPROVED' || !account.verification_reference ||
      !account.verification_expires_at || new Date(account.verification_expires_at) <= new Date() ||
      account.verified_jurisdiction !== jurisdiction) return 'Current account verification for this jurisdiction is required.'
  if (account.excluded_permanently || (account.excluded_until && new Date(account.excluded_until) > new Date())) {
    return 'Your real account is self-excluded.'
  }
  return null
}

export async function complianceEvent(db, address, actor, event, details = {}) {
  await db.query('INSERT INTO compliance_events (user_address, actor, event, details) VALUES ($1,$2,$3,$4::jsonb)',
    [address, actor, event, JSON.stringify(details)])
}

export async function lockRealAccount(db, address) {
  const result = await db.query('SELECT * FROM real_accounts WHERE user_address = $1 FOR UPDATE', [address])
  return result.rows[0] || null
}
