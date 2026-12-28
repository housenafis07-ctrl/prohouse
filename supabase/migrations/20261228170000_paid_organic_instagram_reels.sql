begin;

alter table public.monetization_products
  drop constraint if exists monetization_products_product_type_check,
  drop constraint if exists monetization_products_duration_days_check,
  drop constraint if exists monetization_products_unit_check;

alter table public.monetization_products
  add constraint monetization_products_product_type_check
    check (product_type is null or product_type = any(array['extra_listing','top','up','highlight','premium','subscription','lead_package','advertising','content']::text[])),
  add constraint monetization_products_duration_days_check
    check (duration_days > 0),
  add constraint monetization_products_unit_check
    check (unit = any(array['one','day','listing','credit','month','lead','reel']::text[]));

insert into public.monetization_products
  (code,name,name_ru,description,description_ru,price_uzs,duration_days,boost_rank,badge,product_type,audience,unit,quantity,active,metadata)
values
  ('instagram_reels_single','Organik Instagram Reels joylashtirish','Органическая публикация Instagram Reels',
   'Bitta e’lon uchun Reels tayyorlash, moderatsiya va RoyalHouse Instagram sahifasida organik nashr.',
   'Подготовка одного Reels, модерация и органическая публикация в Instagram RoyalHouse.',
   1000,1,0,'Organic Reels','content','all','reel',1,true,
   jsonb_build_object('channel','instagram','publication_type','organic','paid_ads',false,'moderation_required',true))
on conflict (code) do update
set name=excluded.name,name_ru=excluded.name_ru,description=excluded.description,
    description_ru=excluded.description_ru,price_uzs=1000,duration_days=1,
    product_type='content',audience='all',unit='reel',quantity=1,active=true,
    metadata=coalesce(public.monetization_products.metadata,'{}'::jsonb) ||
      jsonb_build_object('channel','instagram','publication_type','organic','paid_ads',false,'moderation_required',true),
    updated_at=now();

alter table public.instagram_content_drafts
  add column if not exists payment_order_id uuid references public.monetization_orders(id) on delete restrict;

create unique index if not exists instagram_content_drafts_payment_order_uidx
  on public.instagram_content_drafts(payment_order_id) where payment_order_id is not null;

do $$
declare v_def text;
begin
  select pg_get_functiondef('public.pay_monetization_order_from_wallet(uuid,uuid)'::regprocedure) into v_def;
  if position('instagram_reels_single' in v_def) = 0 then
    v_def := replace(v_def,
      'and product_code !~ ''^instagram_listing_(1|3|7)d$''',
      'and product_code !~ ''^instagram_listing_(1|3|7)d$''' || E'\n      and product_code <> ''instagram_reels_single'''
    );
    v_def := replace(v_def,
      'then ''Monetizatsiya: Instagram reklama''',
      'then case when exists (select 1 from public.monetization_order_items where order_id = v_order.id and product_code = ''instagram_reels_single'') then ''Organik Instagram Reels'' else ''Monetizatsiya: Instagram reklama'' end'
    );
    execute v_def;
  end if;
end $$;


-- Organic Reels requires an active owned listing at the database RPC boundary too.
do $
declare v_def text;
begin
  select pg_get_functiondef('public.create_monetization_order_for_account(uuid,text,uuid,integer,text)'::regprocedure) into v_def;
  if position("p.product_type = 'content'" in v_def) = 0 then
    v_def := replace(v_def,
      $old$p.product_type in ('top','up','bump','highlight','premium','advertising') and p_listing_id is null$old$,
      $new$p.product_type in ('top','up','bump','highlight','premium','advertising','content') and p_listing_id is null$new$);
    v_def := replace(v_def,
      $old$if p.product_type = 'advertising' then
      if v_listing_status <> 'active' then raise exception 'LISTING_NOT_PURCHASABLE'; end if;$old$,
      $new$if p.product_type in ('advertising','content') then
      if v_listing_status <> 'active' then raise exception 'LISTING_NOT_PURCHASABLE'; end if;$new$);
    execute v_def;
  end if;
end $;

-- Content entitlements are permanent service receipts, not one-day promotions.
do $
declare v_def text;
begin
  select pg_get_functiondef('public.activate_monetization_order(uuid)'::regprocedure) into v_def;
  if position("p.product_type in ('extra_listing','content')" in v_def) = 0 then
    v_def := replace(v_def,
      $old$when p.product_type = 'extra_listing' then null$old$,
      $new$when p.product_type in ('extra_listing','content') then null$new$);
    execute v_def;
  end if;
end $;

commit;