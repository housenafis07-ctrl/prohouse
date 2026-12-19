# Neon PostgreSQL test branch (PR #562)

Neon is used **only for isolated PostgreSQL schema/migration checks**. It does
not replace Supabase in the RoyalHouse application.

## Why this boundary exists

RoyalHouse admin authentication and application data access use Supabase Auth,
the Supabase client, and Supabase Storage. A Neon `DATABASE_URL` cannot replace
`NEXT_PUBLIC_SUPABASE_URL`, the Supabase anon key, or the service-role key.
Do not add Neon credentials to Vercel Preview or Production environment
variables, and do not change application runtime database clients to Neon.

## Prepare the Neon test branch

Use the disposable Neon branch named `royalhouse-preview-test`, not the Neon
project's `production` branch. It was created with **Branch schema only**, so
it does not contain copied customer rows.

In Neon Console → Connect:
1. Select branch `royalhouse-preview-test`.
2. Select Postgres database `neondb` and role `neondb_owner`.
3. For migration/testing, turn **Connection pooling off** and use the direct
   connection string. DDL and migration tests should use a direct connection.
4. Keep the connection string private. Never commit it or paste it into chat.

Run the following from a trusted terminal with PostgreSQL client tools
(`psql`) installed. Set `NEON_TEST_DATABASE_URL` only in the current terminal
session; do not put it in `.env.local`, Vercel, or GitHub.

PowerShell:
```powershell
$env:NEON_TEST_DATABASE_URL = Read-Host "Paste Neon test branch direct connection string"
psql "$env:NEON_TEST_DATABASE_URL" -v ON_ERROR_STOP=1 -f tests/sql/prepare-neon-instagram-test.sql
psql "$env:NEON_TEST_DATABASE_URL" -v ON_ERROR_STOP=1 -f tests/sql/instagram-content-drafts-migration.test.sql
psql "$env:NEON_TEST_DATABASE_URL" -v ON_ERROR_STOP=1 -f tests/sql/instagram-paused-test-runs-migration.test.sql
Remove-Item Env:NEON_TEST_DATABASE_URL
```

The fixture creates only the minimal `auth.users`, `public.listings`, and
PostgreSQL roles required by these schema tests. The migration test files apply
their migrations and verify table constraints, RLS, and grants. Use this Neon
branch only for these disposable tests; recreate it if a test leaves a partial
schema behind.

## What Neon does not validate

- Supabase Auth login/session behavior or Supabase Storage.
- Vercel Preview end-to-end behavior.
- The Meta Graph API or campaign creation.

The current Preview deployment is deliberately blocked when its Supabase URL
points to RoyalHouse Production. Keep that guard in place. The PAUSED Meta
endpoint requires an isolated Supabase-compatible app environment and must not
be run against Production. Do not enable Meta live/scheduler/billing flags or
spend ad budget.

GitHub Actions also runs disposable PostgreSQL migration tests on each relevant
commit. Neon is an optional manual PostgreSQL test target, not a replacement
for those CI checks.
