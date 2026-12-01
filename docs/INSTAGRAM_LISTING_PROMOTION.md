# RoyalHouse Instagram Listing Promotion

## Goal

Let a listing owner buy a time-boxed Instagram promotion that runs from the official RoyalHouse professional Instagram account `@royal.houseuz`. The customer does not connect or use their personal Instagram account.

Known Meta assets from the user's setup:
- Instagram professional account ID: `17841469240366445` (`@royal.houseuz`)
- Meta ad account ID: `1702515410338017`
- Both assets are currently managed in the existing `1zoomda` Business Portfolio. Keep the legacy `@1_zoomda` account; do not delete or disconnect it.

## Customer journey

1. From an eligible, approved sale/rent listing in the account cabinet, choose **Instagram’da reklama berish**.
2. Select one of the published duration choices and one of the published daily advertising-budget tiers. The UI shows the exact total price before payment.
3. The server calculates the quote from an active admin-managed price matrix. The browser never submits a trusted amount. Persist a quote snapshot so later price changes cannot change an existing order.
4. Customer pays once through existing Click, Payme, or RoyalHouse cash wallet checkout. A single order can be captured only once; provider callbacks and retries must be idempotent.
5. After payment, the order enters moderation/ready-to-schedule state. Validate listing status, ownership, content, image/video rights, and ad policy before creating any Meta campaign.
6. The customer chooses the start date/time (Asia/Tashkent). The system creates the Meta campaign/ad set/ad in PAUSED state ahead of time, then activates it at the scheduled start. At end time, pause the ad set/campaign automatically.
7. Customer can view order status, scheduled dates, exact paid total, delivery status, and measured results in their cabinet.

## Product and pricing

- Use an admin-managed, fixed package matrix: duration days x daily media budget tier.
- Each matrix row has a fixed UZS media-spend amount, fixed RoyalHouse service fee, optional tax/fee component, and final customer total. Show all components and the one-time total clearly.
- Do not invent or hardcode commercial prices in application code. Keep package rows inactive until an administrator configures and approves them.
- Freeze package code, duration, daily budget, media spend, service fee, tax and total on the order at creation.
- Never accept client-supplied total price or campaign budget as authoritative.
- Do not promise a guaranteed number of impressions, views, profile visits or leads. Delivery is auction-based and results vary.

## Destination and measurement

- The ad identity is always the official `@royal.houseuz` account.
- The ad click-through should open the promoted RoyalHouse listing detail page (not a seller's private Instagram account). Use a signed/opaque promotion click URL or first-party redirect with order/listing attribution and UTM tags.
- Record unique and total listing visits attributable to each promotion separately from ordinary listing views. Deduplicate unique visitors using privacy-conscious first-party identifiers and a defined time window; do not expose visitor identities to sellers.
- Sync Meta Ads Insights metrics where available: spend, impressions, reach, clicks, video plays/views, and Instagram profile visits. Distinguish Meta-reported profile visits from first-party listing-page visits.
- In the cabinet, show Meta delivery metrics and first-party listing opens as separate metric groups, with last sync time and reporting period.

## Campaign automation

- Meta Marketing API integration must be server-side only. Never expose Meta access tokens to the browser or logs.
- Pin the official Instagram actor/account ID and configured ad account. Reject any campaign payload that tries to substitute another Instagram identity.
- Create campaign, ad set and creative/ad in paused state. Persist Meta IDs and idempotency keys before activation.
- Use an explicit lifecycle: `draft -> awaiting_payment -> paid_pending_review -> approved_scheduled -> preparing -> scheduled -> active -> completed`; include terminal `rejected`, `cancelled`, `failed`, and `refund_review` states where appropriate.
- A worker/cron endpoint must use a secret, process due start/end jobs idempotently, use row locks/leases, and record attempts/errors. Do not assume Vercel Hobby supports frequent cron schedules; check current plan limits and choose a supported cadence or external scheduler.
- At end time, pause delivery. Never delete campaigns automatically; retain IDs and audit history.
- If Meta rejects the creative, the account is restricted, or the API fails, keep a clear status and do not silently spend a different amount or extend the schedule.

## Security and compliance

- Enforce authenticated ownership of the listing and promotion order on every customer endpoint.
- Keep Meta credentials in server-side environment variables / secure secrets only.
- Require the correct Meta Marketing API permissions and access level, app review where required, business verification where applicable, and a stable system-user token with access to the intended ad account and Instagram asset.
- Add admin controls for package pricing, moderation, campaign pause/cancel, and audit history; require privileged server-side roles.
- Never launch a paid campaign before verified payment, moderation approval, valid schedule, and available configured Meta integration.
- Do not use the 1zoomda Facebook Page or legacy Instagram identity as the ad identity for RoyalHouse promotions.

## Implementation slices

### Slice 1 — product foundation
- Add promotion package matrix and promotion order schema with RLS disabled for direct client writes; expose access only through ownership-checked server APIs and service-role worker.
- Add server quote/order creation APIs and cabinet UI for listing selection, duration, daily budget tier, scheduled start, fixed one-time total, and payment.
- Reuse the existing Click/Payme monetization payment-attempt adapter and wallet payment only after ensuring wallet checkout can safely support this new product type.
- Add tests for price tampering, ownership, idempotent order creation/payment, and schedule validation.

### Slice 2 — Meta integration
- Add a server-only Meta Marketing API client, account/Instagram identity validation, campaign creation in PAUSED state, and safe error mapping.
- Add admin moderation and Meta campaign state visibility.
- Add integration tests with mocked Graph API responses.

### Slice 3 — scheduler and reporting
- Add due-job processor to activate/pause campaigns at exact Asia/Tashkent times, with retries and audit events.
- Sync Ads Insights and store daily metric snapshots.
- Add tracked listing redirect and owner dashboard metrics for paid-attributed listing visits.
- Verify scheduled start/end behavior and reporting in Preview before any production rollout.

## Release gates / current blockers

- No Meta Marketing API access token or app permissions have been verified by the application yet. The Business Portfolio and ad-account UI linkage alone do not prove API access.
- Confirm Meta App has `ads_management` and `ads_read` access, appropriate business/Instagram permissions, required App Review / Standard Access, and an authorized system-user token for the correct assets.
- Confirm which Facebook Page is linked to `@royal.houseuz`; the currently visible ad account belongs to the 1zoomda portfolio and Ads Manager previously reported that the selected Facebook Page was missing or inaccessible.
- Pricing amounts are intentionally not set here; an admin must configure the fixed matrix before any package can be sold.
- No Production database migration, Meta campaign, ad spend, merge, or deployment is authorized by this plan.

## Acceptance criteria

- Customer sees one exact UZS total and pays once.
- Repeated callbacks/retries never debit twice or create duplicate campaigns.
- Only approved, owned, eligible listings can be promoted.
- The campaign always uses `@royal.houseuz` and the intended ad account.
- The ad starts and stops at the selected Tashkent-local times.
- Cabinet distinguishes reach/impressions/clicks/profile visits from attributable listing-page visits.
- Customer-facing views never reveal another visitor's personal identity.
- All operations are auditable and failures are visible; no campaign launches or spends before all gates pass.
