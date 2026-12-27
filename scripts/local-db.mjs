import { spawn } from 'node:child_process'
import { resolve } from 'node:path'

const executable = resolve('node_modules/@electric-sql/pglite-socket/dist/scripts/server.js')
const databaseDirectory = resolve(process.env.PGLITE_DATA_DIR || '.local-pgdata-dev').replaceAll('\\', '/')
const databaseUrl = new URL(process.env.DATABASE_URL || 'postgresql://postgres:postgres@127.0.0.1:5432/postgres')
const port = Number(process.env.PGLITE_PORT || databaseUrl.port || 5432)
const host = process.env.PGLITE_HOST || databaseUrl.hostname
if (!['localhost', '127.0.0.1', '::1'].includes(host) && !host.startsWith('127.')) {
  throw new Error('Local PGlite can only bind to a loopback database address.')
}

console.info(`Starting local PGlite database at ${databaseDirectory} (${host}:${port}).`)
console.info('Set PGLITE_DATA_DIR to use a different local database directory.')

const child = spawn(process.execPath, [
  executable,
  `--db=${databaseDirectory}`,
  `--host=${host}`,
  `--port=${port}`,
  `--max-connections=${Number(process.env.DB_POOL_MAX || 10)}`,
], { stdio: 'inherit', env: process.env })
let stopping = false

child.on('error', error => {
  console.error(`Could not start PGlite. Run npm install first. ${error.message}`)
  process.exitCode = 1
})
child.on('exit', (code, signal) => {
  process.exitCode = stopping ? 0 : (code ?? 1)
})

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    stopping = true
    child.kill(signal)
  })
}
