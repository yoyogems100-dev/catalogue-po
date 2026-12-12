-- Crushed Ice Cut (category 1) G-Series: two price lists, as the owner asked
-- on 2026-12-12.
--   * Selected Customers: today's prices, kept unchanged as a saved customer
--     list (customer_price_lists), for the buyers who keep the current rates.
--   * All customers: the default prices (shape_size_prices), with columns
--     A (White D), B and C raised by 25%, rounded to paise. D and E stay.
-- Runs once: if a "Selected Customers" list already exists for the category,
-- nothing changes, so a second run can never raise the prices twice.
begin;

do $$
declare
  cat constant integer := 1;
  abc integer[];
  snapshot jsonb;
begin
  if exists (select 1 from customer_price_lists
             where category_id = cat and lower(btrim(customer_name)) = 'selected customers') then
    raise notice 'Selected Customers list already exists; nothing changed.';
    return;
  end if;

  select array_agg(id order by sort_order) into abc
  from color_price_groups
  where category_id = cat and name ~ '^G-Series [ABC]( |$)';
  if coalesce(array_length(abc, 1), 0) <> 3 then
    raise exception 'Expected G-Series A, B and C columns, found %', abc;
  end if;

  -- Every G-Series price as it is today (A to E), the same shape a saved
  -- customer list has: [{s, g, p}].
  select coalesce(jsonb_agg(jsonb_build_object('s', shape_size_id, 'g', price_group_id, 'p', price_inr)
                            order by price_group_id, shape_size_id), '[]'::jsonb)
  into snapshot
  from (
    select distinct on (p.shape_size_id, p.price_group_id) p.shape_size_id, p.price_group_id, p.price_inr
    from shape_size_prices p
    join color_price_groups g on g.id = p.price_group_id
    where p.category_id = cat and g.category_id = cat and g.name like 'G-Series %' and p.price_inr is not null
    order by p.shape_size_id, p.price_group_id
  ) cur;

  insert into customer_price_lists (category_id, customer_name, price_date, prices)
  values (cat, 'Selected Customers', current_date, snapshot);

  update shape_size_prices
  set price_inr = round(price_inr * 1.25, 2)
  where category_id = cat and price_group_id = any (abc) and price_inr is not null;
end $$;

commit;
