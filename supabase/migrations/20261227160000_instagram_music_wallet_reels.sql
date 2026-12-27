begin;

-- Private storage-backed music catalog. Only service_role can manage metadata;
-- customers receive short-lived signed URLs for active, licensed tracks.
create table if not exists public.instagram_music_tracks (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(trim(title)) between 1 and 120),
  mood text not null check (mood in ('calm','modern','premium','dynamic')),
  storage_path text not null unique,
  mime_type text not null check (mime_type in ('audio/mpeg','audio/mp4','audio/aac','audio/wav','audio/x-wav','audio/ogg')),
  duration_seconds integer check (duration_seconds is null or duration_seconds between 1 and 900),
  license_name text not null check (length(trim(license_name)) between 1 and 180),
  license_reference text,
  commercial_use_confirmed boolean not null default false,
  active boolean not null default false,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint instagram_music_commercial_rights check (commercial_use_confirmed = false or length(trim(license_name)) > 0)
);
create index if not exists instagram_music_tracks_active_mood_idx
  on public.instagram_music_tracks(mood,title) where active = true and commercial_use_confirmed = true;
alter table public.instagram_music_tracks enable row level security;
revoke all on public.instagram_music_tracks from anon, authenticated;
grant select,insert,update,delete on public.instagram_music_tracks to service_role;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('instagram-music-library','instagram-music-library',false,20971520,
  array['audio/mpeg','audio/mp4','audio/aac','audio/wav','audio/x-wav','audio/ogg'])
on conflict (id) do update set public=false,file_size_limit=20971520,
  allowed_mime_types=excluded.allowed_mime_types;

-- Reels creation is an advertising product tied to an owned, active listing.
-- The existing order RPC enforces owner, audience, product activation and idempotency.
-- Create monetization orders for the signed first-party account session.
-- The user ID is supplied only by the server after verifying the HttpOnly HMAC cookie.
create or replace function public.create_monetization_order_for_account(
  p_user_id uuid,
  p_product_code text,
  p_listing_id uuid default null,
  p_quantity integer default 1,
  p_idempotency_key text default null
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  p public.monetization_products%rowtype;
  v_order_id uuid;
  v_item public.monetization_order_items%rowtype;
  v_listing_status text;
  v_is_verified_realtor boolean := false;
  v_total numeric(18,2);
begin
  if p_user_id is null then raise exception 'AUTH_REQUIRED'; end if;
  if p_quantity is null or p_quantity < 1 or p_quantity > 100 then raise exception 'INVALID_QUANTITY'; end if;

  select * into p
  from public.monetization_products
  where code = p_product_code and active = true;
  if not found then raise exception 'PRODUCT_NOT_AVAILABLE'; end if;

  if p.audience = 'partner' then
    select exists(
      select 1 from public.realtor_profiles rp
      where rp.user_id = p_user_id and rp.verification_status = 'verified'
    ) into v_is_verified_realtor;
    if not v_is_verified_realtor and not exists(
      select 1 from public.profiles where id = p_user_id and account_type = 'partner'
    ) then
      raise exception 'PRODUCT_NOT_ALLOWED';
    end if;
  elsif p.audience <> 'all' and not exists(
    select 1 from public.profiles where id = p_user_id and account_type = p.audience
  ) then
    raise exception 'PRODUCT_NOT_ALLOWED';
  end if;

  if p.product_type in ('top','up','bump','highlight','premium','advertising') and p_listing_id is null then
    raise exception 'LISTING_REQUIRED';
  end if;

  if p_listing_id is not null then
    select status into v_listing_status
    from public.listings
    where id = p_listing_id and owner_id = p_user_id
    for share;
    if not found then raise exception 'LISTING_NOT_OWNED'; end if;
    if p.product_type = 'advertising' then
      if v_listing_status <> 'active' then raise exception 'LISTING_NOT_PURCHASABLE'; end if;
    elsif p.product_type in ('top','up','bump','highlight','premium')
      and v_listing_status not in ('active','moderation') then
      raise exception 'LISTING_NOT_PURCHASABLE';
    end if;
  end if;

  if p_idempotency_key is not null then
    select id into v_order_id
    from public.monetization_orders
    where user_id = p_user_id and idempotency_key = p_idempotency_key;
    if v_order_id is not null then
      select * into v_item
      from public.monetization_order_items
      where order_id = v_order_id
      order by created_at
      limit 1;
      if not found or v_item.product_code <> p.code
        or v_item.listing_id is distinct from p_listing_id
        or v_item.quantity <> p_quantity then
        raise exception 'IDEMPOTENCY_KEY_REUSED';
      end if;
      return v_order_id;
    end if;
  end if;

  v_total := p.price_uzs * p_quantity;
  insert into public.monetization_orders(user_id,status,subtotal_uzs,provider,idempotency_key)
  values(p_user_id,'awaiting_payment',v_total,'unconfigured',p_idempotency_key)
  returning id into v_order_id;

  insert into public.monetization_order_items(order_id,product_code,listing_id,quantity,unit_price_uzs)
  values(v_order_id,p.code,p_listing_id,p_quantity,p.price_uzs);

  return v_order_id;
end;
$$;

revoke all on function public.create_monetization_order_for_account(uuid,text,uuid,integer,text) from public, anon, authenticated;
grant execute on function public.create_monetization_order_for_account(uuid,text,uuid,integer,text) to service_role;

-- Wallet payment: allow the standalone Reels creative package in addition to
-- existing Instagram duration packages and Telegram posts. No Meta activation here.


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
      and product_code !~ '^instagram_listing_(1|3|7)d
  ) then
    raise exception 'ORDER_PRODUCT_NOT_SUPPORTED' using errcode = 'P0001';
  end if;

  if exists (
    select 1
    from public.monetization_order_items i
    left join public.listings l on l.id = i.listing_id
    where i.order_id = v_order.id
      and (i.product_code ~ '^instagram_listing_(1|3|7)d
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
        where order_id = v_order.id and (product_code ~ '^instagram_listing_(1|3|7)d
      ) then 'Monetizatsiya: Instagram Reels / Target'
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



      and product_code <> 'instagram_reels_single'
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
 or i.product_code = 'instagram_reels_single')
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

      and product_code <> 'instagram_reels_single'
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
 or product_code = 'instagram_reels_single')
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

      and product_code <> 'instagram_reels_single'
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
 or i.product_code = 'instagram_reels_single')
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

      and product_code <> 'instagram_reels_single'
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


commit;
