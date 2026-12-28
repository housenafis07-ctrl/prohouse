begin;

-- Paid organic Reels is a separate service. Do not reuse the paid-target
-- advertising products (instagram_listing_*d).
insert into public.monetization_products
  (code,name,name_ru,description,description_ru,price_uzs,duration_days,boost_rank,badge,product_type,audience,unit,quantity,active,metadata)
values
  ('instagram_reels_single','Organik Instagram Reels joylashtirish','Органическая публикация Instagram Reels',
   'Bitta e’lon uchun Reels tayyorlash, moderatsiya va RoyalHouse Instagram sahifasida organik nashr.',
   'Подготовка одного Reels, модерация и органическая публикация в Instagram RoyalHouse.',
   1000,null,0,'Organic Reels','content','all','reel',1,true,
   jsonb_build_object('channel','instagram','publication_type','organic','paid_ads',false,'moderation_required',true))
on conflict (code) do update
set name=excluded.name,name_ru=excluded.name_ru,description=excluded.description,
    description_ru=excluded.description_ru,price_uzs=1000,duration_days=null,
    product_type='content',audience='all',unit='reel',quantity=1,active=true,
    metadata=coalesce(public.monetization_products.metadata,'{}'::jsonb) ||
      jsonb_build_object('channel','instagram','publication_type','organic','paid_ads',false,'moderation_required',true),
    updated_at=now();

alter table public.instagram_content_drafts
  add column if not exists payment_order_id uuid references public.monetization_orders(id) on delete restrict;

create unique index if not exists instagram_content_drafts_payment_order_uidx
  on public.instagram_content_drafts(payment_order_id)
  where payment_order_id is not null;

-- Extend the existing wallet checkout allow-list for the new organic service.
do $$
declare
  v_def text;
begin
  select pg_get_functiondef('public.pay_monetization_order_from_wallet(uuid,uuid)'::regprocedure) into v_def;
  if position('instagram_reels_single' in v_def) = 0 then
    v_def := replace(
      v_def,
      $old$and product_code !~ '^instagram_listing_(1|3|7)d
    );
    v_def := replace(
      v_def,
      $old$then 'Monetizatsiya: Instagram reklama'$old$,
      $new$then case when exists (select 1 from public.monetization_order_items where order_id = v_order.id and product_code = 'instagram_reels_single') then 'Organik Instagram Reels' else 'Monetizatsiya: Instagram reklama' end$new$
    );
    execute v_def;
  end if;
end $$;

commit;
$old$,
      $new$and product_code !~ '^instagram_listing_(1|3|7)d
    );
    v_def := replace(
      v_def,
      "then 'Monetizatsiya: Instagram reklama'",
      "then case when exists (select 1 from public.monetization_order_items where order_id = v_order.id and product_code = 'instagram_reels_single') then 'Organik Instagram Reels' else 'Monetizatsiya: Instagram reklama' end"
    );
    execute v_def;
  end if;
end $$;

commit;

      and product_code <> 'instagram_reels_single'$new$
    );
    v_def := replace(
      v_def,
      "then 'Monetizatsiya: Instagram reklama'",
      "then case when exists (select 1 from public.monetization_order_items where order_id = v_order.id and product_code = 'instagram_reels_single') then 'Organik Instagram Reels' else 'Monetizatsiya: Instagram reklama' end"
    );
    execute v_def;
  end if;
end $$;

commit;
