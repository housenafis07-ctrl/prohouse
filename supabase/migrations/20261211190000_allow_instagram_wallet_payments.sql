begin;

-- Extend the existing RoyalHouse cash-wallet checkout to Instagram listing
-- promotion packages. Keep the existing Telegram channel-post behavior intact.
-- The order row lock makes the debit idempotent under concurrent/retried calls.
create or replace function public.pay_monetization_order_from_wallet(
  p_order_id uuid,
  p_user_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_order public.monetization_orders%rowtype;
  v_wallet public.wallet_accounts%rowtype;
  v_item record;
  v_tx_id uuid;
  v_balance numeric(18,2);
  v_has_supported_item boolean := false;
begin
  if p_order_id is null or p_user_id is null then
    raise exception 'ORDER_NOT_FOUND' using errcode = '22023';
  end if;

  select * into v_order
  from public.monetization_orders
  where id = p_order_id and user_id = p_user_id
  for update;

  if not found then raise exception 'ORDER_NOT_FOUND' using errcode = 'P0002'; end if;

  if v_order.status = 'paid' then
    if v_order.provider <> 'wallet' then
      raise exception 'ORDER_NOT_PAYABLE' using errcode = 'P0001';
    end if;
    select balance into v_balance
    from public.wallet_accounts
    where user_id = p_user_id and status = 'active';
    return jsonb_build_object(
      'paid', true, 'already_paid', true,
      'balance', coalesce(v_balance, 0)
    );
  end if;

  if v_order.status not in ('pending', 'awaiting_payment')
     or v_order.provider not in ('unconfigured', 'wallet') then
    raise exception 'ORDER_NOT_PAYABLE' using errcode = 'P0001';
  end if;

  if not exists (
    select 1 from public.monetization_order_items
    where order_id = v_order.id
  ) then
    raise exception 'ORDER_ITEMS_NOT_FOUND' using errcode = 'P0001';
  end if;

  -- Do not let this narrowly scoped wallet RPC pay unrelated products.
  if exists (
    select 1
    from public.monetization_order_items
    where order_id = v_order.id
      and product_code <> 'telegram_channel_post'
      and product_code !~ '^instagram_listing_(1|3|7)d$'
  ) then
    raise exception 'ORDER_PRODUCT_NOT_SUPPORTED' using errcode = 'P0001';
  end if;

  if exists (
    select 1
    from public.monetization_order_items i
    left join public.listings l on l.id = i.listing_id
    where i.order_id = v_order.id
      and i.product_code ~ '^instagram_listing_(1|3|7)d$'
      and (
        i.listing_id is null
        or l.id is null
        or l.owner_id <> p_user_id
        or l.status <> 'active'
      )
  ) then
    raise exception 'INSTAGRAM_LISTING_NOT_ELIGIBLE' using errcode = 'P0001';
  end if;

  select * into v_wallet
  from public.wallet_accounts
  where user_id = p_user_id and status = 'active'
  for update;

  if not found then raise exception 'WALLET_NOT_FOUND' using errcode = 'P0002'; end if;
  if v_wallet.balance < v_order.subtotal_uzs then
    raise exception 'INSUFFICIENT_BALANCE' using errcode = 'P0001';
  end if;

  update public.wallet_accounts
  set balance = balance - v_order.subtotal_uzs
  where id = v_wallet.id;

  select listing_id into v_item
  from public.monetization_order_items
  where order_id = v_order.id
  order by created_at, id
  limit 1;

  insert into public.wallet_transactions(
    wallet_id, user_id, listing_id, type, amount, balance_after,
    description, status, provider
  ) values (
    v_wallet.id, p_user_id, v_item.listing_id, 'purchase',
    v_order.subtotal_uzs, v_wallet.balance - v_order.subtotal_uzs,
    case
      when exists (
        select 1 from public.monetization_order_items
        where order_id = v_order.id and product_code ~ '^instagram_listing_(1|3|7)d$'
      ) then 'Monetizatsiya: Instagram reklama'
      else 'Monetizatsiya: Telegram kanalga joylashtirish'
    end,
    'completed', 'wallet'
  ) returning id into v_tx_id;

  update public.monetization_orders
  set status = 'paid', provider = 'wallet',
      provider_order_id = v_tx_id::text, updated_at = now()
  where id = v_order.id;

  -- Create the standard paid entitlement. Meta campaign creation/activation
  -- remains a separate, idempotent fulfilment step and is never done in this RPC.
  perform public.activate_monetization_order(v_order.id);

  return jsonb_build_object(
    'paid', true, 'already_paid', false,
    'balance', v_wallet.balance - v_order.subtotal_uzs,
    'transaction_id', v_tx_id, 'order_id', v_order.id
  );
end;
$$;

revoke all on function public.pay_monetization_order_from_wallet(uuid, uuid) from public, anon, authenticated;
grant execute on function public.pay_monetization_order_from_wallet(uuid, uuid) to service_role;

commit;
