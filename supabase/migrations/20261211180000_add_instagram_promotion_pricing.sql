begin;

create table if not exists public.instagram_promotion_pricing (
  id boolean primary key default true check (id = true),
  daily_budget_usd numeric(10,2) not null default 2.50 check (daily_budget_usd >= 2.50),
  fx_rate_uzs numeric(18,4) not null default 12101.96 check (fx_rate_uzs > 0),
  markup_multiplier numeric(8,3) not null default 3.000 check (markup_multiplier >= 1),
  rounding_step_uzs integer not null default 1000 check (rounding_step_uzs > 0),
  sales_enabled boolean not null default false,
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);

insert into public.instagram_promotion_pricing (id) values (true)
on conflict (id) do nothing;

insert into public.monetization_products
  (code,name,name_ru,description,description_ru,price_uzs,duration_days,boost_rank,badge,product_type,audience,unit,quantity,active,metadata)
values
  ('instagram_listing_1d','Instagram reklama — 1 kun','Реклама Instagram — 1 день','RoyalHouse rasmiy Instagram sahifasida e’lon reklamasi.','Реклама объявления в официальном Instagram RoyalHouse.',0,1,0,'Instagram','advertising','all','day',1,false,'{"channel":"instagram","duration_days":1,"availability":"planned"}'::jsonb),
  ('instagram_listing_3d','Instagram reklama — 3 kun','Реклама Instagram — 3 дня','RoyalHouse rasmiy Instagram sahifasida e’lon reklamasi.','Реклама объявления в официальном Instagram RoyalHouse.',0,3,0,'Instagram','advertising','all','day',1,false,'{"channel":"instagram","duration_days":3,"availability":"planned"}'::jsonb),
  ('instagram_listing_7d','Instagram reklama — 7 kun','Реклама Instagram — 7 дней','RoyalHouse rasmiy Instagram sahifasida e’lon reklamasi.','Реклама объявления в официальном Instagram RoyalHouse.',0,7,0,'Instagram','advertising','all','day',1,false,'{"channel":"instagram","duration_days":7,"availability":"planned"}'::jsonb)
on conflict (code) do nothing;

alter table public.instagram_promotion_pricing enable row level security;
revoke all on public.instagram_promotion_pricing from anon, authenticated;
grant select, insert, update on public.instagram_promotion_pricing to service_role;

create or replace function public.admin_update_instagram_promotion_pricing(
  p_daily_budget_usd numeric,
  p_fx_rate_uzs numeric,
  p_markup_multiplier numeric,
  p_rounding_step_uzs integer,
  p_sales_enabled boolean,
  p_admin_user_id uuid
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_old public.instagram_promotion_pricing%rowtype;
  v_price numeric(18,2);
  v_code text;
  v_days integer;
  v_old_product public.monetization_products%rowtype;
  v_updated integer := 0;
begin
  if p_daily_budget_usd is null or p_daily_budget_usd < 2.50 or p_daily_budget_usd > 10000 then raise exception 'INVALID_DAILY_BUDGET'; end if;
  if p_fx_rate_uzs is null or p_fx_rate_uzs <= 0 or p_fx_rate_uzs > 1000000 then raise exception 'INVALID_FX_RATE'; end if;
  if p_markup_multiplier is null or p_markup_multiplier < 1 or p_markup_multiplier > 20 then raise exception 'INVALID_MARKUP'; end if;
  if p_rounding_step_uzs is null or p_rounding_step_uzs < 1 or p_rounding_step_uzs > 10000000 then raise exception 'INVALID_ROUNDING'; end if;
  if p_sales_enabled is null or p_admin_user_id is null then raise exception 'INVALID_ADMIN_UPDATE'; end if;

  select * into v_old from public.instagram_promotion_pricing where id = true for update;
  if not found then raise exception 'PRICING_CONFIG_NOT_FOUND'; end if;

  update public.instagram_promotion_pricing
  set daily_budget_usd=p_daily_budget_usd, fx_rate_uzs=p_fx_rate_uzs,
      markup_multiplier=p_markup_multiplier, rounding_step_uzs=p_rounding_step_uzs,
      sales_enabled=p_sales_enabled, updated_by=p_admin_user_id, updated_at=now()
  where id=true;

  foreach v_days in array array[1,3,7] loop
    v_code := 'instagram_listing_' || v_days || 'd';
    v_price := ceil((p_daily_budget_usd * v_days * p_fx_rate_uzs * p_markup_multiplier) / p_rounding_step_uzs) * p_rounding_step_uzs;
    select * into v_old_product from public.monetization_products where code=v_code for update;
    if not found then raise exception 'INSTAGRAM_PRODUCT_MISSING: %', v_code; end if;
    update public.monetization_products
      set price_uzs=v_price, duration_days=v_days, active=p_sales_enabled,
          metadata=coalesce(metadata,'{}'::jsonb) || jsonb_build_object(
            'channel','instagram','duration_days',v_days,'daily_budget_usd',p_daily_budget_usd,
            'fx_rate_uzs',p_fx_rate_uzs,'markup_multiplier',p_markup_multiplier,
            'rounding_step_uzs',p_rounding_step_uzs,'availability',case when p_sales_enabled then 'enabled' else 'planned' end
          ),
          updated_at=now()
      where code=v_code;
    insert into public.monetization_price_audit(
      product_code,admin_user_id,old_price_uzs,new_price_uzs,
      old_duration_days,new_duration_days,old_active,new_active
    ) values (v_code,p_admin_user_id,v_old_product.price_uzs,v_price,v_days,v_days,v_old_product.active,p_sales_enabled);
    v_updated := v_updated + 1;
  end loop;

  return jsonb_build_object(
    'daily_budget_usd',p_daily_budget_usd,'fx_rate_uzs',p_fx_rate_uzs,
    'markup_multiplier',p_markup_multiplier,'rounding_step_uzs',p_rounding_step_uzs,
    'sales_enabled',p_sales_enabled,'updated_packages',v_updated
  );
end;
$$;

revoke all on function public.admin_update_instagram_promotion_pricing(numeric,numeric,numeric,integer,boolean,uuid) from public, anon, authenticated;
grant execute on function public.admin_update_instagram_promotion_pricing(numeric,numeric,numeric,integer,boolean,uuid) to service_role;

commit;
