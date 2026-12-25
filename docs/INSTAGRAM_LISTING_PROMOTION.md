# RoyalHouse Instagram Listing Promotion

## 1. Product goal and fixed customer flow

Let an owner promote an eligible RoyalHouse listing through the official professional Instagram identity `@royal.houseuz`. Customers do not connect or use their personal Instagram accounts.

Customer flow:
1. Open an eligible approved listing in the account cabinet and choose **Instagram’da reklama berish** under the existing **Ilgari surish** entry point.
2. Choose exactly one fixed duration: **1 day, 3 days, or 7 days**. Do not expose daily media-budget tiers, custom budgets, custom audience settings, or arbitrary durations to customers.
3. Show the fixed UZS total and the included promotion duration before checkout.
4. Pay once using the existing Click, Payme, or RoyalHouse wallet payment flow.
5. After confirmed payment, validate listing ownership/status/content and moderation requirements.
6. Prepare the Meta campaign/ad set/creative/ad as PAUSED; activate at the approved Asia/Tashkent start time and pause at the end time.
7. Show order status, schedule, Meta delivery metrics, and first-party listing visits in the owner's cabinet.

The Instagram service is an additional product, not a replacement for existing TOP, UP, Highlight, Premium, or other promotion products. Preserve their current behavior and existing listing statistics.

## 1A. RoyalHouse-owned Instagram advertising model (confirmed product decision)

- Advertising is published and delivered from RoyalHouse's own official professional Instagram identity `@royal.houseuz`, using RoyalHouse's configured Facebook Page, Business Portfolio, system user, and ad account.
- Customers do **not** connect their personal Facebook Pages, Instagram accounts, Business Managers, or ad accounts. The customer checkout and promotion workflow must never ask for a customer Page ID or require `pages_show_list` on the customer's behalf.
- `META_PAGE_ID`, `META_INSTAGRAM_USER_ID`, `META_AD_ACCOUNT_ID`, and the system-user token remain server-side configuration for RoyalHouse-owned assets. The existing read-only admin diagnostics may verify these configured assets; it must not be presented as a customer account-connection flow.
- The customer-facing catalog must distinguish two services:
  1. **Oddiy Reels** — create and publish one approved listing Reel on `@royal.houseuz`, without paid targeting.
  2. **Reels + Target** — create and publish the approved Reel, then prepare and schedule a paid campaign for the selected fixed duration.
- A repeat promotion of an already published listing should reuse its existing Instagram media/post ID where eligible, instead of publishing duplicate identical Reels. A new Reel is appropriate only when a materially updated/approved creative is supplied.
- Keep existing TOP, UP, Highlight, Premium, Telegram publishing, and other monetization products unchanged.

## 1B. Sold-listing lifecycle across Instagram and Telegram

When the listing owner marks a listing as sold (or an authorized moderator/admin changes its status to sold):

1. Persist the listing's sold state first; this action must be idempotent.
2. Block new Instagram promotion orders and prevent any queued/scheduled campaign for that listing from activating.
3. Pause every associated active Meta campaign/ad set/ad immediately using the server-side RoyalHouse ad account. Record success/failure in the campaign event log and retry safely on transient errors.
4. Keep the published Instagram Reel on `@royal.houseuz`; do not delete or archive it automatically. Show the **SOTILDI** status in the Reel presentation/caption where the supported publishing/editing capability allows. If the existing media cannot be edited through the available Instagram API, retain the post unchanged and record the sold state in RoyalHouse rather than deleting it or falsely reporting success.
5. Update the corresponding Telegram channel message to show **SOTILDI**, using its stored channel/chat ID and message ID. Prefer editing the existing message to preserve its link and engagement. If Telegram refuses the edit, retain the message, log the failure, and notify an administrator; do not silently claim it was updated.
6. Keep Instagram media IDs, Telegram message IDs, listing IDs, campaign IDs, and action outcomes linked in an auditable record.

Implementation constraints:
- Never activate an ad or spend budget as part of sold-status handling; only pause existing delivery.
- Do not delete Instagram Reels or Telegram posts automatically under the sold policy.
- Use server-side credentials only. Do not expose tokens to the browser or logs.
- No Production schema changes, Production deployment, PR merge, live campaign activation, or real ad spend without explicit approval.
- Add tests for idempotency, queued-campaign cancellation, active-campaign pause, Instagram post retention, Telegram edit success/failure, and ownership/authorization.

## 2. Verified Meta asset inventory and unresolved identity checks

Known from the user's Meta Graph API and Business Settings screenshots:
- Business Portfolio shown in Business Settings: `royal.houseuz`, business ID `16351015950580688`.
- Official Instagram professional account: `@royal.houseuz`, Instagram user ID `17841469240366445`.
- Ad account used in recent successful Graph API reads: `act_1894292318806739` (account name RoyalHouse Ads; account currency USD; timezone Asia/Tashkent).
- System User: `RoyalHouseAutomation`, ID `61597257863858`.
- Facebook Page asset shown assigned to the System User: `RoyalHouse.uz`; Content, Ads, and Insights permissions were visibly enabled in the assignment dialog.
- The System User's assigned assets view showed four assets: RoyalHouse.uz Facebook Page, RoyalHouse Ads ad account, RoyalHouse Ads app, and royal.houseuz Instagram account.

Verified by the Preview admin diagnostic on 2026-12-13:
- Facebook Page: `RoyalHouse.uz`, ID `1464321830099949`.
- Linked Instagram professional account: `@royal.houseuz`, ID `17841469240366445`.
- Ad account: `RoyalHouse Ads`, ID `act_1894292318806739`, currency USD, timezone Asia/Tashkent. The read-only diagnostic reports it usable (`account_status=1`, `disable_reason=0`).
- Business Portfolio: `royal.houseuz`, ID `16351015950580688`.
- The admin-only read-only diagnostic endpoint is `/api/admin/instagram-ads/diagnostics`; it reports configured asset checks, granted permission scopes, billing verification state, and Page discovery candidates without returning the access token or creating Meta objects.
- All four required permissions were returned as granted in Preview: `ads_management`, `ads_read`, `business_management`, and `instagram_basic`.
- The Preview environment has the matching Page, Instagram, ad-account and Business Portfolio identifiers configured. Keep the token server-side; never put it in client code, screenshots, commits, or logs.
- Keep legacy `@1_zoomda` assets intact; do not delete or disconnect them.
- `META_ADS_BILLING_VERIFIED=true` is an operator-controlled release flag, not proof from Graph API that the Ads Manager payment method is valid. A separate Ads Manager failed-payment warning was previously observed, so manually confirm billing and account spending eligibility in Ads Manager before any live spend.
- Backend identity checks are now verified in Preview. App Review/access-tier requirements, payment sandbox tests, and a successful PAUSED campaign/ad-set/creative/ad creation test remain release gates.

## 3. Media budget and editable 3x selling-price rule

### Objective

The ad objective is **Traffic → Website**, with the destination being the promoted RoyalHouse listing URL and optimization for **Link Clicks** (or Landing Page Views only if a separate tested budget floor is configured). The customer is buying a time-limited promotion service, not a guaranteed number of clicks.

### Platform minimum vs recommended operating budget

The current Meta Graph API Ad Set reference describes a lowest-cost, no-bid-cap minimum daily budget of **USD 2.50** for the Clicks/Likes/Video Views billing-event group. The minimum is validated by Meta at ad-set creation and converted for non-USD account currencies. This is a platform budget floor, not a promised CPC (cost per click), not a guarantee that a click will be delivered, and not a performance recommendation.

Meta's Advertiser Success Center recommends **USD 5–10 per day** for website Traffic campaigns (Landing Page Views or Link Clicks) and at least seven days for learning/optimization. Therefore:
- USD 2.50/day is the lowest documented API budget floor to validate for the selected Link Clicks configuration.
- USD 5/day is the more realistic initial commercial/recommended daily test budget.
- A 1-day package can satisfy a technical minimum but is not expected to receive the same optimization benefit as a longer campaign.
- Before enabling sales, create a PAUSED ad set against the actual RoyalHouse account and verify Meta accepts the exact objective, optimization goal, billing event, currency conversion, and budget. If Meta returns a higher account-specific minimum, that returned value becomes the configurable floor; never silently underfund the ad.

### Initial editable price calculation

For an initial transparent calculation, use the documented USD 2.50/day floor and the Central Bank of Uzbekistan USD reference rate dated **2026-12-08: 1 USD = 12,101.96 UZS**. This FX rate is a dated planning snapshot, not a permanent hard-coded rate.

- Media budget per day: USD 2.50 × 12,101.96 = **30,254.90 UZS**.
- Selling-price multiplier: **3.0× media spend**.
- Initial customer price = total media spend × 3.0, rounded **up** to the next 1,000 UZS.
- RoyalHouse gross service margin before provider fees, taxes, refunds, and operating costs = customer price − media spend. This is not net profit.

| Package | Meta media spend at USD 2.50/day | Initial 3× customer price (rounded up to 1,000 UZS) |
|---|---:|---:|
| 1 day | 30,254.90 UZS | **91,000 UZS** |
| 3 days | 90,764.70 UZS | **273,000 UZS** |
| 7 days | 211,784.30 UZS | **636,000 UZS** |

These are provisional starting prices calculated from the lowest documented API floor, not a guarantee of actual advertising results or actual CPC. If the operational budget is changed to USD 5/day, the initial 3× rounded prices become 182,000 UZS (1 day), 545,000 UZS (3 days), and 1,272,000 UZS (7 days), using the same dated FX rate.

### Admin configurability — mandatory

Do not hard-code these prices or the multiplier in application code. Add an admin-only pricing configuration with:
- Enabled/disabled status per 1/3/7-day package.
- Duration (fixed values 1, 3, 7; not customer-editable).
- Daily Meta media budget in USD (initially 2.50; admin-editable but never below the latest verified Meta account/API minimum).
- FX rate and FX rate effective date (admin-editable; store a snapshot on each order).
- RoyalHouse markup multiplier (initially 3.0; admin-editable).
- Rounding step (initially 1,000 UZS; admin-editable).
- Optional separately configured payment-provider fee/tax components, displayed transparently.
- Final UZS price, calculated and previewed by the server before an admin activates the package.

Server calculation:
`media_spend_uzs = daily_budget_usd × duration_days × fx_rate_uzs`
`base_customer_price_uzs = media_spend_uzs × markup_multiplier`
`customer_total_uzs = round_up(base_customer_price_uzs, rounding_step) + configured_fees_and_taxes`

Freeze package code, duration, daily budget, FX rate/date, media spend, multiplier, rounding rule, fees/taxes, and final total in the order snapshot. A later admin price change must not alter an existing order. The browser must never submit a trusted price, media budget, or multiplier.

Never promise a guaranteed number of clicks, impressions, reach, profile visits, or leads. Meta auction delivery and CPC vary by audience, creative, placement, season, competition, and account status.

## 4. Existing RoyalHouse monetization architecture — preserve and extend

Repository review on the current `main` branch confirms:
- `app/account/monetization/page.tsx` already loads the `monetization_products` catalog and lists existing monetization products.
- `app/account/listings/PromotionButtonInjector.tsx` already adds **Ilgari surish** and routes to `/account/monetization?listingId=...`.
- Migration `20260908165000_monetization_p0_catalog_orders_entitlements.sql` defines `monetization_products`, `monetization_orders`, `monetization_order_items`, `monetization_entitlements`, and the ownership-checked `create_monetization_order` RPC.
- Migration `20261007160000_harden_payme_checkout_and_transaction_flow.sql` hardens Click/Payme payment-attempt creation and idempotency for monetization orders.

Implementation must first inspect the current checkout route, payment callbacks, wallet debit RPC, admin product editor, and current schema on the target branch. Prefer extending the existing catalog/order/payment abstraction where its semantics safely fit; do not create duplicate generic payment/order infrastructure. Use dedicated Instagram campaign/order-detail tables only for Meta-specific lifecycle, scheduling, IDs, metrics, and audit data where needed.

The current monetization page contains a generic product catalog and existing checkout entry point. The repository also contains an admin pricing API/page (`app/api/admin/monetization-pricing/route.ts`, `app/admin/monetization-pricing/page.tsx`) and price audit history (`monetization_price_audit`), so the Instagram package editor should extend this existing admin pricing experience rather than introduce a separate disconnected price console. Existing Click and Payme callbacks and payment-attempt infrastructure are present; their support for the new Instagram product type must be tested. The existing bonus-wallet promotion RPC explicitly allows only `top`, `up`, `highlight`, and `premium`; Instagram promotion is not automatically wallet-compatible and requires a deliberate, tested extension or must be excluded from wallet payment in the first release. Do not infer production payment readiness from a migration's existence.

## 5. First-phase repository audit findings (main branch snapshot inspected 2026-12-08)

- Existing seller entry point: `app/account/listings/PromotionButtonInjector.tsx` injects **Ilgari surish** and preserves the selected listing ID in `/account/monetization?listingId=...`.
- Existing product UI: `app/account/monetization/page.tsx` reads `monetization_products`; it currently exposes existing monetization products and must gain a distinct Instagram promotion product without changing TOP/UP behavior.
- Existing admin pricing UI/API: `app/admin/monetization-pricing/page.tsx` and `app/api/admin/monetization-pricing/route.ts`; existing price audit table is `monetization_price_audit`. Extend these for Instagram package pricing controls and audit rather than creating a parallel pricing admin.
- Existing order/payment foundation: `monetization_products`, `monetization_orders`, `monetization_order_items`, `monetization_payment_attempts`, Click webhook, Payme callback, and `create_monetization_payment_attempt` already exist in the repository. Confirm current deployed schema and runtime behavior before extending.
- Existing wallet bonus purchase function is restricted to product types `top`, `up`, `highlight`, and `premium`; Instagram promotion requires an explicit safe extension or must not be offered via bonus wallet initially.
- Existing `listing_promotions` logic supports current ranking promotions. Instagram ad delivery must be tracked separately and must not be represented as a TOP/UP ranking entitlement.
- No Instagram Marketing API integration or Instagram campaign tables were found in the searched main-branch code. This is a code-search audit, not a full local build/test run.

## 6. Customer destination and measurement

- The ad identity is always the official `@royal.houseuz` account.
- Ad click-through opens the promoted RoyalHouse listing detail page, not a seller's personal Instagram account.
- Use a first-party tracked redirect or signed opaque click URL with order/listing attribution and UTM tags.
- Count paid-attributed unique and total listing visits separately from ordinary listing views. Use privacy-conscious deduplication and never expose visitor identities to sellers.
- Sync Meta Ads Insights where available: spend, impressions, reach, clicks, video plays/views, and profile visits.
- Keep Meta-reported delivery/profile metrics separate from first-party RoyalHouse listing opens. Show reporting period and last sync timestamp.

## 7. Campaign lifecycle and scheduler

Use explicit lifecycle:
`draft -> awaiting_payment -> paid_pending_review -> approved_scheduled -> preparing -> scheduled -> active -> completed`
with terminal/exception states `rejected`, `cancelled`, `failed`, and `refund_review`.

- Server-only Meta client; pin the official Instagram actor and configured ad account.
- Create campaign/ad set/creative/ad as PAUSED. Persist Meta IDs and idempotency keys before activation.
- Worker/cron must process due start/end jobs idempotently, use row locks/leases, retry safely, and write audit events.
- Confirm the deployed Vercel plan's cron limits; do not assume frequent Hobby cron execution. Use an approved external scheduler if required.
- At end time, pause delivery; do not delete Meta objects.
- Meta rejection, billing restriction, or API failure must produce a visible failed/review state. Do not silently increase spend, extend duration, or create duplicate campaigns.

## 8. Security and moderation

- Enforce authenticated listing ownership and eligible/approved listing status on every customer endpoint.
- Meta credentials stay in server-side environment variables / secure secrets only.
- Require the correct Marketing API permissions/access level and App Review/business verification only where Meta requires them for the exact operation.
- Admin-only package pricing, moderation, campaign pause/cancel, and audit history.
- Never create a live campaign before verified payment, moderation approval, valid schedule, confirmed account billing, and a successful PAUSED preparation test.
- No client-supplied ad account, Page ID, Instagram actor ID, destination URL, media budget, or customer total can override server configuration.

## 9. Implementation plan and release gates

### Phase 1 — audit and specification (current phase)
- Correct this document to the fixed 1/3/7-day model and the editable 3× pricing rule.
- Verify current Meta business/page/ad-account/Instagram IDs and resolve the missing Page ID.
- Inspect existing promotion UI, product catalog, order creation, payment-attempt/callback flows, wallet, admin pricing UI, and listing statistics.
- Verify Supabase Production backup/PITR before proposing any Production migration.
- No production schema changes, campaign spend, merge, or deployment.

### Phase 2 — schema and pricing
- Add additive schema for Meta-specific campaign/order lifecycle and pricing settings only where existing catalog/order structures cannot safely represent the requirement.
- Add RLS, ownership checks, admin authorization, immutable order price snapshots, and migration tests.
- Keep packages disabled until the Meta budget floor and actual price configuration are confirmed.

### Phase 3 — customer/admin UI and payment
- Add Instagram promotion as a distinct option within the existing **Ilgari surish** flow.
- Customer selects only 1, 3, or 7 days.
- Admin controls prices, media budget, multiplier, FX rate, rounding, fees/taxes, enablement, and moderation.
- Reuse existing Click/Payme/wallet integrations after testing idempotency, refunds, and product-type handling.

#### Payment methods — implementation detail
- **Click** and **Payme** use the existing monetization order/payment-attempt pipeline. Both checkout endpoints must authenticate the same signed RoyalHouse account-session cookie used when the order is created, then call the service-role-only `create_monetization_payment_attempt_for_account` RPC with the verified account ID.
- **RoyalHouse balance** uses the user's main cash balance only; bonus balance is not silently mixed into this payment. The wallet debit is row-locked and idempotent, records one `wallet_transactions` entry, and accepts only Telegram channel-post orders or eligible owned/active Instagram 1/3/7-day listing orders.
- Instagram wallet checkout validates listing ownership and active status again at debit time. Insufficient balance must leave both wallet and order unchanged.
- A confirmed payment creates the standard monetization entitlement. It does **not** by itself launch an Instagram ad: Meta campaign preparation/activation remains a separate idempotent fulfilment stage, and packages remain disabled until that stage is verified.


### Phase 4 — Meta Marketing API
- Validate token from server environment and confirm the intended ad account, Page, and Instagram actor.
- Build a server-only API client, media upload, website-click creative, paused campaign/ad set/ad creation, safe error mapping, and idempotency.
- Add mocked Graph API tests plus a real PAUSED test in the authorized Meta account.

### Phase 5 — scheduler and reporting
- Add start/end worker, retries, audit events, Insights sync, and tracked listing redirect.
- Keep Meta metrics and RoyalHouse site analytics separate.
- Test exact Asia/Tashkent start/end behavior.

### Phase 6 — Preview QA and controlled Production release
- Run payment, ownership, price-tampering, duplicate-callback, scheduling, Meta API, metrics, and legacy TOP/UP regression tests.
- Verify Supabase Production backup/PITR and migration compatibility.
- Apply additive Production migration only after explicit approval.
- Merge and deploy only after Preview checks pass and the user authorizes release.
- Real ad spend/activation requires separate explicit authorization.

## 10. Acceptance criteria

- Customer sees exactly three duration options: 1, 3, and 7 days; no custom daily budget selection.
- Admin can edit package enablement, media budget, FX rate, multiplier, rounding, fees/taxes, and final price.
- Server computes price; client price/budget tampering is rejected.
- Each paid order is captured once; repeated callbacks do not double-charge or duplicate campaigns.
- Only approved, owned, eligible listings can be promoted.
- Every ad uses the official `@royal.houseuz` identity and verified RoyalHouse ad account/Page.
- Campaign starts and stops at the approved Asia/Tashkent schedule.
- Cabinet shows Meta delivery metrics separately from attributed RoyalHouse listing visits.
- Existing TOP/UP and listing statistics remain unchanged.
- All actions/errors are auditable; no campaign spends before all gates pass.

## 11. Implemented campaign lifecycle slice (Draft PR only)

The additive lifecycle migration `20261212100000_add_instagram_campaign_lifecycle.sql` adds one Meta campaign row per paid Instagram order item and an append-only event log. The payment transition trigger inserts `paid_pending_review` exactly once; the unique order-item key protects repeated payment callbacks. Browser roles cannot execute the scheduler claim RPC.

The super-admin campaign endpoint supports:
- `approve`: rechecks paid order, listing ownership/status, sales configuration, Meta asset diagnostics and release gates. It schedules the start five minutes ahead and fixes the end at the selected duration.
- `prepare`: creates the Meta campaign, ad set, creative and ad with `PAUSED` status only. IDs are persisted after each successful Meta object creation.
- The scheduler endpoint `/api/cron/instagram-campaigns` atomically claims due jobs with a three-minute lease, activates only at the approved start, pauses at the end, retries transient errors, and records lifecycle events.

Mandatory server-side release gates:
- `META_ADS_LIVE_ENABLED=true`
- `META_ADS_SCHEDULER_ENABLED=true`
- `META_ADS_BILLING_VERIFIED=true`

All three must remain unset/false until the Meta Page ID, System User token permissions, ad-account billing, and an external scheduler have been independently verified. The code does not add a Vercel cron schedule: the existing Vercel Hobby deployment has a daily cron constraint, which is not sufficiently precise for campaign start/end times. Configure an approved external scheduler to call the endpoint every minute or use a plan/provider that supports the required cadence before enabling sales. The endpoint also requires the existing `CRON_SECRET` Bearer header.

The preparation path requires a trusted RoyalHouse Supabase listing image and the configured official Page, Instagram actor and ad account. It verifies the ad account is USD / Asia-Tashkent and never accepts customer-supplied Meta IDs, destination URLs or budgets. No live campaign is created by CI.

### Verification boundary

GitHub Actions covers the disposable PostgreSQL lifecycle migration, duplicate enqueue protection, service-role-only scheduler claims, and static regression tests for the fail-closed Meta lifecycle. A real Meta PAUSED preparation test, scheduler delivery test, live billing verification, and end-to-end Click/Payme callback test still require the authorized Preview/Meta environment. Production migration, merge and deployment remain separate release approvals.


## 12. Follow-up implementation — Insights, attributed visits and callback regression

The Draft branch now also contains:

- 20261212130000_add_instagram_ad_insights.sql: service-role-only daily Meta metrics snapshots with a unique campaign/date key.
- lib/meta/instagram-insights.ts and /api/cron/instagram-insights: bounded 1–90 day Insights retrieval, daily granularity, pagination and idempotent upsert. The job is protected by CRON_SECRET and remains fail-closed until META_ADS_LIVE_ENABLED=true.
- /api/account/instagram-promotions/insights: returns campaign metrics only for the signed account-session owner.
- Ads now use /api/instagram/click/{campaignId} as the destination. The redirect accepts only active campaigns and active listings, sets a signed, expiring, HttpOnly attribution cookie, and redirects to the listing.
- Listing view events verify the signed attribution cookie and attach campaign attribution to the existing listing_events record. Existing owner statistics now distinguish total Instagram-attributed visits and unique attributed visits from ordinary listing views. Visitor identities are not returned.
- Meta diagnostics now include the ad-account status/restriction reason and an authorized read-only me/accounts Page discovery result. The response does not expose access tokens. Billing still requires a manual Ads Manager payment-method / failed-payment review; an active account status alone is not proof that billing is clear.
- Added static regression coverage for Click Prepare/Complete signature, amount, idempotency and Payme Basic auth, amount, duplicate transaction and Perform/Cancel flows. These tests inspect code contracts and do not replace provider sandbox transactions.

### Remaining external verification (must not be marked complete by CI)

1. Page and permissions: Run the super-admin Meta diagnostics endpoint in the authorized Preview environment. Confirm the official RoyalHouse Page candidate, Instagram actor, ad account, ads_management/ads_read access and any required Meta app access review. The Page ID remains unknown until the API returns an authorized candidate and the owner confirms it.
2. Billing: Open Ads Manager and resolve the previous failed-payment warning. Confirm a valid payment method, no account spending restriction, and no outstanding balance. Only then may the operator independently set META_ADS_BILLING_VERIFIED=true.
3. Minute scheduler: Configure an external scheduler to POST /api/cron/instagram-campaigns every minute with Authorization: Bearer CRON_SECRET. Do not put the secret in a public repository, URL, browser, or screenshot. Also schedule /api/cron/instagram-insights periodically (for example hourly). Verify the scheduler's delivery history and exact Asia/Tashkent start/end behavior before setting META_ADS_SCHEDULER_ENABLED=true.
4. Insights and visits: The code path and owner-scoped API are implemented. A real Preview test still needs a Meta ad with delivery, a successful Insights sync, a test click through the campaign redirect, and confirmation that seller statistics increment only for the correct listing owner. Set INSTAGRAM_ATTRIBUTION_SECRET to a high-entropy server-only secret before testing.
5. Click/Payme callbacks: Static regression tests are added. Real tests still require Click test merchant credentials and Payme sandbox merchant credentials. Exercise signed successful, rejected, duplicate/replayed and amount-mismatch callbacks; confirm one paid order and one campaign queue entry. Never use Production credentials or real customer money for this test.

No Production migration, merge, deployment, release-gate change, Meta live activation, or ad spend is performed by this work.


### Meta app mode preflight

The Meta Marketing API can reject ad creative creation while the RoyalHouse Ads app is in Development Mode, after earlier PAUSED campaign/ad-set objects may already have been created. The server therefore requires the Preview-only operator confirmation `META_APP_LIVE_CONFIRMED=true` before it creates any Meta campaign objects. Set this only after verifying that RoyalHouse Ads is actually Live in Meta for Developers. This confirmation does not enable delivery or spending: `META_ADS_LIVE_ENABLED`, `META_ADS_SCHEDULER_ENABLED`, and `META_ADS_BILLING_VERIFIED` remain separate closed release gates.


## 13. Reels MP4 export — Preview implementation

The admin Instagram Content Studio now includes browser-side Reels MP4 rendering:
- Uses WebCodecs with H.264/AVC encoding and MP4 muxing.
- Renders portrait 1080×1920 output at 24 fps, 2.5 seconds per selected listing photo, up to eight photos.
- Overlays the RoyalHouse label, listing headline, district/city and CTA.
- Exports a local downloadable `.mp4` file from the Preview admin screen.
- Uses the trusted, short-lived signed listing-image URLs already returned by the super-admin studio endpoint.

This is an export-only step. It does not upload the rendered MP4 to Supabase, persist it as a moderation asset, publish to Instagram, create a Meta ad, or spend budget. Those steps remain separate and must be implemented/tested before the content can be approved for publication. Browsers without WebCodecs/H.264 support show an explicit export error; use a current desktop Chrome/Edge build for the first operator test.


## 14. Preview safety and missing-schema diagnostics

- Vercel Preview must never use the Production Supabase project. The preview-database-safety guard returns HTTP 503 for Instagram Studio and PAUSED test endpoints when VERCEL_ENV=preview and the configured project ref is the Production project.
- No automatic database migration runs in Vercel Preview or Production.
- If a separately configured disposable test database is missing instagram_content_drafts, the Studio API returns INSTAGRAM_DRAFT_SCHEMA_NOT_READY (HTTP 503) with an operator action instead of the generic INSTAGRAM_DRAFT_SAVE_FAILED.
- GitHub Actions applies the additive draft migration only to its disposable PostgreSQL service as part of the SQL migration test job. This does not validate Supabase Auth/Storage, Vercel environment variables, or a real Meta API call.
- A real Preview persistence test remains blocked until a separate Supabase test project URL and service-role key are configured in Vercel Preview. Never copy Production credentials into Preview.
