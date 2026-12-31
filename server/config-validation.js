// Check deployment configuration without logging secret values.
export function productionConfigErrors(env) {
  if (env.NODE_ENV !== 'production') return []
  const errors = []
  try {
    const url = new URL(env.APP_ORIGIN)
    if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash)
      errors.push('APP_ORIGIN must be a public HTTPS origin without a path or credentials.')
  } catch { errors.push('APP_ORIGIN must be a valid HTTPS origin.') }
  if (!env.DATABASE_URL) errors.push('DATABASE_URL is required.')
  const days = Number(env.SESSION_DAYS || 7)
  if (!Number.isInteger(days) || days < 1 || days > 30) errors.push('SESSION_DAYS must be between 1 and 30.')
  const proxy = Number(env.TRUST_PROXY || 0)
  if (!Number.isInteger(proxy) || proxy < 0 || proxy > 10) errors.push('TRUST_PROXY must be a trusted hop count between 0 and 10.')
  const admins = (env.PREDICTION_ADMIN_EMAILS || '').trim()
  if (admins && (env.PREDICTION_ADMIN_KEY || '').length < 32) errors.push('Administrator access requires a key of at least 32 characters.')
  if (env.RESEND_API_KEY && (!env.EMAIL_FROM || (env.PASSWORD_RESET_SECRET || '').length < 32))
    errors.push('Password recovery requires EMAIL_FROM and a reset secret of at least 32 characters.')
  if (env.REAL_MONEY_ENABLED === 'true' || env.PAYSTACK_BETTING_APPROVED === 'true') {
    if (env.REAL_MONEY_ENABLED !== 'true' || env.PAYSTACK_BETTING_APPROVED !== 'true' ||
        !/^sk_live_.+/.test(env.PAYSTACK_SECRET_KEY || '') || (env.COMPLIANCE_GATEWAY_SECRET || '').length < 32)
      errors.push('Real money requires both approval flags, a live Paystack key and a gateway secret of at least 32 characters.')
  }
  return errors
}
