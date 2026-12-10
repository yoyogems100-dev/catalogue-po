-- Security fix (2026-12-10 audit). The public (anon) key ships in every
-- browser, so anything it can read is readable by anyone on the internet.
--
-- 1. shape_size_prices holds the supplier RMB cost next to the INR price.
--    The app now reads it only with the service-role key (lib/pricing.ts),
--    so the public read policy goes: with RLS on and no policy, anon reads
--    return nothing.
-- 2. settings stays publicly readable for the catalogue's own settings, but
--    not the private ones: the RMB->INR multiplier, the website-customer ->
--    Tally party links, the admin's login-message template and the
--    discussion places. Every reader of those uses the service-role key.
-- 3. The public `photos` bucket had a SELECT policy on storage.objects, which
--    let anyone LIST every file in it (order PDFs, buyers' order photos).
--    Public file URLs do not need that policy; only listing does, and the app
--    never lists with the public key. (Order PDFs themselves now live in the
--    private `order-docs` bucket: lib/order-docs-server.ts.)
--
-- Repeat-safe.

begin;

drop policy if exists "public read shape_size_prices" on public.shape_size_prices;

drop policy if exists "public read settings" on public.settings;
create policy "public read settings" on public.settings
  for select
  using (key not in ('rmb_inr_multiplier', 'tally_party_links', 'login_message_template', 'discussion_places'));

drop policy if exists "public read photos bucket" on storage.objects;

commit;
