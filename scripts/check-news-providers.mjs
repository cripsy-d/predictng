import 'dotenv/config'
import { configuredNewsFeeds, fetchNewsItems } from '../server/news.js'

try {
  const feeds = configuredNewsFeeds().filter(feed=>feed.provider)
  let failed = false
  for (const provider of ['benzinga','nan']) {
    const feed = feeds.find(f=>f.provider === provider)
    if (!feed) {
      console.log(provider + ': disabled — configure credentials and publication rights')
      failed = true
      continue
    }
    try {
      const items = await fetchNewsItems(feed)
      if (!items.length) throw Error('No usable headlines.')
      console.log(provider + ': connected (' + items.length + ' usable headlines)')
    } catch {
      console.log(provider + ': unavailable or no usable headlines')
      failed = true
    }
  }
  if (failed) process.exitCode = 1
} catch {
  console.error('News provider configuration is invalid. Check the server environment.')
  process.exitCode = 1
}
