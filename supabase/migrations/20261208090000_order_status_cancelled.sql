-- Allow "cancelled" as an order status.
--
-- Admin has offered "Cancelled" in every status dropdown since the stage
-- editor landed, but the database check only knew the seven milestones, so
-- saving it always failed. Narrow and repeat-safe: only the check constraint
-- changes; no order rows are touched.
BEGIN;

ALTER TABLE public.orders DROP CONSTRAINT IF EXISTS orders_status_check;
ALTER TABLE public.orders
  ADD CONSTRAINT orders_status_check
  CHECK (status = ANY (ARRAY['placed'::text, 'confirmed'::text, 'sourcing'::text, 'quality_check'::text, 'packed'::text, 'shipped'::text, 'delivered'::text, 'cancelled'::text]));

COMMIT;
