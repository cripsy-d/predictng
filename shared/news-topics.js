export const NEWS_TOPICS = ['Trending','Music','Politics','Sports','Technology','Entertainment','Business','Science']
export const newsTopicForCategory = category => ({
  Sports:'Sports', Politics:'Politics', Technology:'Technology', AI:'Technology',
  Music:'Music', Entertainment:'Entertainment', Culture:'Entertainment', Companies:'Business',
  Shares:'Business', Business:'Business', Economics:'Business', Science:'Science',
})[category] || 'Trending'
