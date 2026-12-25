# Dedicated Supabase Preview test project

This guide is for a **new, empty, non-production Supabase project**. It must never use the RoyalHouse Production project, its database password, its publishable key, or its service-role key.

## Account capacity checkpoint

Before creating anything, check Supabase Dashboard → Organization → Projects. The Free plan currently has two projects in this organization: `prohouse` and `cardrive`. Do not pause, delete, or repurpose either project to make room without the owner's explicit decision. If the Free project quota is full, stop here; do not upgrade or create a paid resource.

## Create the test project when a free slot is available

1. Create a new Supabase project named `royalhouse-preview-test` in the Singapore region (`ap-southeast-1`).
2. Use a new, unique database password. Do not reuse the Production password.
3. Keep the project empty; do not import Production data or backups.
4. In Project Settings → API, copy the Project URL and publishable key. In the server-side key section, copy the service-role key. Keep all keys private.
5. In Authentication → URL Configuration, set the local site URL to `http://localhost:3000` and add only the exact local and Preview callback URLs needed for testing. Do not add the Production domain for this test.

## Apply repository schema to the empty test project

Run these commands from the repository root after installing the Supabase CLI:

```cmd
npx supabase login
npx supabase link --project-ref <TEST_PROJECT_REF>
npx supabase db push
```

Review the migration list before confirming `db push`. It applies repository migrations to the linked project. The target must be the new test project, never `xuguacjgfvpufeqjxcyb` (Production). Do not use `db reset` against any hosted project.

The Instagram content-drafts migration references:
- `public.listings(id)`
- `auth.users(id)`

The complete application also requires its existing RoyalHouse schema, including listing media/storage metadata and admin-role tables. Do not create only `instagram_content_drafts` and assume the Studio or PAUSED endpoint can run. Use the repository migration history on the empty test project.

## Test-only application environment

Create a local `.env.local` (never commit it) with these exact variable names:

```dotenv
NEXT_PUBLIC_SUPABASE_URL=https://<TEST_PROJECT_REF>.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=<TEST_PROJECT_PUBLISHABLE_KEY>
SUPABASE_SERVICE_ROLE_KEY=<TEST_PROJECT_SERVICE_ROLE_KEY>
```

The application reads `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`; `NEXT_PUBLIC_SUPABASE_ANON_KEY` is not the variable used by the current client/server Supabase helpers.

For Vercel Preview, these same three values must eventually be configured in the **Preview environment only**, after the test project is ready and verified. This guide does not change Vercel settings. Never put the test service-role key in a `NEXT_PUBLIC_*` variable or expose it to the browser.

## Authentication and admin test account

- Create a dedicated test user in the test project's Auth dashboard.
- Add/verify the corresponding active super-admin role using the existing repository schema and approved test-only admin procedure.
- Do not copy Production users, password hashes, OTPs, sessions, or admin-role rows.
- Confirm login and `auth.getUser()` work against the test project before opening Instagram Studio.
- Keep Storage buckets and listing media test-only; use synthetic listings and media, not Production listing records.

## Release gates

- Keep `META_ADS_LIVE_ENABLED`, `META_ADS_SCHEDULER_ENABLED`, and `META_ADS_BILLING_VERIFIED` disabled.
- Do not call the PAUSED test endpoint until Supabase Auth, admin authorization, schema, and Storage are verified in the isolated test project.
- A Meta `PAUSED` campaign can still create Meta objects and may incur costs depending on Meta configuration. Only proceed after an explicit separate approval and a final check that the campaign remains `PAUSED`.
- No Production migration, Vercel environment change, merge, deployment, or ad spend is authorized by this guide.
