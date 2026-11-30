begin;

create table if not exists public.wallet_topup_payments (
  id uuid primary key default gen_random_uuid(),
  wallet_id uuid not null references public.wallet_accounts(id) on delete restrict,
  user_id uuid not null references auth.users(id) on delete restrict,
  amount_uzs numeric(18,2) not null check (amount_uzs >= 10000 and amount_uzs <= 50000000),
  provider text not null check (provider in ('click','payme')),
  provider_payment_id text,
  provider_prepare_id bigint,
  checkout_url text,
  status text not null default 'pending' check (status in ('pending','processing','paid','failed','cancelled','refund_review')),
  provider_payload jsonb not null default '{}'::jsonb,
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists wallet_topup_provider_payment_key
  on public.wallet_topup_payments(provider, provider_payment_id)
  where provider_payment_id is not null;
create unique index if not exists wallet_topup_provider_prepare_key
  on public.wallet_topup_payments(provider, provider_prepare_id)
  where provider_prepare_id is not null;
create index if not exists wallet_topup_user_created_idx
  on public.wallet_topup_payments(user_id, created_at desc);

alter table public.wallet_topup_payments enable row level security;
revoke all on public.wallet_topup_payments from anon, authenticated;
grant select on public.wallet_topup_payments to authenticated;
grant all on public.wallet_topup_payments to service_role;
create policy wallet_topup_select_own on public.wallet_topup_payments
  for select to authenticated using (user_id = (select auth.uid()));

create or replace function public.create_wallet_topup(p_amount_uzs numeric, p_provider text)
returns public.wallet_topup_payments
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_wallet public.wallet_accounts%rowtype;
  v_topup public.wallet_topup_payments%rowtype;
  v_provider text := lower(btrim(coalesce(p_provider,'')));
begin
  if v_user_id is null then raise exception 'AUTH_REQUIRED' using errcode='42501'; end if;
  if v_provider not in ('click','payme') then raise exception 'INVALID_PROVIDER' using errcode='22023'; end if;
  if p_amount_uzs is null or p_amount_uzs <> round(p_amount_uzs) or p_amount_uzs < 10000 or p_amount_uzs > 50000000 then
    raise exception 'INVALID_TOPUP_AMOUNT' using errcode='22023';
  end if;

  select * into v_wallet from public.wallet_accounts
    where user_id=v_user_id and status='active' for update;
  if not found then raise exception 'WALLET_NOT_FOUND'; end if;

  insert into public.wallet_topup_payments(wallet_id,user_id,amount_uzs,provider)
    values(v_wallet.id,v_user_id,p_amount_uzs,v_provider)
    returning * into v_topup;
  return v_topup;
end;
$$;

create or replace function public.complete_wallet_topup(
  p_topup_id uuid,
  p_provider text,
  p_provider_transaction_id text,
  p_amount_uzs numeric,
  p_provider_payload jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_topup public.wallet_topup_payments%rowtype;
  v_balance numeric(18,2);
  v_tx_id uuid;
begin
  if p_topup_id is null or nullif(btrim(coalesce(p_provider_transaction_id,'')),'') is null then
    raise exception 'INVALID_TOPUP_CONFIRMATION';
  end if;

  select * into v_topup from public.wallet_topup_payments
    where id=p_topup_id and provider=p_provider for update;
  if not found then raise exception 'TOPUP_NOT_FOUND'; end if;
  if v_topup.amount_uzs <> p_amount_uzs then raise exception 'TOPUP_AMOUNT_MISMATCH'; end if;
  if v_topup.provider_payment_id is not null and v_topup.provider_payment_id <> p_provider_transaction_id then
    raise exception 'TOPUP_TRANSACTION_MISMATCH';
  end if;
  if v_topup.status='paid' then
    select balance into v_balance from public.wallet_accounts where id=v_topup.wallet_id;
    return jsonb_build_object('paid',true,'already_paid',true,'balance',v_balance);
  end if;
  if v_topup.status <> 'processing' then raise exception 'TOPUP_NOT_PROCESSING'; end if;

  update public.wallet_accounts
    set balance=balance+v_topup.amount_uzs, updated_at=now()
    where id=v_topup.wallet_id and status='active'
    returning balance into v_balance;
  if not found then raise exception 'WALLET_NOT_ACTIVE'; end if;

  insert into public.wallet_transactions(wallet_id,user_id,type,amount,balance_after,description,status,provider,provider_transaction_id)
    values(v_topup.wallet_id,v_topup.user_id,'deposit',v_topup.amount_uzs,v_balance,
      'RoyalHouse hisobini '||upper(v_topup.provider)||' orqali to‘ldirish','completed',v_topup.provider,
      v_topup.provider||':'||p_provider_transaction_id)
    returning id into v_tx_id;

  update public.wallet_topup_payments
    set status='paid', provider_payment_id=p_provider_transaction_id,
        provider_payload=coalesce(p_provider_payload,'{}'::jsonb),
        paid_at=now(), updated_at=now()
    where id=v_topup.id;

  return jsonb_build_object('paid',true,'already_paid',false,'balance',v_balance,'transaction_id',v_tx_id);
end;
$$;

revoke all on function public.create_wallet_topup(numeric,text) from public, anon;
grant execute on function public.create_wallet_topup(numeric,text) to authenticated;
revoke all on function public.complete_wallet_topup(uuid,text,text,numeric,jsonb) from public, anon, authenticated;
grant execute on function public.complete_wallet_topup(uuid,text,text,numeric,jsonb) to service_role;


create or replace function public.cancel_wallet_topup(
  p_topup_id uuid,
  p_provider text,
  p_provider_transaction_id text,
  p_cancel_reason integer,
  p_provider_payload jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $wallet_refund$
declare
  v_topup public.wallet_topup_payments%rowtype;
  v_balance numeric(18,2);
  v_refund boolean := false;
begin
  select * into v_topup from public.wallet_topup_payments
    where id=p_topup_id and provider=p_provider and provider_payment_id=p_provider_transaction_id
    for update;
  if not found then raise exception 'TOPUP_NOT_FOUND'; end if;

  if v_topup.status in ('cancelled','refund_review') then
    return jsonb_build_object(
      'cancelled',true,
      'already_cancelled',true,
      'refunded',false,
      'requires_admin_review',v_topup.status='refund_review'
    );
  end if;

  if v_topup.status='paid' then
    select balance into v_balance from public.wallet_accounts
      where id=v_topup.wallet_id and status='active' for update;
    if not found then raise exception 'WALLET_NOT_ACTIVE'; end if;
    if v_balance < v_topup.amount_uzs then
      update public.wallet_topup_payments
        set status='refund_review',
            provider_payload=coalesce(p_provider_payload,'{}'::jsonb),
            updated_at=now()
        where id=v_topup.id;
      return jsonb_build_object(
        'cancelled',true,
        'already_cancelled',false,
        'refunded',false,
        'requires_admin_review',true,
        'balance',v_balance
      );
    end if;

    update public.wallet_accounts
      set balance=balance-v_topup.amount_uzs, updated_at=now()
      where id=v_topup.wallet_id
      returning balance into v_balance;

    insert into public.wallet_transactions(wallet_id,user_id,type,amount,balance_after,description,status,provider,provider_transaction_id)
      values(v_topup.wallet_id,v_topup.user_id,'withdrawal',v_topup.amount_uzs,v_balance,
        'Payme orqali hisob to‘ldirish qaytarildi','completed',v_topup.provider,
        v_topup.provider||':refund:'||p_provider_transaction_id);
    v_refund := true;
  elsif v_topup.status not in ('pending','processing') then
    raise exception 'TOPUP_NOT_CANCELLABLE';
  end if;

  update public.wallet_topup_payments
    set status='cancelled', provider_payload=coalesce(p_provider_payload,'{}'::jsonb), updated_at=now()
    where id=v_topup.id;

  return jsonb_build_object('cancelled',true,'already_cancelled',false,'refunded',v_refund,'balance',v_balance);
end;
$wallet_refund$;

revoke all on function public.cancel_wallet_topup(uuid,text,text,integer,jsonb) from public, anon, authenticated;
grant execute on function public.cancel_wallet_topup(uuid,text,text,integer,jsonb) to service_role;


commit;
