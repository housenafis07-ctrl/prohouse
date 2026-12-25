# Neon PostgreSQL-only test setup

Neon is used here as a free, isolated PostgreSQL target for migration and SQL-level tests. It is **not** a replacement for Supabase in the RoyalHouse application.

## What Neon validates

- The canonical `instagram_content_drafts` migration.
- The required `auth.users` and `public.listings` foreign-key targets using disposable fixture rows.
- Table constraints, indexes, RLS enabled state, and role grants/revokes.
- Safe repeat execution of the additive migration.

The fixture creates minimal `auth.users` and `listings` tables and test roles in the Neon branch. These are only PostgreSQL compatibility fixtures; they do not provide Supabase Auth, PostgREST, Storage, or real listing data.

## Run from Windows CMD

Set the Neon branch connection string in the current CMD window (do not paste it into chat or commit it):

```cmd
set "NEON_TEST_DATABASE_URL=postgresql://..."
```

Run the isolated test:

```cmd
"C:\Program Files\PostgreSQL\17\bin\psql.exe" "%NEON_TEST_DATABASE_URL%" -v ON_ERROR_STOP=1 -f tests/sql/neon-instagram-content-drafts.test.sql
echo %ERRORLEVEL%
```

Expected output includes:

```text
Instagram content-drafts migration test passed
Neon isolated PostgreSQL migration test passed
```

The exit code must be `0`. Re-run the same command to verify migration idempotency. Use only the disposable Neon branch, never a production connection string.

## Application boundary

The application still authenticates through Supabase Auth and uses the Supabase JS service client for `admin_roles`, `listings`, `listing_images`, `listing_media`, and Storage signed URLs. Neon does not provide those Supabase services. Therefore, Neon SQL success does not make the Preview application safe for end-to-end draft persistence.

Keep the Preview Production-database guard enabled. Do not set `NEXT_PUBLIC_SUPABASE_URL` to a Neon URL, do not put Neon credentials into Vercel, and do not run Meta `PAUSED` tests until a separate Supabase test project is available. No Production migration, merge, deployment, or ad spend is part of this procedure.
