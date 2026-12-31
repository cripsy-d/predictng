import test from 'node:test'
import assert from 'node:assert/strict'
import { configuredNewsFeeds, fetchNewsItems, parseBenzingaNews, parseNewsFeed, safeNewsUrl } from '../server/news.js'

test('news configuration and feed parsing are safe by default', () => {
  assert.deepEqual(configuredNewsFeeds({NODE_ENV:'production'}),[])
  assert.deepEqual(configuredNewsFeeds({NODE_ENV:'production',NEWS_FEEDS_JSON:'[]'}),[])
  assert.ok(configuredNewsFeeds({NODE_ENV:'development'}).length)
  assert.throws(()=>configuredNewsFeeds({NEWS_FEEDS_JSON:'bad json'}))
  for (const url of ['javascript:alert(1)','http://example.org','https://127.0.0.1','https://localhost','https://user@example.org'])
    assert.equal(safeNewsUrl(url),null)
  const feed = {id:'arts',name:'Example News',topic:'Entertainment',classifyMusic:true}
  const xml = '<rss><channel><item><title>New album &amp; concert announced</title><link>https://example.org/story?a=1&amp;b=2</link><pubDate>Mon, 01 Jan 2024 12:00:00 GMT</pubDate></item></channel></rss>'
  const items = parseNewsFeed(xml,feed)
  assert.equal(items[0].topic,'Music')
  assert.equal(items[0].title,'New album & concert announced')
  assert.equal(items[0].url,'https://example.org/story?a=1&b=2')
  assert.throws(()=>parseNewsFeed('<!DOCTYPE rss><rss/>',feed))
  assert.deepEqual(parseNewsFeed('<rss><channel><item><title>Unsafe link story</title><link>javascript:bad</link></item></channel></rss>',feed),[])
})

test('licensed providers require explicit configuration and do not expose credentials in feed definitions', () => {
  assert.throws(()=>configuredNewsFeeds({BENZINGA_NEWS_LICENSED:'true'}))
  assert.throws(()=>configuredNewsFeeds({NAN_NEWS_LICENSED:'true',NAN_NEWS_FEED_URL:'http://localhost'}))
  const feeds = configuredNewsFeeds({NODE_ENV:'development', BENZINGA_NEWS_LICENSED:'true',
    BENZINGA_API_KEY:'secret-test', BENZINGA_NEWS_CHANNEL:'Prediction Markets',
    NAN_NEWS_LICENSED:'true', NAN_NEWS_FEED_URL:'https://nannews.ng/feed/'})
  assert.deepEqual(feeds.map(f=>f.provider),['benzinga','nan'])
  assert.ok(!JSON.stringify(feeds).includes('secret-test'))
})

test('Benzinga requests the configured channel and retains only attributed metadata', async () => {
  const feed = {provider:'benzinga', name:'Benzinga', channel:'Prediction Markets'}
  const article = {title:'Football tournament final announced',url:'https://www.benzinga.com/news/story',
    created:'Wed, 17 May 2017 14:20:15 -0400',channels:[{name:'Sports'}],body:'Licensed article body'}
  const fetcher = async (url, options) => {
    const parsed = new URL(url)
    assert.equal(parsed.origin,'https://api.benzinga.com')
    assert.equal(parsed.searchParams.get('token'),'test-key')
    assert.equal(parsed.searchParams.get('channels'),'Prediction Markets')
    assert.equal(options.redirect,'error')
    return new Response(JSON.stringify([article]))
  }
  const items = await fetchNewsItems(feed,fetcher,{BENZINGA_API_KEY:'test-key'})
  assert.equal(items[0].topic,'Sports')
  assert.equal(items[0].source,'Benzinga')
  assert.ok(!JSON.stringify(items).includes(article.body))
  assert.deepEqual(parseBenzingaNews([{...article,url:'javascript:bad'}],feed),[])
  await assert.rejects(fetchNewsItems(feed,async()=>{throw Error('secret-test')},{BENZINGA_API_KEY:'test-key'}),
    error=>!error.message.includes('secret-test'))
})

test('authorized NAN feeds support bearer authentication and topic classification', async () => {
  const feed = {provider:'nan',name:'News Agency of Nigeria',url:'https://nannews.ng/feed/',classifyTopics:true}
  const items = await fetchNewsItems(feed,async (url,options)=>{
    assert.equal(url,feed.url)
    assert.equal(options.headers.Authorization,'Bearer test-token')
    return new Response('<rss><channel><item><title>Election results announced in Abuja</title><link>https://nannews.ng/story</link></item></channel></rss>')
  },{NAN_NEWS_BEARER_TOKEN:'test-token'})
  assert.equal(items[0].topic,'Politics')
  assert.equal(items[0].source,'News Agency of Nigeria')
})
