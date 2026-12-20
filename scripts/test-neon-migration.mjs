import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { spawnSync } from 'node:child_process'

const connectionString = process.env.NEON_TEST_DATABASE_URL?.trim()
if (!connectionString) {
  console.error('NEON_TEST_DATABASE_URL is not set. Set it in this terminal only; never commit it.')
  process.exit(2)
}

let parsed
try {
  parsed = new URL(connectionString)
} catch {
  console.error('NEON_TEST_DATABASE_URL is not a valid PostgreSQL URL.')
  process.exit(2)
}

const hostname = parsed.hostname.toLowerCase()
if (!hostname.endsWith('.neon.tech')) {
  console.error('Safety stop: test target must be a Neon host (*.neon.tech). No SQL was executed.')
  process.exit(2)
}
if (hostname.includes('xuguacjgfvpufeqjxcyb')) {
  console.error('Safety stop: the configured host matches the RoyalHouse Production Supabase project.')
  process.exit(2)
}

const candidates = [
  process.env.PSQL_PATH,
  process.platform === 'win32' ? 'C:\\Program Files\\PostgreSQL\\17\\bin\\psql.exe' : null,
  'psql',
].filter(Boolean)
const psql = candidates.find(candidate => candidate === 'psql' || existsSync(candidate))
if (!psql) {
  console.error('psql was not found. Set PSQL_PATH to the full path of psql.exe.')
  process.exit(2)
}

const testFile = resolve('tests/sql/neon-instagram-content-drafts.test.sql')
const result = spawnSync(psql, ['-X', connectionString, '-v', 'ON_ERROR_STOP=1', '-f', testFile], {
  stdio: 'inherit',
  shell: false,
})
if (result.error) {
  console.error('Could not start psql:', result.error.message)
  process.exit(2)
}
process.exit(result.status ?? 1)
