# RoyalHouse Instagram Reels and Ads Automation Audit

Audit date: 2026-12-27
Repository branch: `feat/customer-instagram-monetization`
Pull request: #563

## Executive result

The existing branch contains customer-side Reels composition, private MP4 storage, an admin moderation queue, paid Instagram listing campaign lifecycle code, PAUSED Meta campaign preparation, a campaign scheduler, and Insights retrieval. It did **not** contain an Instagram Graph API Reels publisher. The existing paid-ad creative path uses a static listing image (`link_data.picture`), not the customer's approved Reels MP4. The customer Target city/age/gender data is saved on the content draft but is not currently wired into the paid campaign's ad-set targeting.

A gated server-side Reels publishing endpoint has now been added:
- `POST /api/admin/instagram-content-studio/publish`
- super-admin only; Preview database safety guard
- requires `META_INSTAGRAM_PUBLISH_ENABLED=true`
- verifies the configured Instagram actor resolves to exactly `@royal.houseuz`
- verifies `instagram_content_publish` is granted
- accepts only an approved Reels draft and its exact private Storage object
- creates a Reels media container, waits for processing, calls `media_publish`, and saves the published media ID/permalink in the draft JSON
- admin studio exposes a publish action for approved Reels

This endpoint has not yet been exercised against Meta. The new release gate is intentionally absent/closed until the external prerequisites are confirmed. The latest branch CI run for commit `7cd59a9e42b0ab094acb6c542ad2b903345f47c4` completed successfully: build, unit/static tests, pricing/lifecycle SQL tests, content-draft migration tests, and private storage migration tests all passed.

## Current code paths

1. Customer creative: `app/account/monetization/instagram/page.tsx`
2. Customer draft API: `app/api/account/instagram-content-drafts/route.ts`
3. Private MP4 upload: `app/api/account/instagram-content-drafts/media/route.ts`
4. Admin queue and moderation: `app/api/admin/instagram-content-studio/route.ts`
5. Admin UI: `app/admin/instagram-studio/page.tsx`
6. Reels publisher (new): `app/api/admin/instagram-content-studio/publish/route.ts`
7. Paid campaign preparation: `lib/meta/instagram-campaigns.ts`
8. Paid campaign scheduler: `app/api/cron/instagram-campaigns/route.ts`
9. Meta diagnostics: `app/api/admin/instagram-ads/diagnostics/route.ts`

## Confirmed implementation gaps

### Organic Reels publishing
- New gated API path is implemented, but real Meta permission/token/account verification and a real publish test remain outstanding.
- The current publish endpoint is an admin-triggered operation after moderation, not a background auto-publish worker.
- It does not yet use a durable DB lease/RPC for cross-request locking. Before enabling it for routine automatic publishing, add a database-backed claim and persist the Meta container ID before polling/publishing, so retries cannot create duplicate Reels after a timeout.

### Reels-based paid advertising
- Existing `preparePausedInstagramAd` creates a website traffic campaign, ad set, image/link creative and ad as PAUSED.
- It does not upload the approved MP4 to the ad account's video library or create a video/Reels ad creative.
- It does not link the paid order/campaign to a specific approved content draft.
- The Target settings stored on the draft are not applied to Meta ad-set targeting. Current code defaults to all Uzbekistan and Instagram stream/story/reels placements.
- City names supplied as free text cannot safely be passed as Meta city targeting IDs. Add a server-side Meta geo-location lookup and store the selected Meta location key.
- Add an explicit join from paid order item to the approved content draft; do not select an arbitrary latest draft for the listing.

### Scheduler
- Campaign start/end logic exists and uses release gates, but it requires an external scheduler with minute-level cadence and a Preview/Production-specific CRON_SECRET.
- Vercel Hobby daily cron is not sufficient for accurate campaign start/end times.
- The campaign cron currently only activates/pauses paid ad objects; organic Reels publishing needs a separate durable worker if it is to happen without an admin click.

## Preview environment configuration audit

The Vercel project environment-variable inventory was checked without decrypting values. The following observations are safe to share:
- Preview entries exist for `META_PAGE_ID`, `META_INSTAGRAM_USER_ID`, `META_AD_ACCOUNT_ID`, `META_BUSINESS_ID`, and `META_ADS_BILLING_VERIFIED`.
- `META_SYSTEM_USER_ACCESS_TOKEN` is present as a sensitive key but has an empty value.
- `CRON_SECRET` is configured for Production only; no Preview entry was found.
- No Preview entries were found for `META_INSTAGRAM_PUBLISH_ENABLED`, `META_APP_LIVE_CONFIRMED`, `META_ADS_LIVE_ENABLED`, or `META_ADS_SCHEDULER_ENABLED`.

No secret values were read or copied. No environment variable was changed.

## Required next work before enabling end-to-end automation

1. Configure a dedicated Meta system-user token in Preview and confirm `instagram_content_publish`, `ads_management`, and `ads_read` grants; keep token server-only.
2. Confirm the configured Instagram actor is the official `@royal.houseuz` professional account and its linked Page/business asset assignments are correct.
3. Run read-only diagnostics and one controlled organic Reels publish from an already approved test draft, with the owner/operator explicitly approving the public post.
4. Implement durable publish claims/retries and an audit event trail for container creation, processing, publish result, and permalink.
5. Add paid-order-to-draft linkage and a Reels video ad creative path; keep every newly created Meta ad object PAUSED.
6. Map the customer's Target city to a Meta-supported geo-location key and apply age/gender settings after verifying housing-ad special-category restrictions. Do not assume ordinary demographic targeting is permitted for housing ads.
7. Configure Preview CRON_SECRET and an external minute scheduler. Verify start/end timing and pause behavior using a disposable/authorized test campaign.
8. Complete Click/Payme sandbox callbacks and payment-to-campaign idempotency tests.
9. Only after Preview tests pass, review Production backup/migrations and request separate approval for Production release and real ad spend.

## Latest verification\n\n- GitHub Actions run `52105608319`: all three jobs passed.\n- Vercel Preview deployment was READY for the earlier code commit; a deployment containing the latest ownership guard still needs to be confirmed.\n- The Preview system-user token remains empty, so Meta Graph API publishing/ads tests cannot be executed yet.\n\n## Safety boundary

No Production database migration, PR merge, Production deployment, Meta object creation, Instagram post, live campaign activation, or ad spend was performed by this audit. The existing Meta release gates remain closed.
