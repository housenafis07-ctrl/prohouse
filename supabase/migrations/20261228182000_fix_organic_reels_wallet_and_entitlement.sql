begin;

-- Patch the live wallet RPC signature/condition without changing its scope.
do $wallet$
declare v_def text;
begin
  select pg_get_functiondef('public.pay_monetization_order_from_wallet(uuid,uuid)'::regprocedure)
    into v_def;

  if position('and product_code <> ''instagram_reels_single''' in v_def) = 0 then
    v_def := replace(
      v_def,
      $old$and product_code <> 'telegram_channel_post'
      and product_code !~ '^instagram_listing_(1|3|7)d$'$old$,
      $new$and product_code <> 'telegram_channel_post'
      and product_code !~ '^instagram_listing_(1|3|7)d$'
      and product_code <> 'instagram_reels_single'$new$
    );
  end if;

  if position('and product_code <> ''instagram_reels_single''' in v_def) = 0 then
    raise exception 'INSTAGRAM_REELS_WALLET_ALLOWLIST_PATCH_FAILED';
  end if;

  -- Use a dedicated description for the organic Reels product.
  v_def := replace(
    v_def,
    $old$when exists (
        select 1 from public.monetization_order_items
        where order_id = v_order.id and (product_code ~ '^instagram_listing_(1|3|7)d$' or product_code = 'instagram_reels_single')
      ) then 'Monetizatsiya: Instagram reklama'$old$,
    $new$when exists (
        select 1 from public.monetization_order_items
        where order_id = v_order.id and product_code = 'instagram_reels_single'
      ) then 'Monetizatsiya: Instagram organik Reels'
      when exists (
        select 1 from public.monetization_order_items
        where order_id = v_order.id and product_code ~ '^instagram_listing_(1|3|7)d$'
      ) then 'Monetizatsiya: Instagram reklama'$new$
  );

  execute v_def;
end
$wallet$;

-- Current Production already treats content entitlements as non-expiring.
-- Keep this migration safe for environments where that adjustment is absent.
do $activation$
declare v_def text;
begin
  select pg_get_functiondef('public.activate_monetization_order(uuid)'::regprocedure)
    into v_def;

  if position($check$when p.product_type in ('extra_listing','content') then null$check$ in v_def) = 0 then
    v_def := replace(
      v_def,
      $old$when p.product_type = 'extra_listing' then null$old$,
      $new$when p.product_type in ('extra_listing','content') then null$new$
    );
  end if;

  if position($check$when p.product_type in ('extra_listing','content') then null$check$ in v_def) = 0 then
    raise exception 'INSTAGRAM_CONTENT_ENTITLEMENT_PATCH_FAILED';
  end if;

  execute v_def;
end
$activation$;

commit;
