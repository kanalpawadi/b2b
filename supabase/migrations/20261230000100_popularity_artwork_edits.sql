-- =====================================================================
-- Popularity, category artwork, and the last steps admins couldn't edit.
--
--   * catalogue_page(): one page of the catalogue, by brand, category and
--     search, sorted by most popular, newest or A–Z. Shops get the order
--     of the products, never the scores behind it.
--   * Popularity over the last 90 days: 3 points per pack sent, 1 point
--     per cart add. A shop's cart adds count once per product per day.
--   * trades.artwork: which garment drawing a category shows. Empty means
--     the app picks one from the category's name.
--   * Admins can edit an update after posting it, and correct a shop's
--     details.
-- Safe to run more than once. Needs 20261230000000_stock_and_pending.sql.
-- =====================================================================

-- ---------- cart adds ----------

create table if not exists public.cart_adds (
  product_id  uuid not null references public.products(id) on delete cascade,
  retailer_id uuid not null references public.profiles(id) on delete cascade,
  day         date not null,
  primary key (product_id, retailer_id, day)
);
create index if not exists cart_adds_day on public.cart_adds (day);
alter table public.cart_adds enable row level security;
revoke all on public.cart_adds from public, anon, authenticated;  -- nobody reads it; it only feeds the ranking

create or replace function public.note_cart_add(p_product_id uuid)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  if not exists (select 1 from public.profiles where id = auth.uid() and role = 'retailer' and status = 'active' and verified_at is not null) then
    return;
  end if;
  insert into public.cart_adds (product_id, retailer_id, day)
  select p.id, auth.uid(), today from public.products p join public.companies c on c.id = p.company_id
  where p.id = p_product_id and p.is_active and c.is_active
  on conflict do nothing;
  delete from public.cart_adds where retailer_id = auth.uid() and day < today - 90;
end $$;

-- ---------- the catalogue ----------

create or replace function public.catalogue_page(
  p_company_id uuid default null, p_trade_id uuid default null, p_search text default null,
  p_sort text default 'popular', p_offset int default 0, p_limit int default 24)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_term  text := lower(regexp_replace(btrim(left(coalesce(p_search, ''), 80)), '\s+', ' ', 'g'));
  v_limit int := least(greatest(coalesce(p_limit, 24), 1), 60);
begin
  if not public.is_active_user() then
    raise exception 'Your account is not active' using errcode = '42501';
  end if;
  if p_sort is null or p_sort not in ('popular', 'newest', 'az') then
    raise exception 'Unknown sort' using errcode = '22023';
  end if;

  return (
    with live as (
      select p.id, p.name, p.created_at
      from public.products p
      join public.companies c on c.id = p.company_id
      join public.trades t on t.id = p.trade_id
      where p.is_active and c.is_active
        and (p_company_id is null or p.company_id = p_company_id)
        and (p_trade_id is null or p.trade_id = p_trade_id)
        and (v_term = '' or strpos(lower(p.name || ' ' || coalesce(p.sku, '') || ' ' || t.name || ' ' || c.name), v_term) > 0)
    ),
    score as (
      select q.product_id, sum(q.points) as points
      from (
        select i.product_id, 3 * l.packs as points
        from public.dispatches d
        join public.dispatch_lines l on l.dispatch_id = d.id
        join public.order_items i on i.id = l.order_item_id
        where p_sort = 'popular' and d.sent_at >= now() - interval '90 days' and i.product_id is not null
        union all
        select a.product_id, 1 from public.cart_adds a
        where p_sort = 'popular' and a.day >= (now() at time zone 'Asia/Kolkata')::date - 90
      ) q group by 1
    ),
    ranked as (
      select l.id, row_number() over (order by
        case when p_sort = 'popular' then coalesce(s.points, 0) end desc,
        case when p_sort = 'az' then lower(l.name) end,
        l.created_at desc, l.id) as place
      from live l left join score s on s.product_id = l.id
    ),
    page as (select * from ranked where place > greatest(coalesce(p_offset, 0), 0) order by place limit v_limit)
    select jsonb_build_object(
      'total', (select count(*) from live),
      'items', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', p.id, 'company_id', p.company_id, 'trade_id', p.trade_id, 'name', p.name, 'sku', p.sku,
          'description', p.description, 'image_paths', p.image_paths, 'sizes', p.sizes, 'colours', p.colours,
          'pack_of', p.pack_of, 'is_active', p.is_active, 'created_at', p.created_at, 'updated_at', p.updated_at,
          'company', jsonb_build_object('id', c.id, 'name', c.name, 'logo_path', c.logo_path),
          'trade', jsonb_build_object('id', t.id, 'name', t.name),
          'packs', coalesce((
            select jsonb_agg(jsonb_build_object('id', k.id, 'product_id', k.product_id, 'label', k.label, 'composition', k.composition,
                                                'pieces', k.pieces, 'is_active', k.is_active, 'sort_order', k.sort_order) order by k.sort_order, k.id)
            from public.product_packs k where k.product_id = p.id and k.is_active), '[]')
        ) order by g.place)
        from page g
        join public.products p on p.id = g.id
        join public.companies c on c.id = p.company_id
        join public.trades t on t.id = p.trade_id
      ), '[]'))
  );
end $$;

-- ---------- category artwork ----------

alter table public.trades add column if not exists artwork text;
alter table public.trades drop constraint if exists trades_artwork_known;
alter table public.trades add constraint trades_artwork_known check (artwork is null or artwork in
  ('vest', 'brief', 'trunk', 'bra', 'panty', 'slip', 'nighty', 'night_suit', 'thermal', 'cloth'));

-- ---------- editing an update ----------

drop policy if exists "admins edit announcements" on public.announcements;
create policy "admins edit announcements" on public.announcements
  for update to authenticated using (public.is_admin()) with check (public.is_admin());
revoke update on public.announcements from public, anon, authenticated;
grant update (title, body, publish_at) on public.announcements to authenticated;

create or replace function public.announcements_publish_at()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and new.publish_at is not distinct from old.publish_at then
    return new;
  end if;
  if new.kind <> 'announcement' or new.publish_at is null or new.publish_at < now() then
    new.publish_at := now();
  elsif new.publish_at > now() + interval '366 days' then
    raise exception 'Updates can be scheduled up to a year ahead' using errcode = '22023';
  end if;
  return new;
end $$;
drop trigger if exists announcements_publish_at on public.announcements;
create trigger announcements_publish_at before insert or update on public.announcements
  for each row execute function public.announcements_publish_at();
drop trigger if exists audit_announcements on public.announcements;
create trigger audit_announcements after insert or update or delete on public.announcements
  for each row execute function public.audit_row();

-- ---------- correcting a shop's details ----------

create or replace function public.admin_edit_shop(p_id uuid, p_full_name text, p_shop_name text, p_phone text, p_gst_number text, p_area text, p_city text, p_state text)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare v_phone text := regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g');
begin
  if not public.is_admin() then
    raise exception 'Only admins can do this' using errcode = '42501';
  end if;
  if not exists (select 1 from public.profiles where id = p_id and role = 'retailer' and shop_name is not null) then
    raise exception 'Shop not found' using errcode = 'P0002';
  end if;
  if char_length(v_phone) = 10 then
    v_phone := '91' || v_phone;
  end if;
  if v_phone !~ '^91[6-9][0-9]{9}$' then
    raise exception 'Enter a 10-digit Indian mobile number' using errcode = '22023';
  elsif char_length(btrim(coalesce(p_full_name, ''))) < 2 then
    raise exception 'Enter the owner’s name' using errcode = '22023';
  elsif char_length(btrim(coalesce(p_shop_name, ''))) < 2 then
    raise exception 'Enter the shop name' using errcode = '22023';
  elsif char_length(btrim(coalesce(p_city, ''))) < 2 or char_length(btrim(coalesce(p_state, ''))) < 2 then
    raise exception 'Enter the city and state' using errcode = '22023';
  elsif nullif(btrim(p_gst_number), '') is not null and upper(btrim(p_gst_number)) !~ '^[0-9]{2}[A-Z0-9]{13}$' then
    raise exception 'A GSTIN has 15 characters and starts with 2 digits' using errcode = '22023';
  end if;
  update public.profiles set
    full_name = left(btrim(p_full_name), 80), shop_name = left(btrim(p_shop_name), 120), phone = v_phone,
    gst_number = upper(nullif(btrim(p_gst_number), '')), area = nullif(left(btrim(p_area), 120), ''),
    city = left(btrim(p_city), 80), state = left(btrim(p_state), 80)
  where id = p_id;
end $$;

revoke execute on function public.note_cart_add(uuid), public.catalogue_page(uuid, uuid, text, text, int, int),
  public.admin_edit_shop(uuid, text, text, text, text, text, text, text) from public, anon;
grant execute on function public.note_cart_add(uuid), public.catalogue_page(uuid, uuid, text, text, int, int),
  public.admin_edit_shop(uuid, text, text, text, text, text, text, text) to authenticated;
