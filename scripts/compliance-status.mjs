import { pool } from '../server/db.js'
import { realMoneyConfigured } from '../server/compliance.js'

try {
  const result = await pool.query(`SELECT valid_until, jurisdictions FROM compliance_authorizations
    WHERE singleton=true AND valid_until > now()`)
  const program = result.rows[0]
  console.info(JSON.stringify({
    paymentAndGatewayConfigurationPresent: realMoneyConfigured(),
    unexpiredProgramAuthorizationRecorded: Boolean(program),
    authorizedJurisdictions: program?.jurisdictions || [],
    authorizationExpiresAt: program?.valid_until || null,
    realMoneyGateOpen: Boolean(realMoneyConfigured() && program),
    locationVerification: 'Requires a valid signed assertion on each request',
  }, null, 2))
} catch (error) {
  console.error('Compliance status unavailable:', error.message)
  process.exitCode = 1
} finally { await pool.end() }
