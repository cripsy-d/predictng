import test from 'node:test'
import assert from 'node:assert/strict'
import { productionConfigErrors } from '../server/config-validation.js'

test('production configuration rejects insecure or incomplete settings', () => {
  const valid = { NODE_ENV:'production', APP_ORIGIN:'https://example.com', DATABASE_URL:'postgresql://db/app' }
  assert.deepEqual(productionConfigErrors(valid),[])
  assert.ok(productionConfigErrors({...valid, APP_ORIGIN:'http://example.com'}).length)
  assert.ok(productionConfigErrors({...valid, APP_ORIGIN:'https://example.com/path'}).length)
  assert.ok(productionConfigErrors({...valid, SESSION_DAYS:'NaN'}).length)
  assert.ok(productionConfigErrors({...valid, PREDICTION_ADMIN_EMAILS:'admin@example.com'}).length)
  assert.ok(productionConfigErrors({...valid, REAL_MONEY_ENABLED:'true'}).length)
  assert.ok(productionConfigErrors({...valid, RESEND_API_KEY:'key'}).length)
  assert.deepEqual(productionConfigErrors({NODE_ENV:'development'}),[])
})
