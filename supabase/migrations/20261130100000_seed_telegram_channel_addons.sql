begin;

-- Catalog-only launch preparation for additional Telegram monetization offers.
-- All add-ons remain disabled until their fulfillment handlers are deployed and tested.
insert into public.monetization_products
  (code, name, name_ru, description, description_ru,
   price_uzs, duration_days, boost_rank, badge, badge_ru,
   product_type, audience, unit, quantity, active, metadata)
values
  ('telegram_channel_pin_24h','Telegram kanalida 24 soat mahkamlash','Закрепление в Telegram-канале на 24 часа',
   'Pullik e’lonni RoyalHouse Telegram kanalining yuqori qismida 24 soat mahkamlash.',
   'Закрепление оплаченного объявления в верхней части Telegram-канала RoyalHouse на 24 часа.',
   30000,1,0,'Telegram qo‘shimcha','Дополнение Telegram','advertising','all','one',1,false,
   '{"destination":"channel","fulfillment":"pin_for_24h","requires_product":"telegram_channel_post","launch_price_proposal":true}'::jsonb),
  ('telegram_channel_repost_7d','7 kundan keyin takroriy joylashtirish','Повторная публикация через 7 дней',
   'Asosiy Telegram kanal e’lonini 7 kundan keyin yana bir marta avtomatik joylashtirish.',
   'Автоматическая повторная публикация объявления в основном Telegram-канале через 7 дней.',
   39000,7,0,'Telegram qo‘shimcha','Дополнение Telegram','advertising','all','one',1,false,
   '{"destination":"channel","fulfillment":"repost_after_7d","requires_product":"telegram_channel_post","launch_price_proposal":true}'::jsonb),
  ('telegram_channel_3pack','Telegram kanalga 3 marta joylashtirish paketi','Пакет из 3 публикаций в Telegram-канале',
   'Bitta e’lon uchun Telegram kanalida uch marta joylashtirish paketi.',
   'Пакет из трёх публикаций одного объявления в Telegram-канале.',
   149000,30,0,'Telegram paket','Пакет Telegram','advertising','all','credit',3,false,
   '{"destination":"channel","fulfillment":"three_publications","publication_count":3,"launch_price_proposal":true}'::jsonb),
  ('telegram_top_bundle','Telegram + sayt TOP paketi','Пакет Telegram + TOP на сайте',
   'Telegram kanaliga joylashtirish va RoyalHouse.uz saytida TOP ilgari surish paketi.',
   'Публикация в Telegram-канале и продвижение объявления в TOP на сайте RoyalHouse.uz.',
   99000,7,30,'Telegram + TOP','Telegram + TOP','advertising','all','one',1,false,
   '{"destination":"channel","fulfillment":"telegram_and_site_top","includes":["telegram_channel_post","top_1"],"launch_price_proposal":true}'::jsonb)
on conflict (code) do nothing;

commit;
