begin;

-- The Instagram checkout UI only lists active monetization products.
-- Keep the three paid-target durations purchasable, but do not launch ads:
-- paid orders enter instagram_ad_campaigns as paid_pending_review and require
-- a separate admin approval before any scheduling/activation.
do $preflight$
begin
  if not exists (select 1 from public.instagram_promotion_pricing where id = true) then
    raise exception 'INSTAGRAM_PRICING_CONFIG_MISSING';
  end if;
  if (select count(*) from public.monetization_products
      where code in ('instagram_listing_1d','instagram_listing_3d','instagram_listing_7d')) <> 3 then
    raise exception 'INSTAGRAM_TARGET_PRODUCTS_MISSING';
  end if;
end
$preflight$;

-- Align prices with the existing saved pricing formula. In particular this
-- repairs the inconsistent 1-day value (1,000 UZS) to the formula result.
update public.monetization_products p
set price_uzs = ceil(
      (cfg.daily_budget_usd * p.duration_days * cfg.fx_rate_uzs * cfg.markup_multiplier)
      / cfg.rounding_step_uzs
    ) * cfg.rounding_step_uzs,
    active = true,
    metadata = coalesce(p.metadata, '{}'::jsonb) || jsonb_build_object(
      'channel','instagram',
      'duration_days',p.duration_days,
      'daily_budget_usd',cfg.daily_budget_usd,
      'fx_rate_uzs',cfg.fx_rate_uzs,
      'markup_multiplier',cfg.markup_multiplier,
      'rounding_step_uzs',cfg.rounding_step_uzs,
      'availability','enabled',
      'requires_admin_moderation',true,
      'ad_activation','admin_approval_only'
    ),
    updated_at = now()
from public.instagram_promotion_pricing cfg
where cfg.id = true
  and p.code in ('instagram_listing_1d','instagram_listing_3d','instagram_listing_7d')
  and p.duration_days in (1,3,7);

update public.instagram_promotion_pricing
set sales_enabled = true, updated_at = now()
where id = true;

-- Defensive assertion: all three durations must now be available for checkout.
do $verify$
begin
  if exists (
    select 1 from public.monetization_products
    where code in ('instagram_listing_1d','instagram_listing_3d','instagram_listing_7d')
      and (active is not true or price_uzs <= 0)
  ) then
    raise exception 'INSTAGRAM_TARGET_CHECKOUT_NOT_READY';
  end if;
end
$verify$;

commit;
