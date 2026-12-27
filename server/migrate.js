import { readFile, readdir } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { pool } from './db.js'

const migrationsDir = join(dirname(fileURLToPath(import.meta.url)), 'migrations')
const migrations = (await readdir(migrationsDir)).filter(file => /^\d+_.+\.sql$/.test(file)).sort()
const client = await pool.connect()
try {
  await client.query('SELECT pg_advisory_lock(7320419)')
  await client.query('CREATE TABLE IF NOT EXISTS schema_migrations (id TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())')
  for (const file of migrations) {
    const id = file.replace(/\.sql$/, '')
    const existing = await client.query('SELECT 1 FROM schema_migrations WHERE id = $1', [id])
    if (existing.rowCount) { console.info(`Migration ${id} already applied`); continue }
    const migration = await readFile(join(migrationsDir, file), 'utf8')
    await client.query('BEGIN')
    await client.query(migration)
    await client.query('INSERT INTO schema_migrations (id) VALUES ($1)', [id])
    await client.query('COMMIT')
    console.info(`Applied migration ${id}`)
  }
} catch (error) {
  await client.query('ROLLBACK').catch(() => {})
  console.error('Database migration failed:', error.message)
  process.exitCode = 1
} finally {
  await client.query('SELECT pg_advisory_unlock(7320419)').catch(() => {})
  client.release()
  await pool.end()
}
