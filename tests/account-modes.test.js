import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'
import express from 'express'
import { accountRouter, paymentWebhook } from '../server/accounts.js'
import { predictionRouter } from '../server/predictions.js'
import { discoveryRouter } from '../server/discovery.js'
import { newsRouter, refreshNewsFeeds } from '../server/news.js'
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
    process.env.COMPLIANCE_GATEWAY_SECRET = 'test-gateway-secret-at-least-32-characters'
    process.env.APP_ORIGIN = 'http://localhost'
    await query(`INSERT INTO compliance_authorizations
      (singleton,paystack_reference,license_reference,operations_reference,jurisdictions,valid_until,recorded_by)
      VALUES (true,'PS-test','LIC-test','OPS-test',ARRAY['NG-FC'],now()+interval '1 year','test-admin')`)
    const location = Buffer.from(JSON.stringify({ip:'127.0.0.1',aud:'http://localhost',jurisdiction:'NG-FC',exp:Math.floor(Date.now()/1000)+60})).toString('base64url')
    const locationHeader = location + '.' + crypto.createHmac('sha256',process.env.COMPLIANCE_GATEWAY_SECRET).update(location).digest('hex')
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
    app.use('/discover', discoveryRouter({pool}))
    app.use('/production-discover', discoveryRouter({pool, includeExamples:()=>false}))
    const newsFeed = {id:'test-news',name:'Test News',topic:'Sports',url:'https://example.org/feed'}
    const newsAdmin = (req,res,next) => req.get('X-Prediction-Admin-Key')==='news-test-key' ? next() : res.status(403).json({error:'Admin required'})
    app.use('/news', newsRouter({pool,feeds:[newsFeed],requireSession:session,requireSameOrigin:allow,requireTerms:allow,requireAdmin:newsAdmin}))
    app.use((err,req,res,next)=>{ console.error(err); res.status(500).json({error:err.message}) })
    server = app.listen(0)
    await new Promise(resolve=>server.once('listening',resolve))
    const base = 'http://127.0.0.1:' + server.address().port
    await refreshNewsFeeds(pool,[newsFeed],async()=>new Response('<rss><channel><item><title>Sports event announced today</title><link>https://example.org/sports</link></item></channel></rss>'))
    const news = (await (await originalFetch(base+'/news')).json()).items
    assert.equal(news[0].topic,'Sports')
    const submission = {topic:'Music',title:'New music event announced',summary:'The event announcement is available from the source.',sourceUrl:'https://example.org/music'}
    const submitted = await originalFetch(base+'/news/submit',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(submission)})
    assert.equal(submitted.status,201)
    const pending = await submitted.json()
    assert.ok(!(await (await originalFetch(base+'/news')).json()).items.some(n=>n.id===pending.id))
    const approvePath = base+'/news/'+pending.id+'/approve'
    assert.equal((await originalFetch(approvePath,{method:'PATCH'})).status,403)
    const newsHeaders = {'Content-Type':'application/json','X-Prediction-Admin-Key':'news-test-key'}
    assert.equal((await originalFetch(approvePath,{method:'PATCH',headers:newsHeaders,body:'{}'})).status,200)
    assert.ok((await (await originalFetch(base+'/news')).json()).items.some(n=>n.id===pending.id))
    assert.equal((await originalFetch(base+'/news/'+pending.id+'/withdraw',{method:'PATCH',headers:newsHeaders,body:'{}'})).status,200)
    assert.ok(!(await (await originalFetch(base+'/news')).json()).items.some(n=>n.id===pending.id))
    await query("UPDATE news_feed_cache SET attempted_at=now()-interval '5 minutes'")
    await refreshNewsFeeds(pool,[newsFeed],async()=>{throw Error('offline')})
    const delayed = await (await originalFetch(base+'/news')).json()
    assert.equal(delayed.delayed,true)
    assert.ok(delayed.items.some(n=>n.title==='Sports event announced today'))
    async function call(path, method='GET', body, mode='DEMO') {
      const response = await originalFetch(base+path,{method,headers:{'Content-Type':'application/json','X-Account-Mode':mode,'X-Verified-Location':locationHeader},body:body===undefined?undefined:JSON.stringify(body)})
      return {code:response.status, data:await response.json()}
    }
    process.env.PREDICTION_ADMIN_EMAILS = 'test@example.com'
    process.env.PREDICTION_ADMIN_KEY = 'test-admin-key-at-least-32-characters'
    async function admin(path, body) {
      const response = await originalFetch(base+path,{method:'POST',headers:{'Content-Type':'application/json',
        'X-Prediction-Admin-Key':process.env.PREDICTION_ADMIN_KEY},body:JSON.stringify(body)})
      return {code:response.status,data:await response.json()}
    }
    const demo = await call('/predictions/wallet')
    assert.equal(demo.data.balanceKobo,'1000000')
    assert.equal((await call('/accounts/register','POST',{legalName:'Test Person',dateOfBirth:'2015-01-01',adultAndEligible:true})).code,400)
    assert.equal((await call('/predictions/wallet','GET',undefined,'REAL')).code,403)
    assert.equal((await call('/accounts/register','POST',{legalName:'Test Person',dateOfBirth:'1990-01-01',adultAndEligible:true})).code,201)
    const decision = {status:'APPROVED',reference:'KYC-test',jurisdiction:'NG-FC',
      expiresAt:new Date(Date.now()+86400000).toISOString(),checks:{identity:true,age:true,eligibility:true,aml:true}}
    assert.equal((await call('/accounts/review/test-user','PATCH',{...decision,checks:{...decision.checks,aml:false}})).code,400)
    assert.equal((await call('/accounts/review/test-user','PATCH',decision)).code,200)
    const unsigned = await originalFetch(base+'/accounts/deposits',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({amountNaira:1000})})
    assert.equal(unsigned.status,403)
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
    const customBody = {title:'Who wins the debate?',description:'Resolve using the official debate results.',
      category:'AI',closesAt:new Date(Date.now()+86400000).toISOString(),marketType:'CUSTOM',options:['Ada','Bayo','Draw'],realEnabled:true}
    assert.equal((await admin('/predictions/markets',{...customBody,options:['Ada','ada']})).code,400)
    const custom = await admin('/predictions/markets',customBody)
    assert.equal(custom.code,201)
    const customMarket = (await call('/predictions/markets')).data.markets.find(m=>m.id===custom.data.id)
    assert.deepEqual(customMarket.options.map(o=>o.label),['Ada','Bayo','Draw'])
    assert.equal((await call('/predictions/markets/'+custom.data.id+'/bets','POST',{choice:true})).code,409)
    assert.equal((await call('/predictions/markets/'+custom.data.id+'/bets','POST',{optionId:crypto.randomUUID()})).code,409)
    assert.equal((await call('/predictions/markets/'+custom.data.id+'/bets','POST',{optionId:customMarket.options[1].id})).code,201)
    assert.equal((await call('/predictions/markets/'+custom.data.id+'/bets','POST',{optionId:customMarket.options[0].id},'REAL')).code,201)
    const discovery = (await call('/discover/markets')).data.markets.find(m=>m.id===custom.data.id)
    assert.equal(discovery.participants,1)
    assert.equal(discovery.total_kobo,'100000')
    assert.equal(discovery.options[0].total_kobo,'0')
    assert.equal(discovery.options[1].total_kobo,'100000')
    assert.equal('user_address' in discovery,false)
    const activity = (await call('/discover/activity')).data.activity
    assert.equal(activity.filter(a=>a.market_id===custom.data.id).length,1)
    assert.equal(activity.find(a=>a.market_id===custom.data.id).outcome,'Bayo')
    assert.equal('user_address' in activity[0],false)
    const history = (await call('/discover/markets/'+custom.data.id+'/history')).data.history
    assert.equal(history.at(-1).shares[customMarket.options[1].id],100)
    assert.equal((await call('/discover/markets/not-a-uuid/history')).code,400)
    const snapshot = await originalFetch(base+'/discover/snapshot')
    const tag = snapshot.headers.get('etag')
    assert.ok(tag)
    const snapshotData = await snapshot.json()
    assert.ok(snapshotData.markets.some(m=>m.id===custom.data.id))
    assert.equal(snapshotData.activity.find(a=>a.market_id===custom.data.id).predictions,1)
    const unchanged = await originalFetch(base+'/discover/snapshot',{headers:{'If-None-Match':tag}})
    assert.equal(unchanged.status,304)
    const examples = (await call('/discover/markets')).data.markets.filter(m=>m.is_example)
    assert.ok(examples.length>0)
    const production = (await call('/production-discover/markets')).data.markets
    assert.ok(production.some(m=>m.id===custom.data.id))
    assert.ok(production.every(m=>!m.is_example))
    assert.equal((await call('/production-discover/markets/'+examples[0].id+'/history')).code,404)
    const updated = (await call('/predictions/markets')).data.markets.find(m=>m.id===custom.data.id)
    assert.equal(updated.options[1].total_kobo,'100000')
    assert.equal((await call('/predictions/wallet')).data.bets.find(b=>b.option_id===customMarket.options[1].id).option_label,'Bayo')
    await query("UPDATE prediction_markets SET closes_at=now()-interval '1 day' WHERE id=$1",[custom.data.id])
    assert.equal((await admin('/predictions/markets/'+custom.data.id+'/resolve',{outcome:'TRUE'})).code,409)
    assert.equal((await admin('/predictions/markets/'+custom.data.id+'/resolve',{outcome:'OPTION',optionId:customMarket.options[1].id})).data.status,'RESOLVED')
    assert.equal((await call('/accounts/controls','POST',{depositNaira:1000,stakeNaira:1000})).code,200)
    assert.equal((await call('/accounts/controls','POST',{depositNaira:2000,stakeNaira:1000})).code,409)
    assert.equal((await call('/accounts/deposits','POST',{amountNaira:1000})).code,403)
    assert.equal((await call('/accounts/exclude','POST',{period:'7D'})).code,200)
    const excludedDeposit = await call('/accounts/deposits','POST',{amountNaira:1000})
    assert.equal(excludedDeposit.code,403)
    assert.match(excludedDeposit.data.error,/self-excluded/)
    const secondMarket = (await query("INSERT INTO prediction_markets (title,description,category,closes_at,real_enabled) VALUES ('Second market','Resolution criteria','Other',now()+interval '1 day',true) RETURNING id")).rows[0].id
    assert.match((await call('/predictions/markets/'+secondMarket+'/bets','POST',{choice:true},'REAL')).data.error,/self-excluded/)
    assert.equal((await call('/accounts/exclude','POST',{period:'PERMANENT'})).code,200)
    assert.equal((await call('/accounts/exclude','POST',{period:'24H'})).code,200)
    assert.equal((await query("SELECT excluded_permanently FROM real_accounts WHERE user_address='test-user'")).rows[0].excluded_permanently,true)
    const demoMarkets = (await call('/predictions/markets')).data.markets
    const realMarkets = (await call('/predictions/markets','GET',undefined,'REAL')).data.markets
    assert.ok(demoMarkets.length > realMarkets.length)
    assert.equal(realMarkets.find(m=>m.id===market).total_kobo,'100000')
    await query('DELETE FROM compliance_authorizations')
    assert.equal((await call('/predictions/wallet','GET',undefined,'REAL')).code,200)
    assert.equal((await call('/predictions/markets/'+secondMarket+'/bets','POST',{choice:true},'REAL')).code,503)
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
