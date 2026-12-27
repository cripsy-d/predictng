import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'
import express from 'express'
import { accountRouter, paymentWebhook } from '../server/accounts.js'
import { predictionRouter } from '../server/predictions.js'
import crypto from 'node:crypto'

test('demo and verified real balances remain separate', async () => {
  const db = new PGlite()
  const originalFetch = globalThis.fetch
  const originalEnv = { ...process.env }
  let server
  try {
    for (const file of (await readdir('server/migrations')).filter(f => /^\d+_.+\.sql$/.test(f)).sort()) {
      await db.exec(await readFile('server/migrations/' + file, 'utf8'))
    }
    const query = async (sql, args = []) => {
      const result = await db.query(sql, args)
      return { ...result, rowCount: result.rows.length || result.affectedRows || 0 }
    }
    const pool = { query, connect: async () => ({ query, release() {} }) }
    await query("INSERT INTO users (address,email) VALUES ('test-user','test@example.com')")
    process.env.REAL_MONEY_ENABLED = 'true'
    process.env.PAYSTACK_BETTING_APPROVED = 'true'
    process.env.PAYSTACK_SECRET_KEY = 'sk_test_example'
    process.env.NODE_ENV = 'test'
    const payments = new Map()
    globalThis.fetch = async (url, options) => {
      if (!String(url).startsWith('https://api.paystack.co/')) return originalFetch(url, options)
      if (String(url).endsWith('/initialize')) {
        const body = JSON.parse(options.body)
        payments.set(body.reference, { ...body, status:'success', customer:{email:body.email} })
        return Response.json({ status:true, data:{authorization_url:'https://checkout.paystack.com/test'} })
      }
      const reference = String(url).split('/').at(-1)
      return Response.json({ status:true, data:payments.get(reference) })
    }
    const app = express()
    app.post('/webhook', ...paymentWebhook(pool))
    app.use(express.json())
    const session = (req,res,next) => { req.address='test-user'; req.userEmail='test@example.com'; next() }
    const allow = (req,res,next) => next()
    app.use('/accounts', accountRouter({pool, requireSession:session, requireSameOrigin:allow, requireTerms:allow, requireAdmin:allow, appOrigin:'http://localhost'}))
    app.use('/predictions', predictionRouter({pool,requireSession:session,requireSameOrigin:allow,requireTerms:allow}))
    app.use((err,req,res,next)=>{ console.error(err); res.status(500).json({error:err.message}) })
    server = app.listen(0)
    await new Promise(resolve=>server.once('listening',resolve))
    const base = 'http://127.0.0.1:' + server.address().port
    async function call(path, method='GET', body, mode='DEMO') {
      const response = await originalFetch(base+path,{method,headers:{'Content-Type':'application/json','X-Account-Mode':mode},body:body===undefined?undefined:JSON.stringify(body)})
      return {code:response.status, data:await response.json()}
    }
    const demo = await call('/predictions/wallet')
    assert.equal(demo.data.balanceKobo,'1000000')
    assert.equal((await call('/accounts/register','POST',{legalName:'Test Person',dateOfBirth:'2015-01-01',adultAndEligible:true})).code,400)
    assert.equal((await call('/predictions/wallet','GET',undefined,'REAL')).code,403)
    assert.equal((await call('/accounts/register','POST',{legalName:'Test Person',dateOfBirth:'1990-01-01',adultAndEligible:true})).code,201)
    await query("UPDATE real_accounts SET status='APPROVED' WHERE user_address='test-user'")
    assert.equal((await call('/predictions/wallet','GET',undefined,'REAL')).data.balanceKobo,'0')
    const market = (await query("INSERT INTO prediction_markets (title,description,category,closes_at,real_enabled) VALUES ('Test market','Resolution criteria','Other',now()+interval '1 day',true) RETURNING id")).rows[0].id
    assert.equal((await call('/predictions/markets/'+market+'/bets','POST',{choice:true},'REAL')).code,409)
    const deposit = await call('/accounts/deposits','POST',{amountNaira:2000})
    assert.equal(deposit.code,201)
    const ref = deposit.data.reference
    const payment = payments.get(ref)
    payment.amount += 1
    assert.equal((await call('/accounts/deposits/'+ref+'/confirm','POST',{})).code,400)
    payment.amount -= 1
    assert.equal((await call('/accounts/deposits/'+ref+'/confirm','POST',{})).data.status,'CREDITED')
    assert.equal((await call('/accounts/deposits/'+ref+'/confirm','POST',{})).data.status,'CREDITED')
    const raw = JSON.stringify({event:'charge.success',data:{reference:ref}})
    const signature = crypto.createHmac('sha512',process.env.PAYSTACK_SECRET_KEY).update(raw).digest('hex')
    assert.equal((await originalFetch(base+'/webhook',{method:'POST',headers:{'Content-Type':'application/json','x-paystack-signature':signature},body:raw})).status,200)
    assert.equal((await originalFetch(base+'/webhook',{method:'POST',headers:{'Content-Type':'application/json','x-paystack-signature':'bad'},body:raw})).status,401)
    assert.equal((await call('/predictions/markets/'+market+'/bets','POST',{choice:true},'REAL')).code,201)
    assert.equal((await call('/predictions/wallet','GET',undefined,'REAL')).data.balanceKobo,'100000')
    assert.equal((await call('/predictions/wallet')).data.balanceKobo,'1000000')
    assert.equal((await call('/predictions/markets/'+market+'/bets','POST',{choice:false})).code,201)
    assert.equal((await call('/predictions/wallet')).data.balanceKobo,'900000')
    assert.equal((await query("SELECT count(*)::int AS n FROM prediction_ledger WHERE kind='DEPOSIT'")).rows[0].n,1)
    const demoMarkets = (await call('/predictions/markets')).data.markets
    const realMarkets = (await call('/predictions/markets','GET',undefined,'REAL')).data.markets
    assert.ok(demoMarkets.length > realMarkets.length)
    assert.equal(realMarkets.find(m=>m.id===market).total_kobo,'100000')
    await query("UPDATE prediction_markets SET closes_at=now()-interval '1 day' WHERE id=$1",[market])
    assert.equal((await call('/predictions/markets/'+market+'/resolve','POST',{outcome:'TRUE'})).code,403)
    // Settlement requires an administrator, which this test session is not.
  } finally {
    if (server) await new Promise(resolve=>server.close(resolve))
    globalThis.fetch = originalFetch
    for (const key of Object.keys(process.env)) if (!(key in originalEnv)) delete process.env[key]
    Object.assign(process.env,originalEnv)
    await db.close()
  }
})
