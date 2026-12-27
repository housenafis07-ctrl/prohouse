begin;

-- Standalone Reels creation has a fixed service price. Target packages include
-- this same creative fee plus the duration-based media/management component.
insert into public.monetization_products
  (code,name,name_ru,description,description_ru,price_uzs,duration_days,boost_rank,badge,product_type,audience,unit,quantity,active,metadata)
values
  ('instagram_reels_single','Instagram Reels — tayyorlash','Instagram Reels — создание','E’lon asosida Reels video tayyorlash, dizayn va matn.','Создание Reels-видео на основе объявления, дизайн и текст.',99000,0,0,'Instagram','advertising','all','piece',1,true,'{"channel":"instagram","service":"reels","availability":"enabled"}'::jsonb)
on conflict (code) do update set
  name=excluded.name,name_ru=excluded.name_ru,description=excluded.description,
  description_ru=excluded.description_ru,price_uzs=excluded.price_uzs,
  metadata=coalesce(public.monetization_products.metadata,'{}'::jsonb) || excluded.metadata;


create table if not exists public.instagram_music_library (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(trim(title)) between 1 and 120),
  mood text not null check (mood in ('calm','modern','premium','dynamic')),
  audio_url text not null,
  mime_type text not null default 'audio/mpeg',
  source_name text not null,
  source_url text not null,
  license_name text not null,
  license_url text not null,
  commercial_use_confirmed boolean not null default false,
  active boolean not null default false,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint instagram_music_license_required check (commercial_use_confirmed = false or (length(trim(license_name)) > 0 and length(trim(license_url)) > 0))
);
create index if not exists instagram_music_library_active_mood_idx
  on public.instagram_music_library (mood, sort_order) where active = true;
alter table public.instagram_music_library enable row level security;
revoke all on public.instagram_music_library from anon, authenticated;
grant select, insert, update, delete on public.instagram_music_library to service_role;

-- Add the creative fee to the existing 1/3/7-day packages.
create or replace function public.admin_update_instagram_promotion_pricing(
  p_daily_budget_usd numeric,
  p_fx_rate_uzs numeric,
  p_markup_multiplier numeric,
  p_rounding_step_uzs integer,
  p_sales_enabled boolean,
  p_admin_user_id uuid
) returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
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
  update public.instagram_promotion_pricing
    set daily_budget_usd=p_daily_budget_usd,fx_rate_uzs=p_fx_rate_uzs,
        markup_multiplier=p_markup_multiplier,rounding_step_uzs=p_rounding_step_uzs,
        sales_enabled=p_sales_enabled,updated_by=p_admin_user_id,updated_at=now()
    where id=true;
  if not found then raise exception 'PRICING_CONFIG_NOT_FOUND'; end if;
  foreach v_days in array array[1,3,7] loop
    v_code := 'instagram_listing_' || v_days || 'd';
    v_price := 99000 + ceil((p_daily_budget_usd*v_days*p_fx_rate_uzs*p_markup_multiplier)/p_rounding_step_uzs)*p_rounding_step_uzs;
    select * into v_old_product from public.monetization_products where code=v_code for update;
    if not found then raise exception 'INSTAGRAM_PRODUCT_MISSING: %',v_code; end if;
    update public.monetization_products set price_uzs=v_price,duration_days=v_days,active=p_sales_enabled,
      metadata=coalesce(metadata,'{}'::jsonb)||jsonb_build_object('channel','instagram','duration_days',v_days,
      'reels_creation_fee_uzs',99000,'daily_budget_usd',p_daily_budget_usd,'fx_rate_uzs',p_fx_rate_uzs,
      'markup_multiplier',p_markup_multiplier,'rounding_step_uzs',p_rounding_step_uzs,
      'availability',case when p_sales_enabled then 'enabled' else 'planned' end),updated_at=now()
      where code=v_code;
    insert into public.monetization_price_audit(product_code,admin_user_id,old_price_uzs,new_price_uzs,
      old_duration_days,new_duration_days,old_active,new_active)
      values(v_code,p_admin_user_id,v_old_product.price_uzs,v_price,v_days,v_days,v_old_product.active,p_sales_enabled);
    v_updated:=v_updated+1;
  end loop;
  return jsonb_build_object('daily_budget_usd',p_daily_budget_usd,'fx_rate_uzs',p_fx_rate_uzs,
    'markup_multiplier',p_markup_multiplier,'rounding_step_uzs',p_rounding_step_uzs,
    'sales_enabled',p_sales_enabled,'reels_creation_fee_uzs',99000,'updated_packages',v_updated);
end;
$$;
revoke all on function public.admin_update_instagram_promotion_pricing(numeric,numeric,numeric,integer,boolean,uuid) from public,anon,authenticated;
grant execute on function public.admin_update_instagram_promotion_pricing(numeric,numeric,numeric,integer,boolean,uuid) to service_role;

commit;
