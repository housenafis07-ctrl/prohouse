# PR #562 — Supabase dependency map and free Neon test boundary

This document records the runtime dependencies found in the PR #562 branch
(`feat/instagram-listing-promotion`). It is an inventory and test plan only:
it does not authorize a Production migration, Vercel environment change, PR
merge, Meta campaign creation, or ad spend.

## 1. Service boundary

| Capability | Required service | Can Neon replace it? |
|---|---|---|
| PostgreSQL tables, indexes, constraints, SQL functions/triggers, RLS metadata and grants | PostgreSQL | Yes, for isolated SQL/migration tests |
| User login, `auth.getUser()`, Auth user identities | Supabase Auth | No |
| Admin authorization | Supabase PostgreSQL tables plus Supabase Auth/account-session verification | SQL shape can be tested in Neon; real session validation cannot |
| Signed listing image/video URLs | Supabase Storage (or existing Cloudflare Stream video provider) | No |
| PostgREST/Supabase JS query behavior and schema cache errors | Supabase API | No; Neon tests do not provide PostgREST |
| Meta Page/Instagram/ad-account diagnostics and campaign objects | Meta Graph API | No; requires separate Meta test readiness and explicit approval |

Never set `NEXT_PUBLIC_SUPABASE_URL` to a Neon URL. Never place Neon credentials in
Vercel Preview/Production or commit them. Keep the Preview Production-project
guard enabled.

## 2. Exact runtime dependency inventory

### Admin identity shared by protected routes

- `utils/admin/auth.ts`: Supabase server client calls `auth.getUser()`.
- Fallback identity: signed RoyalHouse account-session cookie.
- Both identity paths are checked against `public.admin_roles` with
  `user_id` and `is_active=true`.
- Delegated admin permissions additionally use
  `public.admin_role_permissions` joined to `public.admin_permissions`.
- Server data access uses `SUPABASE_SERVICE_ROLE_KEY` through the Supabase JS
  service client.

Neon can validate PostgreSQL schema, constraints, and grants for these tables
if their canonical migrations and fixtures are added. It cannot validate the
Supabase Auth session, cookie signing, PostgREST, or service-client behavior.

### Instagram Content Studio

| Operation | PostgreSQL tables | External Supabase service |
|---|---|---|
| Load moderation queue | `instagram_content_drafts`, `listings` | Admin identity/Auth |
| Load listing creative/media | `listings`, `listing_images`, `listing_media` | Storage signed URLs: `listing-images`, `listing-videos` |
| Save draft | `listings`, `listing_images`, `listing_media`, `instagram_content_drafts` | Admin identity/Auth |
| Approve/request changes/reject | `instagram_content_drafts` | Admin identity/Auth |

Foreign-key identities: `instagram_content_drafts.listing_id -> listings.id`,
`created_by -> auth.users.id`, `reviewed_by -> auth.users.id`.
The draft migration revokes browser-role access and grants table access to
`service_role`. Neon tests use minimal fixture tables for these FK targets;
those fixtures are not a substitute for the complete Supabase schema.

### Listing preflight and pricing administration

- Listing preflight reads `listings`, `listing_images`,
  `instagram_promotion_pricing`, `monetization_products`, and
  `instagram_ad_campaigns`; it signs a URL from the `listing-images` bucket.
- Pricing admin reads `instagram_promotion_pricing` and
  `monetization_products`; its update RPC is
  `admin_update_instagram_promotion_pricing(...)`.
- The pricing RPC also updates `monetization_price_audit` and expects the
  three Instagram package product codes to exist.

### Campaign lifecycle and manual PAUSED test

- Customer campaign lifecycle: `instagram_ad_campaigns`,
  `instagram_ad_campaign_events`, `monetization_orders`,
  `monetization_order_items`, `monetization_products`, `listings`,
  `auth.users`.
- SQL functions: `enqueue_paid_instagram_campaigns()` trigger and
  `claim_due_instagram_campaign_actions(integer)`.
- Manual test route: `listings`, `instagram_promotion_pricing`,
  `instagram_ad_test_runs`, plus admin identity and Meta Graph API access.
- Campaign preparation reads listing media and creates Meta campaign/ad-set/
  creative/ad objects as PAUSED. A PAUSED campaign is still a real Meta object;
  do not invoke it as a casual test.

### Insights and attribution

- Insights sync reads `instagram_ad_campaigns` and upserts
  `instagram_ad_insights`; it also calls Meta Graph API.
- First-party click attribution uses the Instagram click-attribution and
  listing-interaction paths. Validate those separately from Neon schema tests;
  Neon cannot simulate the production Supabase API or real Meta delivery.

## 3. Test layers and pass criteria

| Layer | What it proves | Current status |
|---|---|---|
| Neon disposable PostgreSQL | Draft migration, FK targets, RLS/grants/indexes and idempotent SQL assertions covered by the Neon test scripts | Previously passed; do not repeat without a reason |
| GitHub Actions disposable PostgreSQL | CI migration/build checks against disposable PostgreSQL | Check latest run for the current PR head before release |
| Local Node tests | Route guards, business rules, static SQL/code assertions | User's latest complete run: 182 passed, 0 failed |
| Vercel Preview safety endpoint | Production Supabase URL is rejected before Instagram Studio DB work | Confirmed by browser: `PREVIEW_DATABASE_IS_PRODUCTION` |
| Isolated Supabase app environment | Real Auth, admin role, PostgREST, Storage and Studio draft persistence | Not available yet |
| Meta PAUSED preparation | Real Meta object creation with full separate app environment | Not run; intentionally blocked |

A full Supabase end-to-end test requires a distinct empty Supabase project with
its own Auth users, admin-role row, schema and test-only Storage objects. The
organization's Free project quota was previously full (the two existing
projects must not be paused, deleted, or repurposed without explicit approval).
Do not upgrade or create a paid resource to bypass this constraint.

## 4. Safe next sequence

1. Keep using the existing Neon branch only for PostgreSQL-only SQL checks.
2. Use the dependency inventory above to review each canonical migration and
   identify any missing disposable SQL fixture coverage.
3. Keep running local Node tests on the exact current PR checkout; do not fix
   unrelated failing tests silently or change unrelated migrations.
4. Keep Vercel Preview's Production database guard unchanged.
5. Defer Auth/Storage/PostgREST end-to-end checks until a separate free
   Supabase-compatible test environment is actually available.
6. Defer the Meta PAUSED endpoint until that isolated app environment and all
   Meta readiness checks are verified and the user separately approves the test.

## 5. Hard safety constraints

- No Production database writes, migrations, or test writes.
- No Vercel environment-variable changes.
- No PR #562 merge.
- No Meta PAUSED test, campaign activation, scheduler activation, or ad spend.
- Do not copy Production users, listing records, media, secrets, or backups into
  Neon or any test project.
- Keep `META_ADS_LIVE_ENABLED`, `META_ADS_SCHEDULER_ENABLED`, and
  `META_ADS_BILLING_VERIFIED` disabled until separately reviewed and approved.
