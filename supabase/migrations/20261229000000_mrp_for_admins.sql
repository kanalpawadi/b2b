-- =====================================================================
-- MRP is for admins only, part 1 of 2: a way for admins to read it.
--
--   * product_mrp(id): the MRP of one product, for the admin product form.
--
-- Column privileges can't tell an admin from a retailer (both sign in as
-- "authenticated"), so the check has to live in a function.
--
-- Run this BEFORE the new website goes live. Part 2
-- (20261229000100_mrp_private.sql) goes AFTER it.
-- Safe to run more than once. Needs 20261113000000_scheduled_updates.sql first.
-- =====================================================================

create or replace function public.product_mrp(p_id uuid)
returns numeric language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then
    raise exception 'Only admins can see the MRP' using errcode = '42501';
  end if;
  return (select mrp from public.products where id = p_id);
end $$;

revoke execute on function public.product_mrp(uuid) from public, anon;
grant execute on function public.product_mrp(uuid) to authenticated;
