import 'dotenv/config'
import { spawn } from 'node:child_process'
import net from 'node:net'
import { setTimeout as delay } from 'node:timers/promises'
import { resolve } from 'node:path'
import pg from 'pg'

const { Pool } = pg
const node = process.execPath
const env = process.env
const appOrigin = new URL(env.APP_ORIGIN || 'http://localhost:5173')
const appHost = appOrigin.hostname.replace(/^\[|\]$/g, '')
const appPort = Number(appOrigin.port || (appOrigin.protocol === 'https:' ? 443 : 80))
const apiPort = Number(env.PORT || 3000)
const databaseUrl = new URL(env.DATABASE_URL || 'postgresql://postgres:postgres@127.0.0.1:5432/postgres')
const databaseHost = databaseUrl.hostname.replace(/^\[|\]$/g, '')
const databasePort = Number(databaseUrl.port || 5432)
const localHosts = new Set(['localhost', '127.0.0.1', '::1'])
const running = new Set()
let setupProcess
let stopping = false

if (appOrigin.protocol !== 'http:') throw new Error('Local development requires an HTTP APP_ORIGIN.')
if (!localHosts.has(appHost) && !appHost.startsWith('127.')) {
  throw new Error('The local development stack requires APP_ORIGIN to use localhost or a loopback address.')
}

function spawnNode(label, args, childEnv = env) {
  const child = spawn(node, args, { stdio: 'inherit', env: childEnv })
  running.add(child)
  child.once('error', error => {
    console.error(`${label} could not start: ${error.message}`)
    stopAll(1)
  })
  child.once('exit', (code, signal) => {
    running.delete(child)
    if (!stopping) {
      console.error(`${label} stopped${signal ? ` after ${signal}` : ` with exit code ${code ?? 1}`}.`)
      stopAll(code ?? 1)
    }
  })
  return child
}

function stopAll(code = 0) {
  if (stopping) return
  stopping = true
  for (const child of running) child.kill('SIGTERM')
  if (setupProcess && setupProcess.exitCode === null) setupProcess.kill('SIGTERM')
  process.exitCode = code
}

for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => stopAll(0))

async function databaseIsReady() {
  const pool = new Pool({ connectionString: databaseUrl.toString(), max: 1, connectionTimeoutMillis: 1_000 })
  try {
    await pool.query('SELECT 1')
    return true
  } catch {
    return false
  } finally {
    await pool.end()
  }
}

async function databasePortIsOpen() {
  return new Promise(resolvePromise => {
    const socket = net.createConnection({ host: databaseHost, port: databasePort })
    let settled = false
    const finish = isOpen => {
      if (settled) return
      settled = true
      socket.destroy()
      resolvePromise(isOpen)
    }
    socket.setTimeout(350, () => finish(false))
    socket.once('connect', () => finish(true))
    socket.once('error', () => finish(false))
  })
}

async function waitForDatabase(timeoutMs) {
  const expiresAt = Date.now() + timeoutMs
  let lastLogAt = 0
  while (Date.now() < expiresAt && !stopping) {
    if (await databaseIsReady()) return
    if (Date.now() - lastLogAt > 4_000) {
      console.info(`Waiting for database at ${databaseHost}:${databasePort}…`)
      lastLogAt = Date.now()
    }
    await delay(500)
  }
  if (!stopping) throw new Error(`Database did not become ready at ${databaseHost}:${databasePort}. Check DATABASE_URL and the local database process.`)
}

async function runOnce(label, scriptPath) {
  await new Promise((resolvePromise, reject) => {
    setupProcess = spawn(node, [resolve(scriptPath)], { stdio: 'inherit', env })
    setupProcess.once('error', error => { setupProcess = null; reject(error) })
    setupProcess.once('exit', code => {
      setupProcess = null
      code === 0 ? resolvePromise() : reject(new Error(`${label} failed with exit code ${code ?? 1}.`))
    })
  })
}

try {
  if (!(await databaseIsReady())) {
    if (!localHosts.has(databaseHost) && !databaseHost.startsWith('127.')) {
      throw new Error(`Database at ${databaseHost}:${databasePort} is unreachable. Local PGlite only starts for loopback database addresses.`)
    }
    const databasePortOccupied = await databasePortIsOpen()
    if (databasePortOccupied) {
      console.info(`Database port ${databasePort} already has a listener; waiting for PostgreSQL readiness before starting another database.`)
    } else {
      const databaseEnv = { ...env, PGLITE_HOST: databaseHost, PGLITE_PORT: String(databasePort) }
      spawnNode('Local database', [resolve('scripts/local-db.mjs')], databaseEnv)
    }
    await waitForDatabase(Number(env.DB_STARTUP_TIMEOUT_MS || 30_000))
  } else {
    console.info(`Using the ready database at ${databaseHost}:${databasePort}.`)
  }

  await runOnce('Database migrations', 'server/migrate.js')
  await runOnce('Database seed', 'server/seed.js')
  if (stopping) process.exit(0)

  console.info(`Starting API on port ${apiPort} and Vite at ${appOrigin.origin}.`)
  spawnNode('API server', [resolve('server/index.js')])
  spawnNode('Vite', [resolve('node_modules/vite/bin/vite.js'), '--host', appHost, '--port', String(appPort), '--strictPort'])
} catch (error) {
  if (stopping) process.exit(0)
  console.error(`Local stack startup failed: ${error.message}`)
  stopAll(1)
}
