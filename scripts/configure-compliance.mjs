import { parseArgs } from 'node:util'
import { pool } from '../server/db.js'
import { complianceEvent } from '../server/compliance.js'

const { values } = parseArgs({ options: {
  action: { type: 'string' }, 'paystack-reference': { type: 'string' },
  'license-reference': { type: 'string' }, 'operations-reference': { type: 'string' },
  jurisdictions: { type: 'string' }, 'valid-until': { type: 'string' }, actor: { type: 'string' },
} })
const reference = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9._/-]{2,99}$/.test(value)
const regions = (values.jurisdictions || '').split(',').map(x=>x.trim()).filter(Boolean)
const expiry = new Date(values['valid-until'] || '')
if (!reference(values.actor) || !['record','revoke'].includes(values.action) ||
    (values.action === 'record' && (!reference(values['paystack-reference']) ||
      !reference(values['license-reference']) || !reference(values['operations-reference']) ||
      !regions.length || regions.some(x=>!/^NG-[A-Z]{2}$/.test(x)) ||
      !Number.isFinite(expiry.getTime()) || expiry <= new Date()))) {
  console.error('Provide --action=record or revoke and --actor. Recording also requires approval references, jurisdictions and a future valid-until date.')
  await pool.end()
  process.exit(1)
}
const client = await pool.connect()
try {
  await client.query('BEGIN')
  if (values.action === 'revoke') {
    await client.query('DELETE FROM compliance_authorizations WHERE singleton = true')
  } else {
    await client.query(`INSERT INTO compliance_authorizations
      (singleton, paystack_reference, license_reference, operations_reference, jurisdictions, valid_until, recorded_by)
      VALUES (true,$1,$2,$3,$4,$5,$6) ON CONFLICT (singleton) DO UPDATE SET
      paystack_reference=EXCLUDED.paystack_reference, license_reference=EXCLUDED.license_reference,
      operations_reference=EXCLUDED.operations_reference, jurisdictions=EXCLUDED.jurisdictions,
      valid_until=EXCLUDED.valid_until, recorded_by=EXCLUDED.recorded_by, recorded_at=now()`,
    [values['paystack-reference'], values['license-reference'], values['operations-reference'], [...new Set(regions)], expiry, values.actor])
  }
  await complianceEvent(client, null, values.actor, 'PROGRAM_' + values.action.toUpperCase(),
    values.action === 'record' ? { jurisdictions: regions, validUntil: expiry.toISOString(),
      paystackReference:values['paystack-reference'], licenseReference:values['license-reference'],
      operationsReference:values['operations-reference'] } : {})
  await client.query('COMMIT')
  console.info('Compliance authorization ' + values.action + ' recorded.')
} catch (error) {
  await client.query('ROLLBACK').catch(()=>{})
  console.error('Compliance configuration failed:', error.message)
  process.exitCode = 1
} finally { client.release(); await pool.end() }
