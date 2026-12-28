begin;

-- Enable the existing 1-, 3- and 7-day Instagram Target products for checkout.
-- IMPORTANT: do not alter price_uzs here. The owner has intentionally set
-- temporary test prices (currently 1,000 UZS on the test offer) and will set
-- commercial prices after end-to-end payment tests pass.
-- Paid target orders still enter paid_pending_review and require admin approval.

do $preflight$
begin
  if not exists (select 1 from public.instagram_promotion_pricing where id = true) then
    raise exception 'INSTAGRAM_PRICING_CONFIG_MISSING';
  end if;
  if (select count(*) from public.monetization_products
      where code in ('instagram_listing_1d','instagram_listing_3d','instagram_listing_7d')) <> 3 then
    raise exception 'INSTAGRAM_TARGET_PRODUCTS_MISSING';
  end if;
  if exists (
    select 1 from public.monetization_products
    where code in ('instagram_listing_1d','instagram_listing_3d','instagram_listing_7d')
      and (price_uzs is null or price_uzs <= 0)
  ) then
    raise exception 'INSTAGRAM_TARGET_PRICE_MISSING';
  end if;
end
$preflight$;

update public.monetization_products
set active = true,
    metadata = coalesce(metadata, '{}'::jsonb) || jsonb_build_object(
      'channel','instagram',
      'duration_days',duration_days,
      'availability','enabled',
      'requires_admin_moderation',true,
      'ad_activation','admin_approval_only'
    ),
    updated_at = now()
where code in ('instagram_listing_1d','instagram_listing_3d','instagram_listing_7d')
  and duration_days in (1,3,7);

update public.instagram_promotion_pricing
set sales_enabled = true, updated_at = now()
where id = true;

do $verify$
begin
  if exists (
    select 1 from public.monetization_products
    where code in ('instagram_listing_1d','instagram_listing_3d','instagram_listing_7d')
      and (active is not true or price_uzs is null or price_uzs <= 0)
  ) then
    raise exception 'INSTAGRAM_TARGET_CHECKOUT_NOT_READY';
  end if;
end
$verify$;

commit;
