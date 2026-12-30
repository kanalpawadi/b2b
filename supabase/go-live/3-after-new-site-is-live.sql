-- QUERY 3 of 3: hides MRP from shops. ONLY after the new website is live.
do $$
begin
  if to_regclass('public.cart_adds') is null then
    raise exception 'STOPPED, nothing was changed. Run query 2 first.';
  end if;
end $$;

-- =====================================================================
-- MRP is for admins only, part 2 of 2: no browser can read the column.
--
-- Run this only AFTER the new website is live. The old website asks for
-- products.mrp by name, so its catalogue stops loading once this has run
-- (a tab left open on the old version needs a refresh).
-- Safe to run more than once. Needs 20261229000000_mrp_for_admins.sql first.
-- =====================================================================

do $$
begin
  if to_regprocedure('public.product_mrp(uuid)') is null then
    raise exception 'Run 20261229000000_mrp_for_admins.sql first, then run this file again.';
  end if;
end $$;

revoke select on public.products from authenticated;
grant select (id, company_id, trade_id, name, sku, description, image_paths, sizes, colours, pack_of,
              is_active, created_at, updated_at)
  on public.products to authenticated;

select 'MRP is now hidden from shops' as result;
