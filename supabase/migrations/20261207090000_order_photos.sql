-- Photos attached to an order: a sample, a design, a reference picture. The
-- buyer can attach them in the cart before sending; the team can attach them
-- in Admin > New order and add or remove them later on the order page.
--
-- photos is a list of storage paths in the public `photos` bucket:
--   order-photos/c<customer id>/<uuid>.webp   (uploaded by the buyer)
--   order-photos/admin/<uuid>.webp            (uploaded by the team)
-- Additive and repeat-safe; existing orders get an empty list.

BEGIN;

ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS photos jsonb NOT NULL DEFAULT '[]'::jsonb;

COMMIT;
