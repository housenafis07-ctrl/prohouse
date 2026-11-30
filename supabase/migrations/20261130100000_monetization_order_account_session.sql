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
