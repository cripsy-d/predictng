import test from 'node:test'
import assert from 'node:assert/strict'
import { configuredNewsFeeds, parseNewsFeed, safeNewsUrl } from '../server/news.js'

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
