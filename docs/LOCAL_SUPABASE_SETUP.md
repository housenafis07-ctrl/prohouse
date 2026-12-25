# RoyalHouse local Supabase test environment

This setup is for local development only. It does not connect to or modify the hosted Production project.

## Requirements

- Node.js (the version used by this repository)
- Docker Desktop (running)
- Git

## Start

From the repository root:

```bash
npx supabase --version
npx supabase start
```

The first start downloads the local Supabase Docker images and may take several minutes. The CLI prints local API URL, database URL, anon key, and service-role key. Keep these local values private; do not paste them into chat or commit them.

## Apply repository migrations locally

After the local stack is healthy:

```bash
npx supabase db reset
```

**Warning:** `db reset` drops and recreates the local Supabase database, then applies all migrations in `supabase/migrations` and configured seed data. Use it only against this local stack. Never point it at the hosted Production database.

## Connect the Next.js app

Create a local `.env.local` (do not commit it) and set:

- `NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321`
- `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=<local publishable/anon key printed by supabase start>`
- `SUPABASE_SERVICE_ROLE_KEY=<local service role key printed by supabase start>`

Keep all Meta live-ad flags disabled. Do not add Production credentials to this file.

Then run:

```bash
npm install
npm run dev
```

## Stop

```bash
npx supabase stop
```

## Safety checks

- Confirm the API URL is `http://127.0.0.1:54321` before testing.
- Do not use a Production Supabase URL or key.
- Do not enable live Meta campaigns or scheduler flags.
- Local test data is disposable. No Production migration, merge, or deployment is part of this procedure.
