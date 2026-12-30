begin;

-- Backfill media IDs for Target orders that were paid before the existing-Reel
-- campaign source column and trigger were deployed. This does not alter prices.
update public.instagram_ad_campaigns c
set instagram_media_id = nullif(i.metadata->>'instagram_media_id', ''),
    updated_at = now()
from public.monetization_order_items i
where i.id = c.order_item_id
  and i.product_code in ('instagram_listing_1d','instagram_listing_3d','instagram_listing_7d')
  and c.instagram_media_id is null
  and nullif(i.metadata->>'instagram_media_id', '') is not null;

commit;
