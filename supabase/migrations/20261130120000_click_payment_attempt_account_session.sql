begin;

-- RoyalHouse orders are authenticated by the signed rh_account_session cookie.
-- The API verifies that cookie before calling this service-role-only function.
-- This avoids relying on auth.uid() from a separate Supabase browser session.
create or replace function public.create_monetization_payment_attempt_for_account(
  p_user_id uuid,
  p_order_id uuid,
  p_provider text,
  p_idempotency_key text
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_order public.monetization_orders%rowtype;
  v_attempt public.monetization_payment_attempts%rowtype;
  v_provider text := lower(btrim(coalesce(p_provider, '')));
  v_key text := btrim(coalesce(p_idempotency_key, ''));
begin
  if p_user_id is null then raise exception 'AUTH_REQUIRED'; end if;
  if p_order_id is null then raise exception 'ORDER_REQUIRED'; end if;
  if v_provider not in ('click', 'payme') then raise exception 'UNSUPPORTED_PAYMENT_PROVIDER'; end if;
  if v_key = '' or length(v_key) > 128 then raise exception 'INVALID_PAYMENT_IDEMPOTENCY_KEY'; end if;

  select * into v_order
  from public.monetization_orders
  where id = p_order_id and user_id = p_user_id
  for update;

  if not found then raise exception 'ORDER_NOT_FOUND'; end if;
  if v_order.status not in ('pending', 'awaiting_payment') then raise exception 'ORDER_NOT_PAYABLE'; end if;
  if v_order.provider not in ('unconfigured', v_provider) then raise exception 'PAYMENT_PROVIDER_MISMATCH'; end if;

  select * into v_attempt
  from public.monetization_payment_attempts
  where idempotency_key = v_key;

  if found then
    if v_attempt.order_id <> v_order.id or v_attempt.provider <> v_provider or v_attempt.user_id <> p_user_id then
      raise exception 'PAYMENT_IDEMPOTENCY_KEY_CONFLICT';
    end if;
    return v_attempt.id;
  end if;

  select * into v_attempt
  from public.monetization_payment_attempts
  where order_id = v_order.id and provider = v_provider and status in ('pending', 'processing')
  order by created_at desc
  limit 1;

  if found then return v_attempt.id; end if;

  insert into public.monetization_payment_attempts (
    order_id, user_id, provider, status, amount_uzs, currency, idempotency_key
  ) values (
    v_order.id, p_user_id, v_provider, 'pending', v_order.subtotal_uzs, v_order.currency, v_key
  )
  returning * into v_attempt;

  update public.monetization_orders
  set status = 'awaiting_payment', provider = v_provider, updated_at = now()
  where id = v_order.id;

  return v_attempt.id;
end;
$$;

revoke all on function public.create_monetization_payment_attempt_for_account(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.create_monetization_payment_attempt_for_account(uuid, uuid, text, text) to service_role;

commit;
