-- =====================================================================
-- Deleting data.
--
--   * admin_delete_order(id): any admin removes an order for good, with
--     its lines and the alerts about it.
--   * admin_delete_company(id): any admin removes a company together with
--     all its products. Past orders keep their own copy of every line.
--     Returns the storage paths (logo, product photos) so the app can
--     clear them from storage too.
--   * admin_clear_catalogue_and_orders(): super admin only. Wipes every
--     order, product, company, category and update so the app can start
--     clean after testing. Accounts (admins and retailers) are kept.
--     Returns the storage paths to clear.
-- Pausing and deleting accounts is unchanged: admins manage retailers,
-- the super admin manages everyone.
-- Safe to run more than once. Needs 20261111000000_categories.sql first.
-- =====================================================================

create or replace function public.admin_delete_order(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then
    raise exception 'Only admins can delete orders' using errcode = '42501';
  end if;
  delete from public.orders where id = p_id;
  if not found then
    raise exception 'Order not found' using errcode = 'P0002';
  end if;
end $$;

create or replace function public.admin_delete_company(p_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_logo   text;
  v_images text[];
begin
  if not public.is_admin() then
    raise exception 'Only admins can delete companies' using errcode = '42501';
  end if;
  select logo_path into v_logo from public.companies where id = p_id for update;
  if not found then
    raise exception 'Company not found' using errcode = 'P0002';
  end if;

  select coalesce(array_agg(i), '{}') into v_images
  from public.products p, unnest(p.image_paths) i
  where p.company_id = p_id;

  delete from public.products where company_id = p_id;
  delete from public.companies where id = p_id;

  return jsonb_build_object('logo', v_logo, 'images', to_jsonb(v_images));
end $$;

create or replace function public.admin_clear_catalogue_and_orders()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_logos  text[];
  v_images text[];
begin
  if not public.is_owner() then
    raise exception 'Only the super admin can clear all data' using errcode = '42501';
  end if;

  select coalesce(array_agg(logo_path) filter (where logo_path is not null), '{}') into v_logos from public.companies;
  select coalesce(array_agg(i), '{}') into v_images from public.products p, unnest(p.image_paths) i;

  delete from public.notifications where true;
  delete from public.order_items where true;
  delete from public.orders where true;
  delete from public.announcements where true;
  delete from public.products where true;
  delete from public.companies where true;
  delete from public.trades where true;

  return jsonb_build_object('logos', to_jsonb(v_logos), 'images', to_jsonb(v_images));
end $$;

revoke execute on function public.admin_delete_order(uuid), public.admin_delete_company(uuid),
  public.admin_clear_catalogue_and_orders() from public, anon;
grant execute on function public.admin_delete_order(uuid), public.admin_delete_company(uuid),
  public.admin_clear_catalogue_and_orders() to authenticated;
