import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import { resolve } from 'node:path'

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const appOrigin = new URL(env.APP_ORIGIN || 'http://localhost:5173')
  const appPort = Number(appOrigin.port || (appOrigin.protocol === 'https:' ? 443 : 80))

  return {
    plugins: [react()],
    build: { rollupOptions: { input: {
      index: resolve(process.cwd(), 'index.html'),
      news: resolve(process.cwd(), 'news.html'),
      welcome: resolve(process.cwd(), 'web.html'),
      auth: resolve(process.cwd(), 'auth.html'),
      login: resolve(process.cwd(), 'login.html'),
      about: resolve(process.cwd(), 'about.html'),
      signup: resolve(process.cwd(), 'signup.html'),
      howItWorks: resolve(process.cwd(), 'how-it-works.html'),
      rules: resolve(process.cwd(), 'rules.html'),
      terms: resolve(process.cwd(), 'terms.html'),
      privacy: resolve(process.cwd(), 'privacy.html'),
      responsiblePlay: resolve(process.cwd(), 'responsible-play.html'),
      help: resolve(process.cwd(), 'help.html'),
      forgotPassword: resolve(process.cwd(), 'forgot-password.html'),
      getStarted: resolve(process.cwd(), 'Get_Started.html'),
      dashboard: resolve(process.cwd(), 'dashboard.html'),
      quests: resolve(process.cwd(), 'Quests&Bounties.html'),
      community: resolve(process.cwd(), 'community.html'),
      governance: resolve(process.cwd(), 'governance.html'),
      learn: resolve(process.cwd(), 'learn.html'),
    } } },
    server: {
      host: appOrigin.hostname,
      port: appPort,
      strictPort: true,
      proxy: { '/api': 'http://127.0.0.1:3000', '/healthz': 'http://127.0.0.1:3000' },
    },
  }
})

