-- QUERY 2 of 3: the update (files 13, 14 and 15 together).
-- First it looks at what is already in this database. If the backup or an
-- earlier file is missing, it stops with a message and changes nothing.
do $guard$
declare missing text;
begin
  if to_regclass('backup_before_stock.orders') is null then
    raise exception 'STOPPED, nothing was changed. Run query 1 (the backup) first.';
  end if;
  with col as (
  select c.relname::text as t, a.attname::text as c, a.attnotnull as required,
         has_column_privilege('authenticated', c.oid, a.attnum, 'select') as readable
  from pg_attribute a join pg_class c on c.oid = a.attrelid
  where c.relnamespace = 'public'::regnamespace and a.attnum > 0 and not a.attisdropped
), fn as (
  select proname::text as f, prosrc from pg_proc where pronamespace = 'public'::regnamespace
)
  select string_agg(file, ', ' order by file) into missing
  from (values
  ('01  20261102000000_init', exists (select 1 from col where t = 'profiles')),
  ('02  20261103000000_google_sign_in', exists (select 1 from col where t = 'profiles' and c = 'email')),
  ('03  20261104000000_company_navigation', exists (select 1 from col where t = 'companies' and c = 'logo_path')),
  ('04  20261105000000_admin_delete_account', exists (select 1 from fn where f = 'admin_delete_account')),
  ('05  20261106000000_orders_without_prices', exists (select 1 from col where t = 'products' and c = 'price_per_piece' and not required)),
  ('06  20261107000000_no_mrp', exists (select 1 from col where t = 'products' and c = 'mrp' and not readable)
      or exists (select 1 from col where t = 'trades' and c = 'sizes')),
  ('07  20261108000000_super_admin', exists (select 1 from col where t = 'admin_invites')),
  ('08  20261109000000_category_sizes', exists (select 1 from col where t = 'trades' and c = 'sizes')),
  ('09  20261110000000_admins_add_admins', exists (select 1 from fn where f = 'invite_admin' and prosrc like '%Only admins can add admins%')),
  ('10  20261111000000_categories', exists (select 1 from fn where f = 'sort_sizes')),
  ('11  20261112000000_delete_data', exists (select 1 from fn where f = 'admin_clear_catalogue_and_orders')),
  ('12  20261113000000_scheduled_updates', exists (select 1 from col where t = 'announcements' and c = 'publish_at'))
  ) v(file, ok) where not ok;
  if missing is not null then
    raise exception 'STOPPED, nothing was changed. Not run yet: %', missing;
  end if;
end $guard$;

-- ######## 20261229000000_mrp_for_admins.sql ########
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

-- ######## 20261230000000_stock_and_pending.sql ########
-- =====================================================================
-- Stock, allocation, deliveries and the pending list.
--
-- Words used here, always in packs of one size:
--   on_shelf   packs physically in the godown
--   set_aside  packs on the shelf already promised to an order
--   free       on_shelf - set_aside
--   sent       packs that have left for the shop
--   pending    ordered, but not yet set aside or sent
--   closed     pending packs the office decided not to supply
-- For every order line: ordered = sent + set_aside + pending + closed.
--
--   * An order is never refused for lack of stock. Free packs are set
--     aside, the rest is pending, and new stock goes to the oldest
--     pending order first.
--   * A size is "not counted" until its opening stock is entered. Orders
--     for sizes that aren't counted work as they always did.
--   * Everything here is readable by admins only. It lives in its own
--     tables because a shop's browser can read every column of its own
--     orders and order lines.
--   * Only the functions below can change stock, and each change leaves a
--     line in stock_moves that nobody can edit.
--
-- Safe to run more than once. Needs 20261113000000_scheduled_updates.sql.
-- =====================================================================

-- ---------- tables ----------

create table if not exists public.stock_levels (
  pack_id    uuid primary key references public.product_packs(id) on delete cascade,
  on_shelf   int not null default 0 check (on_shelf >= 0),
  set_aside  int not null default 0 check (set_aside >= 0),
  low_at     int check (low_at between 0 and 99999),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint stock_levels_aside_is_on_shelf check (set_aside <= on_shelf)
);

-- Names are copied and there are no foreign keys, so the history outlives a deleted product or order.
create table if not exists public.stock_moves (
  id           bigint generated always as identity primary key,
  pack_id      uuid not null,
  product_id   uuid not null,
  product_name text not null,
  company_name text not null,
  size         text not null,
  kind         text not null check (kind in ('opening','received','removed','corrected','set_aside','released','sent','returned')),
  shelf_change int not null default 0,
  aside_change int not null default 0,
  on_shelf     int not null,
  set_aside    int not null,
  reason       text,
  order_id     uuid,
  order_number bigint,
  actor_id     uuid,
  actor_name   text,
  created_at   timestamptz not null default now()
);
create index if not exists stock_moves_product on public.stock_moves (product_id, id desc);
create index if not exists stock_moves_order on public.stock_moves (order_id, id desc) where order_id is not null;
create index if not exists stock_moves_recent on public.stock_moves (created_at desc);

-- One row per order line, with the same id as the line.
create table if not exists public.supply_lines (
  id        uuid primary key references public.order_items(id) on delete cascade,
  order_id  uuid not null references public.orders(id) on delete cascade,
  pack_id   uuid references public.product_packs(id) on delete set null,
  tracked   boolean not null,  -- false: the size wasn't counted when it was ordered, so stock isn't touched
  ordered   int not null check (ordered > 0),
  set_aside int not null default 0 check (set_aside >= 0),
  sent      int not null default 0 check (sent >= 0),
  closed    int not null default 0 check (closed >= 0),
  pending   int generated always as (ordered - set_aside - sent - closed) stored,
  hold      boolean not null default false,  -- packs were taken back by hand: don't give it stock automatically
  note      text check (char_length(note) <= 300),
  constraint supply_lines_adds_up check (ordered - set_aside - sent - closed >= 0),
  constraint supply_lines_untracked_never_pending check (tracked or ordered = set_aside + sent + closed)
);
create index if not exists supply_lines_order on public.supply_lines (order_id);
create index if not exists supply_lines_waiting on public.supply_lines (pack_id) where pending > 0;

create table if not exists public.dispatches (
  id       uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  number   int not null,
  sent_at  timestamptz not null default now(),
  sent_by  uuid references public.profiles(id) on delete set null,
  unique (order_id, number)
);
create index if not exists dispatches_recent on public.dispatches (sent_at desc);

create table if not exists public.dispatch_lines (
  dispatch_id   uuid not null references public.dispatches(id) on delete cascade,
  order_item_id uuid not null references public.order_items(id) on delete cascade,
  packs         int not null check (packs > 0),
  primary key (dispatch_id, order_item_id)
);
create index if not exists dispatch_lines_item on public.dispatch_lines (order_item_id);

-- Pending packs typed in by hand: a phone call, or extra packs the office wants to buy.
create table if not exists public.pending_entries (
  id           uuid primary key default gen_random_uuid(),
  source       text not null check (source in ('manual','office')),
  pack_id      uuid references public.product_packs(id) on delete set null,
  product_name text not null,
  size         text not null,
  packs        int not null check (packs between 1 and 99999),
  retailer_id  uuid references public.profiles(id) on delete set null,
  shop_name    text not null check (char_length(shop_name) between 1 and 120),
  note         text check (char_length(note) <= 300),
  status       text not null default 'open' check (status in ('open','closed','ordered')),
  close_reason text,
  order_id     uuid references public.orders(id) on delete set null,
  created_by   uuid references public.profiles(id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index if not exists pending_entries_open on public.pending_entries (pack_id) where status = 'open';

-- What happened to an order, in words, for the office.
create table if not exists public.order_events (
  id         bigint generated always as identity primary key,
  order_id   uuid not null references public.orders(id) on delete cascade,
  summary    text not null,
  actor_id   uuid,
  actor_name text,
  created_at timestamptz not null default now()
);
create index if not exists order_events_order on public.order_events (order_id, id desc);

-- Admins read; nobody writes except through the functions.
do $$
declare t text;
begin
  foreach t in array array['stock_levels','stock_moves','supply_lines','dispatches','dispatch_lines','pending_entries','order_events'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('drop policy if exists "admins read %s" on public.%I', t, t);
    execute format('create policy "admins read %s" on public.%I for select to authenticated using (public.is_admin())', t, t);
  end loop;
end $$;

-- Packs only change through save_product(), or stock could point at a different pack size.
revoke insert, update, delete on public.product_packs from authenticated;

-- ---------- bring existing orders in ----------
-- None of them touch stock. Completed ones count as one delivery on the day they were completed.

insert into public.supply_lines (id, order_id, pack_id, tracked, ordered, set_aside, sent, closed)
select oi.id, oi.order_id, oi.pack_id, false, oi.packs,
       case when o.status = 'placed' then oi.packs else 0 end,
       case when o.status = 'completed' then oi.packs else 0 end,
       case when o.status = 'cancelled' then oi.packs else 0 end
from public.order_items oi join public.orders o on o.id = oi.order_id
where not exists (select 1 from public.supply_lines s where s.id = oi.id);

insert into public.dispatches (order_id, number, sent_at, sent_by)
select o.id, 1, coalesce(o.completed_at, o.updated_at), o.actioned_by
from public.orders o
where o.status = 'completed'
  and not exists (select 1 from public.dispatches d where d.order_id = o.id)
  and exists (select 1 from public.supply_lines s where s.order_id = o.id and s.sent > 0);

insert into public.dispatch_lines (dispatch_id, order_item_id, packs)
select d.id, s.id, s.sent
from public.supply_lines s join public.dispatches d on d.order_id = s.order_id and d.number = 1
where s.sent > 0 and not exists (select 1 from public.dispatch_lines l where l.order_item_id = s.id);

-- ---------- helpers (never callable from a browser) ----------

create or replace function public._admin_only()
returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then
    raise exception 'Only admins can do this' using errcode = '42501';
  end if;
end $$;

-- Stock changes happen one at a time. Two shops ordering the last pack can't both get it.
-- Always taken before anything else is locked, so two changes can't block each other.
create or replace function public._stock_lock()
returns void language sql volatile security definer set search_path = '' as $$
  select pg_advisory_xact_lock(hashtext('msc.stock'));
$$;

create or replace function public._order_event(p_order uuid, p_summary text)
returns void language sql volatile security definer set search_path = '' as $$
  insert into public.order_events (order_id, summary, actor_id, actor_name)
  values (p_order, p_summary, auth.uid(), (select full_name from public.profiles where id = auth.uid()));
$$;

-- "3 packs", "1 pack"
create or replace function public._packs(p_n bigint)
returns text language sql immutable set search_path = '' as $$
  select p_n || case when p_n = 1 then ' pack' else ' packs' end;
$$;

create or replace function public._reason(p_reason text)
returns text language sql immutable set search_path = '' as $$
  select nullif(btrim(left(p_reason, 300)), '');
$$;

-- Reads [{"<id key>": uuid, "<number key>": n}, …] sent by the app, refusing anything odd.
create or replace function public._read_lines(p_lines jsonb, p_id_key text, p_n_key text, p_min int, p_max int)
returns table (id uuid, n int) language plpgsql stable set search_path = '' as $$
begin
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then
    raise exception 'Nothing to save' using errcode = '22023';
  end if;
  if jsonb_array_length(p_lines) > 500 then
    raise exception 'Too many lines at once (max 500)' using errcode = '22023';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_lines) l
    where coalesce(l ->> p_id_key, '') !~ '^[0-9a-fA-F-]{36}$'
       or coalesce(l ->> p_n_key, '') !~ '^-?[0-9]{1,5}$'
  ) then
    raise exception 'Enter whole numbers only' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_array_elements(p_lines) l where (l ->> p_n_key)::int not between p_min and p_max) then
    raise exception 'Numbers must be between % and %', p_min, p_max using errcode = '22023';
  end if;
  if (select count(*) <> count(distinct lower(l ->> p_id_key)) from jsonb_array_elements(p_lines) l) then
    raise exception 'The same line was sent twice' using errcode = '22023';
  end if;
  return query select (l ->> p_id_key)::uuid, (l ->> p_n_key)::int from jsonb_array_elements(p_lines) l;
end $$;

-- "Cotton vest, size M"
create or replace function public._pack_name(p_pack uuid)
returns text language sql stable security definer set search_path = '' as $$
  select p.name || ', size ' || k.label
  from public.product_packs k join public.products p on p.id = k.product_id where k.id = p_pack;
$$;

-- The only place a count changes. Writes the history line and the low-stock alert with it.
create or replace function public._stock_move(p_pack uuid, p_shelf int, p_aside int, p_kind text, p_reason text default null, p_order uuid default null)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare
  s   public.stock_levels;
  was int;
begin
  if p_shelf = 0 and p_aside = 0 and p_kind <> 'opening' then
    return;
  end if;
  select on_shelf - set_aside into was from public.stock_levels where pack_id = p_pack for update;
  update public.stock_levels set on_shelf = on_shelf + p_shelf, set_aside = set_aside + p_aside, updated_at = now()
  where pack_id = p_pack returning * into s;
  if not found then
    raise exception 'Enter the opening stock for this size first' using errcode = 'P0001';
  end if;

  insert into public.stock_moves (pack_id, product_id, product_name, company_name, size, kind, shelf_change, aside_change,
                                  on_shelf, set_aside, reason, order_id, order_number, actor_id, actor_name)
  select k.id, p.id, p.name, c.name, k.label, p_kind, p_shelf, p_aside, s.on_shelf, s.set_aside, p_reason,
         p_order, (select order_number from public.orders where id = p_order),
         auth.uid(), (select full_name from public.profiles where id = auth.uid())
  from public.product_packs k
  join public.products p on p.id = k.product_id
  join public.companies c on c.id = p.company_id
  where k.id = p_pack;

  if s.low_at is not null and was > s.low_at and s.on_shelf - s.set_aside <= s.low_at then
    insert into public.notifications (user_id, kind, title, body, company_id, product_id)
    select a.id, 'low_stock', 'Low stock: ' || p.name,
           'Size ' || k.label || ' is down to ' || public._packs(s.on_shelf - s.set_aside) || ' free.', p.company_id, p.id
    from public.product_packs k join public.products p on p.id = k.product_id, public.profiles a
    where k.id = p_pack and a.role = 'admin' and a.status = 'active' and a.verified_at is not null;
  end if;
end $$;

-- Gives free packs to the orders waiting for them, oldest order first.
create or replace function public._allocate(p_pack uuid)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare
  spare int;
  l     record;
  give  int;
begin
  select on_shelf - set_aside into spare from public.stock_levels where pack_id = p_pack for update;
  if not found then
    return;
  end if;
  for l in
    select s.id, s.pending, s.order_id
    from public.supply_lines s join public.orders o on o.id = s.order_id
    where s.pack_id = p_pack and s.tracked and not s.hold and s.pending > 0 and o.status = 'placed'
    order by o.created_at, o.order_number, s.id
  loop
    exit when spare <= 0;
    give := least(spare, l.pending);
    update public.supply_lines set set_aside = set_aside + give where id = l.id;
    perform public._stock_move(p_pack, 0, give, 'set_aside', null, l.order_id);
    spare := spare - give;
  end loop;
end $$;

-- Takes set-aside packs back, newest order first, when the shelf turns out to hold fewer.
create or replace function public._release_newest(p_pack uuid, p_n int, p_reason text)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare
  left_over int := p_n;
  l         record;
  take      int;
begin
  for l in
    select s.id, s.set_aside, s.order_id
    from public.supply_lines s join public.orders o on o.id = s.order_id
    where s.pack_id = p_pack and s.tracked and s.set_aside > 0 and o.status = 'placed'
    order by o.created_at desc, o.order_number desc, s.id desc
  loop
    exit when left_over <= 0;
    take := least(left_over, l.set_aside);
    update public.supply_lines set set_aside = set_aside - take where id = l.id;
    perform public._stock_move(p_pack, 0, -take, 'released', p_reason, l.order_id);
    perform public._order_event(l.order_id, public._pack_name(p_pack) || ': ' || public._packs(take) || ' moved from ready to pending (' || p_reason || ')');
    left_over := left_over - take;
  end loop;
end $$;

-- Adds product lines to an order, copying the details they had at that moment.
create or replace function public._insert_order_items(p_order uuid, p_items jsonb, p_live_only boolean)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare
  wanted   int;
  inserted int;
begin
  select count(distinct (i ->> 'pack_id')::uuid) into wanted from jsonb_array_elements(p_items) i;

  insert into public.order_items (order_id, product_id, pack_id, product_name, company_name, sku, image_path,
                                  pack_label, composition, pieces_per_pack, price_per_piece, packs, line_pieces, line_total)
  select p_order, p.id, pk.id, p.name, c.name, p.sku, p.image_paths[1],
         pk.label, pk.composition, pk.pieces, null, req.packs, pk.pieces * req.packs, null
  from (
    select (i ->> 'pack_id')::uuid as pack_id, sum((i ->> 'packs')::int)::int as packs
    from jsonb_array_elements(p_items) i group by 1
  ) req
  join public.product_packs pk on pk.id = req.pack_id and (pk.is_active or not p_live_only)
  join public.products p on p.id = pk.product_id and (p.is_active or not p_live_only)
  join public.companies c on c.id = p.company_id and (c.is_active or not p_live_only);
  get diagnostics inserted = row_count;

  if inserted <> wanted then
    raise exception 'Some items in your cart are no longer available. Please review your cart.' using errcode = 'P0001';
  end if;
end $$;

-- Starts tracking an order's new lines and sets aside what is free.
create or replace function public._supply_new_lines(p_order uuid)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare k uuid;
begin
  insert into public.supply_lines (id, order_id, pack_id, tracked, ordered, set_aside)
  select oi.id, oi.order_id, oi.pack_id, sl.pack_id is not null, oi.packs, case when sl.pack_id is null then oi.packs else 0 end
  from public.order_items oi left join public.stock_levels sl on sl.pack_id = oi.pack_id
  where oi.order_id = p_order and not exists (select 1 from public.supply_lines s where s.id = oi.id);

  for k in select distinct pack_id from public.supply_lines where order_id = p_order and tracked and pending > 0 order by 1 loop
    perform public._allocate(k);
  end loop;
end $$;

-- Marks an order completed and tells the shop, in words that give nothing else away.
create or replace function public._complete_order(p_order uuid)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare o public.orders;
begin
  update public.orders set status = 'completed', actioned_by = auth.uid(), completed_at = now(), cancelled_at = null, cancel_reason = null
  where id = p_order returning * into o;
  perform public._order_event(p_order, 'Completed');
  if o.retailer_id is not null then
    insert into public.notifications (user_id, kind, title, body, order_id)
    values (o.retailer_id, 'order_completed', 'Order #' || o.order_number || ' completed', 'Your order has been completed.', o.id);
  end if;
end $$;

-- After pending packs are closed: if something was sent and nothing is left, the order is done.
create or replace function public._complete_if_done(p_order uuid)
returns void language plpgsql volatile security definer set search_path = '' as $$
begin
  if (select status from public.orders where id = p_order) = 'placed'
     and (select sum(sent) > 0 and sum(set_aside + pending) = 0 from public.supply_lines where order_id = p_order) then
    perform public._complete_order(p_order);
  end if;
end $$;

-- Gives back everything an order has set aside. The packs go to the next orders waiting.
create or replace function public._release_order(p_order uuid, p_reason text)
returns uuid[] language plpgsql volatile security definer set search_path = '' as $$
declare
  l     record;
  freed uuid[] := '{}';
begin
  for l in select id, pack_id, set_aside from public.supply_lines where order_id = p_order and tracked and set_aside > 0 order by pack_id loop
    perform public._stock_move(l.pack_id, 0, -l.set_aside, 'released', p_reason, p_order);
    freed := freed || l.pack_id;
  end loop;
  return freed;
end $$;

create or replace function public._allocate_all(p_packs uuid[])
returns void language plpgsql volatile security definer set search_path = '' as $$
declare k uuid;
begin
  for k in select distinct x from unnest(p_packs) x where x is not null order by 1 loop
    perform public._allocate(k);
  end loop;
end $$;

create or replace function public._order_for_change(p_order uuid)
returns public.orders language plpgsql volatile security definer set search_path = '' as $$
declare o public.orders;
begin
  select * into o from public.orders where id = p_order for update;
  if not found then
    raise exception 'Order not found' using errcode = 'P0002';
  end if;
  return o;
end $$;

-- ---------- stock ----------

-- Sets the number of packs on the shelf. The first time for a size this is its opening stock.
create or replace function public.stock_count(p_lines jsonb, p_reason text default null)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare
  l      record;
  s      public.stock_levels;
  v_why  text := public._reason(p_reason);
begin
  perform public._admin_only();
  perform public._stock_lock();
  for l in select * from public._read_lines(p_lines, 'pack_id', 'packs', 0, 99999) loop
    if not exists (select 1 from public.product_packs where id = l.id) then
      raise exception 'This size no longer exists. Reload the page.' using errcode = 'P0002';
    end if;
    select * into s from public.stock_levels where pack_id = l.id for update;
    if not found then
      insert into public.stock_levels (pack_id) values (l.id);
      perform public._stock_move(l.id, l.n, 0, 'opening', coalesce(v_why, 'Opening stock'));
    elsif l.n <> s.on_shelf then
      if v_why is null then
        raise exception 'Say why the count changed' using errcode = '22023';
      end if;
      if l.n < s.set_aside then
        perform public._release_newest(l.id, s.set_aside - l.n, 'stock count fell');
      end if;
      perform public._stock_move(l.id, l.n - s.on_shelf, 0, 'corrected', v_why);
    end if;
    perform public._allocate(l.id);
  end loop;
end $$;

-- Adds packs that arrived, or removes packs (damaged, given away…). Removing needs a reason.
create or replace function public.stock_change(p_lines jsonb, p_reason text default null)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare
  l     record;
  s     public.stock_levels;
  v_why text := public._reason(p_reason);
begin
  perform public._admin_only();
  perform public._stock_lock();
  for l in select * from public._read_lines(p_lines, 'pack_id', 'packs', -99999, 99999) loop
    continue when l.n = 0;
    select * into s from public.stock_levels where pack_id = l.id for update;
    if not found then
      raise exception 'Enter the opening stock for % first', coalesce(public._pack_name(l.id), 'this size') using errcode = 'P0001';
    end if;
    if l.n < 0 then
      if v_why is null then
        raise exception 'Say why the packs are being removed' using errcode = '22023';
      elsif s.on_shelf + l.n < 0 then
        raise exception 'Only % of % on the shelf', public._packs(s.on_shelf), public._pack_name(l.id) using errcode = 'P0001';
      end if;
      if s.on_shelf + l.n < s.set_aside then
        perform public._release_newest(l.id, s.set_aside - (s.on_shelf + l.n), 'stock was removed');
      end if;
    end if;
    perform public._stock_move(l.id, l.n, 0, case when l.n > 0 then 'received' else 'removed' end, v_why);
    perform public._allocate(l.id);
  end loop;
end $$;

-- Free packs at or below this level raise an alert. packs = -1 switches the alert off.
create or replace function public.stock_set_low(p_lines jsonb)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare l record;
begin
  perform public._admin_only();
  for l in select * from public._read_lines(p_lines, 'pack_id', 'packs', -1, 99999) loop
    update public.stock_levels set low_at = nullif(l.n, -1), updated_at = now() where pack_id = l.id;
    if not found then
      raise exception 'Enter the opening stock for % first', coalesce(public._pack_name(l.id), 'this size') using errcode = 'P0001';
    end if;
  end loop;
end $$;

-- ---------- placing an order ----------

create or replace function public.create_order(p_items jsonb, p_idempotency_key uuid, p_note text default null)
returns public.orders language plpgsql security definer set search_path = '' as $$
declare
  me public.profiles;
  o  public.orders;
begin
  select * into me from public.profiles where id = auth.uid();
  if not found or me.status <> 'active' or me.verified_at is null then
    raise exception 'Your account is not active' using errcode = '42501';
  end if;
  if me.role <> 'retailer' then
    raise exception 'Only retailers can place orders' using errcode = '42501';
  end if;
  if p_idempotency_key is null then
    raise exception 'Missing idempotency key' using errcode = '22023';
  end if;

  select * into o from public.orders where retailer_id = me.id and idempotency_key = p_idempotency_key;
  if found then
    return o;
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Your cart is empty' using errcode = '22023';
  end if;
  if jsonb_array_length(p_items) > 200 then
    raise exception 'Too many lines in one order (max 200)' using errcode = '22023';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_items) i
    where coalesce(i ->> 'pack_id', '') !~ '^[0-9a-fA-F-]{36}$'
       or coalesce(i ->> 'packs', '') !~ '^[0-9]{1,4}$'
       or (i ->> 'packs')::int < 1
  ) then
    raise exception 'Your cart has an invalid line' using errcode = '22023';
  end if;

  perform public._stock_lock();

  insert into public.orders (retailer_id, idempotency_key, note, retailer_name, shop_name, retailer_phone, city)
  values (me.id, p_idempotency_key, nullif(btrim(left(p_note, 500)), ''),
          me.full_name, me.shop_name, me.phone, me.city)
  on conflict (retailer_id, idempotency_key) do nothing
  returning * into o;

  if o.id is null then  -- a concurrent retry won the race
    select * into o from public.orders where retailer_id = me.id and idempotency_key = p_idempotency_key;
    return o;
  end if;

  perform public._insert_order_items(o.id, p_items, true);
  update public.orders set total_pieces = (select sum(line_pieces) from public.order_items where order_id = o.id)
  where id = o.id returning * into o;
  perform public._supply_new_lines(o.id);

  insert into public.notifications (user_id, kind, title, body, order_id)
  values (me.id, 'order_placed', 'Order #' || o.order_number || ' placed',
          'We have received your order of ' || o.total_pieces || ' pieces.', o.id);
  perform public.notify_admins('order_placed', 'New order #' || o.order_number,
    coalesce(me.shop_name, me.full_name) || ' ordered ' || o.total_pieces || ' pieces.', o.id);
  return o;
end $$;

-- ---------- sending ----------

-- Sends everything set aside for an order as one delivery. Completes the order when nothing is left.
create or replace function public.admin_send_ready(p_order_id uuid)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  o     public.orders;
  d     public.dispatches;
  l     record;
  total int := 0;
  left_over int;
begin
  perform public._admin_only();
  perform public._stock_lock();
  o := public._order_for_change(p_order_id);
  if o.status <> 'placed' then
    raise exception 'This order is already %', o.status using errcode = 'P0001';
  end if;

  for l in select * from public.supply_lines where order_id = o.id and set_aside > 0 order by pack_id, id loop
    if d.id is null then
      insert into public.dispatches (order_id, number, sent_by)
      values (o.id, (select coalesce(max(number), 0) + 1 from public.dispatches where order_id = o.id), auth.uid())
      returning * into d;
    end if;
    insert into public.dispatch_lines (dispatch_id, order_item_id, packs) values (d.id, l.id, l.set_aside);
    if l.tracked then
      perform public._stock_move(l.pack_id, -l.set_aside, -l.set_aside, 'sent', null, o.id);
    end if;
    update public.supply_lines set sent = sent + set_aside, set_aside = 0 where id = l.id;  -- a hold set by hand stays
    total := total + l.set_aside;
  end loop;

  select coalesce(sum(pending), 0) into left_over from public.supply_lines where order_id = o.id;
  if total = 0 and left_over > 0 then
    raise exception 'Nothing is ready to send yet' using errcode = 'P0001';
  end if;
  if total = 0 and not exists (select 1 from public.supply_lines where order_id = o.id and sent > 0) then
    raise exception 'Nothing was sent on this order. Cancel it instead.' using errcode = 'P0001';
  end if;
  if total > 0 then
    perform public._order_event(o.id, 'Delivery ' || d.number || ' sent: ' || public._packs(total));
  end if;
  if left_over = 0 then
    perform public._complete_order(o.id);
  end if;
  return jsonb_build_object('dispatch_id', d.id, 'number', d.number, 'packs', total, 'completed', left_over = 0);
end $$;

-- Sends what is ready, drops what is still pending, and completes the order.
create or replace function public.admin_close_rest(p_order_id uuid, p_reason text default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  o         public.orders;
  n_closed  int;
begin
  perform public._admin_only();
  perform public._stock_lock();
  o := public._order_for_change(p_order_id);
  if o.status <> 'placed' then
    raise exception 'This order is already %', o.status using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.supply_lines where order_id = o.id and set_aside + sent > 0) then
    raise exception 'Nothing was sent on this order. Cancel it instead.' using errcode = 'P0001';
  end if;
  select coalesce(sum(pending), 0) into n_closed from public.supply_lines where order_id = o.id;
  if n_closed > 0 then
    update public.supply_lines s set closed = s.closed + s.pending where s.order_id = o.id and s.pending > 0;
    perform public._order_event(o.id, public._packs(n_closed) || ' closed' || coalesce(': ' || public._reason(p_reason), ''));
  end if;
  return public.admin_send_ready(o.id);
end $$;

-- Corrects a delivery that has already gone out. Stock follows the difference.
create or replace function public.admin_correct_dispatch(p_dispatch_id uuid, p_lines jsonb, p_reason text default null)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare
  o       public.orders;
  d       public.dispatches;
  l       record;
  s       public.supply_lines;
  was     int;
  diff    int;
  aside   int;
  spare   int;
  touched uuid[] := '{}';
  v_why   text := public._reason(p_reason);
  changes text[] := '{}';
begin
  perform public._admin_only();
  perform public._stock_lock();
  select * into d from public.dispatches where id = p_dispatch_id;
  if not found then
    raise exception 'Delivery not found' using errcode = 'P0002';
  end if;
  if v_why is null then
    raise exception 'Say why the delivery is being corrected' using errcode = '22023';
  end if;
  o := public._order_for_change(d.order_id);

  -- Reductions first, so packs taken off one line can be used on another.
  for l in
    select r.id, r.n from public._read_lines(p_lines, 'item_id', 'packs', 0, 99999) r
    left join public.dispatch_lines x on x.dispatch_id = d.id and x.order_item_id = r.id
    order by r.n - coalesce(x.packs, 0), r.id
  loop
    select * into s from public.supply_lines where id = l.id and order_id = o.id for update;
    if not found then
      raise exception 'This order changed. Reload the page and try again.' using errcode = 'P0002';
    end if;
    was := coalesce((select packs from public.dispatch_lines where dispatch_id = d.id and order_item_id = l.id), 0);
    diff := l.n - was;
    continue when diff = 0;

    if diff < 0 then
      -- Back on the shelf: still kept for this order if it's open, free for others if it isn't.
      if o.status = 'placed' then
        update public.supply_lines set sent = sent + diff, set_aside = set_aside - diff where id = s.id;
        if s.tracked then perform public._stock_move(s.pack_id, -diff, -diff, 'returned', v_why, o.id); end if;
      else
        update public.supply_lines set sent = sent + diff, closed = closed - diff where id = s.id;
        if s.tracked then
          perform public._stock_move(s.pack_id, -diff, 0, 'returned', v_why, o.id);
          touched := touched || s.pack_id;
        end if;
      end if;
    else
      if diff > s.ordered - s.sent then
        raise exception 'Only % ordered on this line', public._packs(s.ordered) using errcode = 'P0001';
      end if;
      aside := least(diff, s.set_aside);
      if s.tracked and diff > aside then
        select on_shelf - set_aside into spare from public.stock_levels where pack_id = s.pack_id;
        if diff - aside > coalesce(spare, 0) then
          raise exception 'Only % of % free on the shelf. Correct the stock count first.', public._packs(coalesce(spare, 0)), public._pack_name(s.pack_id)
            using errcode = 'P0001';
        end if;
      end if;
      update public.supply_lines set
        sent = sent + diff, set_aside = set_aside - aside,
        closed = closed - greatest(0, diff - aside - pending)
      where id = s.id;
      if s.tracked then perform public._stock_move(s.pack_id, -diff, -aside, 'sent', v_why, o.id); end if;
    end if;

    if l.n = 0 then
      delete from public.dispatch_lines where dispatch_id = d.id and order_item_id = l.id;
    else
      insert into public.dispatch_lines (dispatch_id, order_item_id, packs) values (d.id, l.id, l.n)
      on conflict (dispatch_id, order_item_id) do update set packs = excluded.packs;
    end if;
    changes := changes || (select i.product_name || ', size ' || i.pack_label || ': ' || was || ' → ' || l.n from public.order_items i where i.id = l.id);
  end loop;

  if cardinality(changes) = 0 then
    return;
  end if;
  perform public._order_event(o.id, 'Delivery ' || d.number || ' corrected (' || v_why || '). ' || array_to_string(changes, '; '));
  delete from public.dispatches x where x.id = d.id and not exists (select 1 from public.dispatch_lines y where y.dispatch_id = x.id);
  perform public._allocate_all(touched);
  perform public._complete_if_done(o.id);
end $$;

-- ---------- packs set aside ----------

-- Sets how many packs are kept for one order line. Taking packs back also stops the
-- line from getting them straight back; giving it packs switches that off again.
create or replace function public.admin_set_aside(p_item_id uuid, p_packs int)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare
  s     public.supply_lines;
  o     public.orders;
  diff  int;
  spare int;
begin
  perform public._admin_only();
  perform public._stock_lock();
  select * into s from public.supply_lines where id = p_item_id;
  if not found then
    raise exception 'This order changed. Reload the page and try again.' using errcode = 'P0002';
  end if;
  o := public._order_for_change(s.order_id);
  if o.status <> 'placed' or not s.tracked then
    raise exception 'Packs can only be moved on an open order for a counted size' using errcode = 'P0001';
  end if;
  if p_packs is null or p_packs < 0 or p_packs > s.set_aside + s.pending then
    raise exception 'Enter a number from 0 to %', s.set_aside + s.pending using errcode = '22023';
  end if;
  diff := p_packs - s.set_aside;
  if diff = 0 then
    update public.supply_lines set hold = false where id = s.id;
    perform public._allocate(s.pack_id);
    return;
  end if;
  if diff > 0 then
    select on_shelf - set_aside into spare from public.stock_levels where pack_id = s.pack_id;
    if diff > spare then
      raise exception 'Only % free on the shelf', public._packs(spare) using errcode = 'P0001';
    end if;
  end if;
  update public.supply_lines set set_aside = p_packs, hold = diff < 0 where id = s.id;
  perform public._stock_move(s.pack_id, 0, diff, case when diff > 0 then 'set_aside' else 'released' end, 'Changed by hand', o.id);
  perform public._order_event(o.id, public._pack_name(s.pack_id) || ': ready ' || s.set_aside || ' → ' || p_packs);
  perform public._allocate(s.pack_id);
end $$;

-- Moves packs set aside for one order to another order waiting for the same size.
create or replace function public.admin_move_aside(p_from_item uuid, p_to_item uuid, p_packs int)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare
  a public.supply_lines;
  b public.supply_lines;
  x public.orders;
  y public.orders;
begin
  perform public._admin_only();
  perform public._stock_lock();
  select * into a from public.supply_lines where id = p_from_item;
  select * into b from public.supply_lines where id = p_to_item;
  if a.id is null or b.id is null or a.id = b.id or a.pack_id is distinct from b.pack_id or not a.tracked or not b.tracked then
    raise exception 'Packs can only move between orders for the same size' using errcode = '22023';
  end if;
  x := public._order_for_change(a.order_id);
  y := public._order_for_change(b.order_id);
  if x.status <> 'placed' or y.status <> 'placed' then
    raise exception 'Both orders must be open' using errcode = 'P0001';
  end if;
  if p_packs is null or p_packs < 1 or p_packs > least(a.set_aside, b.pending) then
    raise exception 'Up to % can be moved', public._packs(least(a.set_aside, b.pending)) using errcode = '22023';
  end if;
  update public.supply_lines set set_aside = set_aside - p_packs where id = a.id;
  perform public._stock_move(a.pack_id, 0, -p_packs, 'released', 'Moved to order #' || y.order_number, x.id);
  update public.supply_lines set set_aside = set_aside + p_packs, hold = false where id = b.id;
  perform public._stock_move(a.pack_id, 0, p_packs, 'set_aside', 'Moved from order #' || x.order_number, y.id);
  perform public._order_event(x.id, public._pack_name(a.pack_id) || ': ' || public._packs(p_packs) || ' moved to order #' || y.order_number);
  perform public._order_event(y.id, public._pack_name(a.pack_id) || ': ' || public._packs(p_packs) || ' moved here from order #' || x.order_number);
  perform public._allocate(a.pack_id);  -- the line is off hold now, so it can have free packs too
end $$;

-- ---------- order status ----------

create or replace function public.set_order_status(p_order_id uuid, p_status public.order_status, p_reason text default null)
returns public.orders language plpgsql security definer set search_path = '' as $$
declare
  me    public.profiles;
  o     public.orders;
  freed uuid[];
begin
  select * into me from public.profiles where id = auth.uid();
  if not found or me.status <> 'active' or me.verified_at is null then
    raise exception 'Your account is not active' using errcode = '42501';
  end if;
  perform public._stock_lock();
  select * into o from public.orders where id = p_order_id for update;
  if not found or (me.role <> 'admin' and o.retailer_id is distinct from me.id) then
    raise exception 'Order not found' using errcode = 'P0002';
  end if;
  if o.status <> 'placed' then
    raise exception 'This order is already %', o.status using errcode = 'P0001';
  end if;
  if p_status = 'placed' then
    raise exception 'An order cannot move back to placed' using errcode = '22023';
  end if;
  if p_status = 'completed' then
    if me.role <> 'admin' then
      raise exception 'Only admins can complete orders' using errcode = '42501';
    end if;
    perform public.admin_close_rest(o.id, p_reason);
    select * into o from public.orders where id = o.id;
    return o;
  end if;

  if exists (select 1 from public.supply_lines where order_id = o.id and sent > 0) then
    if me.role = 'admin' then
      raise exception 'Part of this order has been sent. Close the rest instead, or correct the delivery first.' using errcode = 'P0001';
    end if;
    raise exception 'Please call the office to cancel this order.' using errcode = 'P0001';
  end if;

  freed := public._release_order(o.id, 'Order cancelled');
  update public.supply_lines set set_aside = 0, closed = ordered, hold = false where order_id = o.id;
  update public.orders set status = 'cancelled', actioned_by = me.id, completed_at = null, cancelled_at = now(),
    cancel_reason = nullif(btrim(left(p_reason, 300)), '')
  where id = o.id returning * into o;
  perform public._order_event(o.id, 'Cancelled' || coalesce(': ' || o.cancel_reason, ''));
  perform public._allocate_all(freed);

  if o.retailer_id is not null and o.retailer_id <> me.id then
    insert into public.notifications (user_id, kind, title, body, order_id)
    values (o.retailer_id, 'order_cancelled', 'Order #' || o.order_number || ' cancelled',
            'Your order was cancelled' || coalesce(': ' || o.cancel_reason, '.'), o.id);
  end if;
  if me.role = 'retailer' then
    perform public.notify_admins('order_cancelled', 'Order #' || o.order_number || ' cancelled',
      coalesce(me.shop_name, me.full_name) || ' cancelled their order.', o.id);
  end if;
  return o;
end $$;

-- Opens a completed or cancelled order again. Packs that were closed are wanted again:
-- free ones are set aside and the rest is pending.
create or replace function public.admin_reopen_order(p_order_id uuid)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare o public.orders;
begin
  perform public._admin_only();
  perform public._stock_lock();
  o := public._order_for_change(p_order_id);
  if o.status = 'placed' then
    raise exception 'This order is already open' using errcode = 'P0001';
  end if;
  update public.orders set status = 'placed', actioned_by = auth.uid(), completed_at = null, cancelled_at = null, cancel_reason = null
  where id = o.id;
  update public.supply_lines s set
    tracked = s.tracked and s.pack_id is not null, closed = 0, hold = false,
    set_aside = case when s.tracked and s.pack_id is not null then 0 else s.ordered - s.sent end
  where s.order_id = o.id;
  perform public._order_event(o.id, 'Reopened (was ' || o.status || ')');
  perform public._allocate_all(array(select pack_id from public.supply_lines where order_id = o.id and tracked and pending > 0));
  if o.retailer_id is not null then
    insert into public.notifications (user_id, kind, title, body, order_id)
    values (o.retailer_id, 'order_updated', 'Order #' || o.order_number || ' is open again', 'Your order was updated.', o.id);
  end if;
end $$;

create or replace function public.admin_delete_order(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare freed uuid[];
begin
  if not public.is_admin() then
    raise exception 'Only admins can delete orders' using errcode = '42501';
  end if;
  perform public._stock_lock();
  freed := public._release_order(p_id, 'Order deleted');
  delete from public.orders where id = p_id;
  if not found then
    raise exception 'Order not found' using errcode = 'P0002';
  end if;
  perform public._allocate_all(freed);
end $$;

-- ---------- orders written or changed by the office ----------

-- Who an order is for: a registered shop, or one typed in.
create or replace function public._order_party(p_retailer_id uuid, p_shop jsonb)
returns table (retailer_id uuid, retailer_name text, shop_name text, phone text, city text)
language plpgsql stable security definer set search_path = '' as $$
declare
  r       public.profiles;
  v_shop  text := left(regexp_replace(btrim(coalesce(p_shop ->> 'shop_name', '')), '\s+', ' ', 'g'), 120);
  v_name  text := left(btrim(coalesce(p_shop ->> 'name', '')), 80);
  v_city  text := left(btrim(coalesce(p_shop ->> 'city', '')), 80);
  v_phone text := regexp_replace(coalesce(p_shop ->> 'phone', ''), '[^0-9]', '', 'g');
begin
  if p_retailer_id is not null then
    select * into r from public.profiles p where p.id = p_retailer_id and p.role = 'retailer' and p.shop_name is not null;
    if not found then
      raise exception 'Choose a registered shop' using errcode = 'P0002';
    end if;
    return query select r.id, r.full_name, r.shop_name, r.phone, r.city;
    return;
  end if;
  if char_length(v_shop) < 2 then
    raise exception 'Enter the shop name' using errcode = '22023';
  end if;
  if char_length(v_phone) = 10 then
    v_phone := '91' || v_phone;
  end if;
  if v_phone <> '' and v_phone !~ '^91[6-9][0-9]{9}$' then
    raise exception 'Enter a 10-digit Indian mobile number' using errcode = '22023';
  end if;
  return query select null::uuid, coalesce(nullif(v_name, ''), v_shop), v_shop, nullif(v_phone, ''), nullif(v_city, '');
end $$;

create or replace function public._office_order(p_items jsonb, p_key uuid, p_note text, p_retailer_id uuid, p_shop jsonb)
returns public.orders language plpgsql volatile security definer set search_path = '' as $$
declare
  o     public.orders;
  party record;
begin
  perform 1 from public._read_lines(p_items, 'pack_id', 'packs', 1, 9999);
  select * into party from public._order_party(p_retailer_id, p_shop);
  insert into public.orders (retailer_id, idempotency_key, note, retailer_name, shop_name, retailer_phone, city)
  values (party.retailer_id, p_key, nullif(btrim(left(p_note, 500)), ''), party.retailer_name, party.shop_name, party.phone, party.city)
  returning * into o;
  perform public._insert_order_items(o.id, p_items, false);
  update public.orders set total_pieces = (select sum(line_pieces) from public.order_items where order_id = o.id)
  where id = o.id returning * into o;
  perform public._order_event(o.id, 'Entered by the office');
  perform public._supply_new_lines(o.id);
  if o.retailer_id is not null then
    insert into public.notifications (user_id, kind, title, body, order_id)
    values (o.retailer_id, 'order_placed', 'Order #' || o.order_number || ' placed',
            'Mukesh Sales entered an order of ' || o.total_pieces || ' pieces for you.', o.id);
  end if;
  return o;
end $$;

create or replace function public.admin_create_order(p_items jsonb, p_key uuid, p_note text default null, p_retailer_id uuid default null, p_shop jsonb default null)
returns public.orders language plpgsql volatile security definer set search_path = '' as $$
declare o public.orders;
begin
  perform public._admin_only();
  if p_key is null then
    raise exception 'Missing idempotency key' using errcode = '22023';
  end if;
  perform public._stock_lock();
  -- A double tap sends the same key twice: give back the order it already made.
  select * into o from public.orders where idempotency_key = p_key and retailer_id is not distinct from p_retailer_id;
  if found then
    return o;
  end if;
  return public._office_order(p_items, p_key, p_note, p_retailer_id, p_shop);
end $$;

-- Saves an order as the office wants it: p_items is the whole list, each line either
-- {item_id, packs} for a line already there or {pack_id, packs} for a new one.
-- Lines left out are removed. Adding packs to a completed order opens it again.
create or replace function public.admin_edit_order(p_id uuid, p_items jsonb, p_note text default null, p_retailer_id uuid default null, p_shop jsonb default null)
returns public.orders language plpgsql volatile security definer set search_path = '' as $$
declare
  o         public.orders;
  before    public.orders;
  party     record;
  l         record;
  s         public.supply_lines;
  v_new     jsonb;
  cut       int;
  part      int;
  grows     boolean := false;
  lines_changed boolean := false;
  freed     uuid[] := '{}';
  log       text[] := '{}';
  v_note    text := nullif(btrim(left(p_note, 500)), '');
begin
  perform public._admin_only();
  perform public._stock_lock();
  before := public._order_for_change(p_id);
  o := before;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'An order needs at least one item. To drop it, cancel or delete it.' using errcode = '22023';
  end if;
  if jsonb_array_length(p_items) > 200 then
    raise exception 'Too many lines in one order (max 200)' using errcode = '22023';
  end if;

  create temp table if not exists _edit_lines (item_id uuid, pack_id uuid, packs int) on commit drop;
  truncate pg_temp._edit_lines;
  if exists (select 1 from jsonb_array_elements(p_items) i where i ? 'item_id') then
    insert into pg_temp._edit_lines (item_id, packs)
    select id, n from public._read_lines((select jsonb_agg(i) from jsonb_array_elements(p_items) i where i ? 'item_id'), 'item_id', 'packs', 1, 9999);
  end if;
  if exists (select 1 from jsonb_array_elements(p_items) i where not (i ? 'item_id')) then
    insert into pg_temp._edit_lines (pack_id, packs)
    select id, n from public._read_lines((select jsonb_agg(i) from jsonb_array_elements(p_items) i where not (i ? 'item_id')), 'pack_id', 'packs', 1, 9999);
  end if;
  if exists (select 1 from pg_temp._edit_lines e where e.item_id is not null and not exists (select 1 from public.supply_lines x where x.id = e.item_id and x.order_id = o.id)) then
    raise exception 'This order changed. Reload the page and try again.' using errcode = 'P0002';
  end if;
  -- A "new" line for a size already on the order adds to that line.
  update pg_temp._edit_lines e set packs = e.packs + n.packs
  from pg_temp._edit_lines n join public.order_items i on i.order_id = o.id and i.pack_id = n.pack_id
  where n.item_id is null and e.item_id = i.id;
  delete from pg_temp._edit_lines n using pg_temp._edit_lines e join public.order_items i on i.id = e.item_id
  where n.item_id is null and i.pack_id = n.pack_id;

  -- Lines taken off the order.
  for l in
    select i.id, i.product_name, i.pack_label from public.order_items i
    where i.order_id = o.id and not exists (select 1 from pg_temp._edit_lines e where e.item_id = i.id)
  loop
    select * into s from public.supply_lines where id = l.id;
    if s.sent > 0 then
      raise exception '%, size %: % already sent. Correct the delivery before removing it.', l.product_name, l.pack_label, public._packs(s.sent) using errcode = 'P0001';
    end if;
    if s.tracked and s.set_aside > 0 then
      perform public._stock_move(s.pack_id, 0, -s.set_aside, 'released', 'Order edited', o.id);
      freed := freed || s.pack_id;
    end if;
    delete from public.order_items where id = l.id;
    lines_changed := true;
    log := log || (l.product_name || ', size ' || l.pack_label || ' removed (' || public._packs(s.ordered) || ')');
  end loop;

  -- Lines with a different number of packs.
  for l in
    select e.item_id, e.packs, i.product_name, i.pack_label from pg_temp._edit_lines e
    join public.order_items i on i.id = e.item_id where i.packs <> e.packs order by i.id
  loop
    select * into s from public.supply_lines where id = l.item_id;
    if l.packs < s.sent then
      raise exception '%, size %: % already sent. Correct the delivery before going below that.', l.product_name, l.pack_label, public._packs(s.sent) using errcode = 'P0001';
    end if;
    if o.status = 'cancelled' then
      update public.supply_lines set ordered = l.packs, closed = l.packs where id = s.id;
    elsif l.packs > s.ordered then
      grows := true;
      update public.supply_lines set ordered = l.packs,
        set_aside = case when tracked then set_aside else set_aside + l.packs - ordered end
      where id = s.id;
      freed := freed || s.pack_id;
    else
      -- Drop what is pending first, then what was closed, then what is set aside.
      cut := s.ordered - l.packs;
      cut := cut - least(cut, s.pending);
      part := least(cut, s.closed);
      cut := cut - part;
      update public.supply_lines set ordered = l.packs, closed = closed - part, set_aside = set_aside - cut where id = s.id;
      if s.tracked and cut > 0 then
        perform public._stock_move(s.pack_id, 0, -cut, 'released', 'Order edited', o.id);
        freed := freed || s.pack_id;
      end if;
    end if;
    update public.order_items set packs = l.packs, line_pieces = pieces_per_pack * l.packs where id = l.item_id;
    lines_changed := true;
    log := log || (l.product_name || ', size ' || l.pack_label || ': ' || s.ordered || ' → ' || public._packs(l.packs));
  end loop;

  -- New lines.
  select jsonb_agg(jsonb_build_object('pack_id', pack_id, 'packs', packs)) into v_new from pg_temp._edit_lines where item_id is null;
  if v_new is not null then
    perform public._insert_order_items(o.id, v_new, false);
    log := log || array(select i.product_name || ', size ' || i.pack_label || ' added (' || public._packs(i.packs) || ')'
      from public.order_items i where i.order_id = o.id and not exists (select 1 from public.supply_lines x where x.id = i.id) order by 1);
    lines_changed := true;
    grows := true;
  end if;

  if o.status = 'completed' and grows then
    update public.orders set status = 'placed', completed_at = null where id = o.id;
    log := log || 'opened again because packs were added'::text;
  end if;

  -- Shop and note.
  if p_retailer_id is null or p_retailer_id is distinct from o.retailer_id then
    select * into party from public._order_party(p_retailer_id, p_shop);
    if (party.retailer_id, party.retailer_name, party.shop_name, party.phone, party.city)
       is distinct from (o.retailer_id, o.retailer_name, o.shop_name, o.retailer_phone, o.city) then
      update public.orders set retailer_id = party.retailer_id, retailer_name = party.retailer_name, shop_name = party.shop_name,
        retailer_phone = party.phone, city = party.city,
        idempotency_key = case when party.retailer_id is distinct from o.retailer_id then gen_random_uuid() else idempotency_key end
      where id = o.id;
      if o.retailer_id is not null and party.retailer_id is distinct from o.retailer_id then
        delete from public.notifications where order_id = o.id and user_id = o.retailer_id;  -- it isn't their order any more
      end if;
      log := log || ('Shop: ' || coalesce(o.shop_name, o.retailer_name) || ' → ' || party.shop_name);
    end if;
  end if;
  if v_note is distinct from o.note then
    log := log || ('Note: “' || coalesce(o.note, '') || '” → “' || coalesce(v_note, '') || '”');
  end if;

  update public.orders set note = v_note,
    total_pieces = (select sum(line_pieces) from public.order_items where order_id = o.id)
  where id = o.id returning * into o;

  if o.status = 'cancelled' then
    insert into public.supply_lines (id, order_id, pack_id, tracked, ordered, closed)
    select i.id, i.order_id, i.pack_id, exists (select 1 from public.stock_levels x where x.pack_id = i.pack_id), i.packs, i.packs
    from public.order_items i where i.order_id = o.id and not exists (select 1 from public.supply_lines x where x.id = i.id);
  else
    perform public._supply_new_lines(o.id);
  end if;
  perform public._allocate_all(freed);

  if cardinality(log) > 0 then
    perform public._order_event(o.id, 'Edited. ' || array_to_string(log, '; '));
  end if;
  if o.retailer_id is not null and (lines_changed or o.retailer_id is distinct from before.retailer_id) then
    insert into public.notifications (user_id, kind, title, body, order_id)
    values (o.retailer_id, 'order_updated', 'Order #' || o.order_number || ' updated', 'Your order was updated.', o.id);
  end if;
  if lines_changed then
    perform public._complete_if_done(o.id);
  end if;
  select * into o from public.orders where id = o.id;
  return o;
end $$;

-- ---------- pending list ----------

-- Changes what one order line is still waiting for. Going below closes packs; going up
-- brings closed ones back. For more than was ordered, edit the order.
create or replace function public.admin_set_pending(p_item_id uuid, p_packs int, p_note text default null, p_reason text default null)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare
  s public.supply_lines;
  o public.orders;
begin
  perform public._admin_only();
  perform public._stock_lock();
  select * into s from public.supply_lines where id = p_item_id;
  if not found then
    raise exception 'This order changed. Reload the page and try again.' using errcode = 'P0002';
  end if;
  o := public._order_for_change(s.order_id);
  if o.status <> 'placed' or not s.tracked then
    raise exception 'This line has nothing pending' using errcode = 'P0001';
  end if;
  if p_packs is null or p_packs < 0 or p_packs > s.pending + s.closed then
    raise exception 'Enter a number from 0 to %. For more, edit the order.', s.pending + s.closed using errcode = '22023';
  end if;
  update public.supply_lines set closed = s.pending + s.closed - p_packs, note = public._reason(p_note) where id = s.id;
  if p_packs <> s.pending then
    perform public._order_event(o.id, public._pack_name(s.pack_id) || ': pending ' || s.pending || ' → ' || p_packs || coalesce(' (' || public._reason(p_reason) || ')', ''));
    perform public._allocate(s.pack_id);
    perform public._complete_if_done(o.id);
  end if;
end $$;

-- Adds or changes an entry typed in by hand. No shop means the office itself wants the packs.
create or replace function public.pending_entry_save(p_id uuid, p_pack_id uuid, p_packs int, p_retailer_id uuid default null, p_shop_name text default null, p_note text default null)
returns uuid language plpgsql volatile security definer set search_path = '' as $$
declare
  v_id    uuid;
  v_shop  text := left(regexp_replace(btrim(coalesce(p_shop_name, '')), '\s+', ' ', 'g'), 120);
  v_prod  text;
  v_size  text;
begin
  perform public._admin_only();
  perform public._stock_lock();
  select p.name, k.label into v_prod, v_size from public.product_packs k join public.products p on p.id = k.product_id where k.id = p_pack_id;
  if not found then
    raise exception 'Choose a product and size' using errcode = 'P0002';
  end if;
  if p_packs is null or p_packs not between 1 and 99999 then
    raise exception 'Enter how many packs' using errcode = '22023';
  end if;
  if p_retailer_id is not null then
    select x.shop_name into v_shop from public._order_party(p_retailer_id, null) x;
  end if;
  if p_id is null then
    insert into public.pending_entries (source, pack_id, product_name, size, packs, retailer_id, shop_name, note, created_by)
    values (case when v_shop = '' then 'office' else 'manual' end, p_pack_id, v_prod, v_size, p_packs, p_retailer_id,
            coalesce(nullif(v_shop, ''), 'Office'), public._reason(p_note), auth.uid())
    returning id into v_id;
  else
    update public.pending_entries set
      source = case when v_shop = '' or (source = 'office' and v_shop = 'Office' and p_retailer_id is null) then 'office' else 'manual' end,
      pack_id = p_pack_id, product_name = v_prod, size = v_size, packs = p_packs, retailer_id = p_retailer_id,
      shop_name = coalesce(nullif(v_shop, ''), 'Office'), note = public._reason(p_note), updated_at = now()
    where id = p_id and status = 'open' returning id into v_id;
    if v_id is null then
      raise exception 'This entry is no longer open. Reload the page.' using errcode = 'P0002';
    end if;
  end if;
  return v_id;
end $$;

-- Closes an entry with a reason. The record stays.
create or replace function public.pending_entry_close(p_id uuid, p_reason text default null)
returns void language plpgsql volatile security definer set search_path = '' as $$
begin
  perform public._admin_only();
  update public.pending_entries set status = 'closed', close_reason = public._reason(p_reason), updated_at = now()
  where id = p_id and status = 'open';
  if not found then
    raise exception 'This entry is no longer open. Reload the page.' using errcode = 'P0002';
  end if;
end $$;

-- Turns one shop's hand-typed entries into a real order, which then gets stock like any other.
create or replace function public.pending_entries_to_order(p_ids uuid[])
returns public.orders language plpgsql volatile security definer set search_path = '' as $$
declare
  o       public.orders;
  v_items jsonb;
  v_shop  public.pending_entries;
begin
  perform public._admin_only();
  perform public._stock_lock();
  if coalesce(cardinality(p_ids), 0) = 0
     or (select count(*) from public.pending_entries where id = any (p_ids) and status = 'open' and pack_id is not null) <> (select count(distinct x) from unnest(p_ids) x) then
    raise exception 'One of these entries is no longer open. Reload the page.' using errcode = 'P0002';
  end if;
  if exists (select 1 from public.pending_entries where id = any (p_ids) and source = 'office') then
    raise exception 'Choose a shop for this entry first' using errcode = 'P0001';
  end if;
  if (select count(distinct coalesce(retailer_id::text, lower(shop_name))) from public.pending_entries where id = any (p_ids)) > 1 then
    raise exception 'An order can only be for one shop' using errcode = '22023';
  end if;
  select * into v_shop from public.pending_entries where id = p_ids[1];
  select jsonb_agg(jsonb_build_object('pack_id', pack_id, 'packs', packs)) into v_items
  from (select pack_id, sum(packs) as packs from public.pending_entries where id = any (p_ids) group by pack_id) q;
  o := public._office_order(v_items, gen_random_uuid(), null, v_shop.retailer_id, jsonb_build_object('shop_name', v_shop.shop_name));
  -- The notes stay with the office: a shop can read its order's own note.
  update public.supply_lines s set note = n.note
  from (select pack_id, left(string_agg(note, '. ' order by created_at), 300) as note from public.pending_entries where id = any (p_ids) group by pack_id) n
  where s.order_id = o.id and s.pack_id = n.pack_id;
  update public.pending_entries set status = 'ordered', order_id = o.id, updated_at = now() where id = any (p_ids);
  return o;
end $$;

-- ---------- lists the admin pages read ----------

create or replace view public.stock_list with (security_invoker = true) as
select k.id as pack_id, k.label as size, k.pieces, k.sort_order,
       p.id as product_id, p.name as product_name, p.image_paths[1] as image_path,
       c.id as company_id, c.name as company_name, t.id as trade_id, t.name as trade_name,
       (k.is_active and p.is_active and c.is_active) as live,
       s.on_shelf, s.set_aside, s.on_shelf - s.set_aside as free, s.low_at,
       case when s.pack_id is null then 'not_counted'
            when s.on_shelf - s.set_aside <= 0 then 'out'
            when s.on_shelf - s.set_aside <= s.low_at then 'low'
            else 'ok' end as state,
       coalesce(w.pending, 0)::int as pending
from public.product_packs k
join public.products p on p.id = k.product_id
join public.companies c on c.id = p.company_id
join public.trades t on t.id = p.trade_id
left join public.stock_levels s on s.pack_id = k.id
left join (
  select x.pack_id, sum(x.pending) as pending
  from public.supply_lines x join public.orders o on o.id = x.order_id
  where x.pending > 0 and o.status = 'placed' group by 1
) w on w.pack_id = k.id
-- A size that was switched off still shows while it has packs or someone is waiting for it.
where public.is_admin() and (k.is_active or s.on_shelf > 0 or w.pending > 0);

create or replace view public.stock_companies with (security_invoker = true) as
select company_id, company_name, count(distinct product_id)::int as products, count(*)::int as sizes,
       count(*) filter (where state = 'not_counted')::int as not_counted,
       count(*) filter (where state = 'low')::int as low,
       count(*) filter (where state = 'out')::int as out,
       coalesce(sum(on_shelf), 0)::int as on_shelf,
       coalesce(sum(set_aside), 0)::int as set_aside,
       coalesce(sum(pending), 0)::int as pending
from public.stock_list group by 1, 2;

create or replace view public.pending_list with (security_invoker = true) as
select 'order'::text as source, s.id as entry_id, s.order_id, o.order_number, o.retailer_id,
       coalesce(o.shop_name, o.retailer_name) as shop_name, o.city, o.retailer_phone as phone,
       c.id as company_id, c.name as company_name, t.id as trade_id, t.name as trade_name,
       p.id as product_id, p.name as product_name, p.image_paths[1] as image_path,
       k.id as pack_id, k.label as size, k.sort_order, k.pieces,
       s.ordered, s.sent, s.set_aside, s.closed, s.pending, s.hold, s.note, o.created_at
from public.supply_lines s
join public.orders o on o.id = s.order_id
join public.product_packs k on k.id = s.pack_id
join public.products p on p.id = k.product_id
join public.companies c on c.id = p.company_id
join public.trades t on t.id = p.trade_id
where public.is_admin() and s.pending > 0 and o.status = 'placed'
union all
select e.source, e.id, null, null, e.retailer_id, e.shop_name, r.city, r.phone,
       c.id, c.name, t.id, t.name, p.id, p.name, p.image_paths[1],
       k.id, k.label, k.sort_order, k.pieces,
       e.packs, 0, 0, 0, e.packs, false, e.note, e.created_at
from public.pending_entries e
join public.product_packs k on k.id = e.pack_id
join public.products p on p.id = k.product_id
join public.companies c on c.id = p.company_id
join public.trades t on t.id = p.trade_id
left join public.profiles r on r.id = e.retailer_id
where public.is_admin() and e.status = 'open';

-- The pending list added up, so the two can never disagree.
create or replace view public.master_list with (security_invoker = true) as
select l.pack_id, l.company_id, l.company_name, l.trade_id, l.trade_name, l.product_id, l.product_name, l.image_path,
       l.size, l.sort_order, l.pieces,
       count(distinct coalesce(l.retailer_id::text, lower(l.shop_name))) filter (where l.source <> 'office')::int as shops,
       sum(l.pending)::int as pending, (sum(l.pending) * l.pieces)::int as pending_pieces,
       min(l.created_at) as waiting_since,
       s.pack_id is not null as counted
from public.pending_list l left join public.stock_levels s on s.pack_id = l.pack_id
group by 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, s.pack_id;

create or replace view public.order_supply with (security_invoker = true) as
select s.order_id, sum(s.ordered)::int as ordered, sum(s.set_aside)::int as set_aside, sum(s.sent)::int as sent,
       sum(s.closed)::int as closed, sum(s.pending)::int as pending
from public.supply_lines s where public.is_admin() group by 1;

do $$
declare v text;
begin
  foreach v in array array['stock_list','stock_companies','pending_list','master_list','order_supply'] loop
    execute format('revoke all on public.%I from public, anon, authenticated', v);
    execute format('grant select on public.%I to authenticated', v);
  end loop;
end $$;

-- Changes a Master list total. With p_apply false nothing is saved: it only says which
-- shops' entries would change, newest first. p_expected is the total the admin was looking at.
create or replace function public.pending_set_total(p_pack_id uuid, p_total int, p_expected int, p_apply boolean default false)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  now_total int;
  diff      int;
  take      int;
  l         record;
  v_office  public.pending_entries;
  changes   jsonb := '[]';
begin
  perform public._admin_only();
  perform public._stock_lock();
  if p_total is null or p_total not between 0 and 99999 then
    raise exception 'Enter a number from 0 to 99999' using errcode = '22023';
  end if;
  select coalesce(sum(pending), 0) into now_total from public.pending_list where pack_id = p_pack_id;
  if now_total is distinct from p_expected then
    raise exception 'This total has changed to % since you opened it. Reload the page.', now_total using errcode = 'P0001';
  end if;
  diff := p_total - now_total;

  if diff > 0 then
    select * into v_office from public.pending_entries where pack_id = p_pack_id and source = 'office' and status = 'open' order by created_at desc limit 1;
    changes := jsonb_build_array(jsonb_build_object('source', 'office', 'shop_name', 'Office', 'from', coalesce(v_office.packs, 0), 'to', coalesce(v_office.packs, 0) + diff));
    if p_apply then
      perform public.pending_entry_save(v_office.id, p_pack_id, coalesce(v_office.packs, 0) + diff, null, null, v_office.note);
    end if;
  elsif diff < 0 then
    diff := -diff;
    for l in select * from public.pending_list where pack_id = p_pack_id order by created_at desc, order_number desc nulls last, entry_id loop
      exit when diff = 0;
      take := least(diff, l.pending);
      changes := changes || jsonb_build_object('source', l.source, 'shop_name', l.shop_name, 'order_number', l.order_number, 'from', l.pending, 'to', l.pending - take);
      diff := diff - take;
      continue when not p_apply;
      if l.source = 'order' then
        perform public.admin_set_pending(l.entry_id, l.pending - take, l.note, 'Master list total changed');
      elsif l.pending = take then
        perform public.pending_entry_close(l.entry_id, 'Master list total changed');
      else
        update public.pending_entries set packs = packs - take, updated_at = now() where id = l.entry_id;
      end if;
    end loop;
  end if;
  return changes;
end $$;

-- Numbers for the Today page and the menu.
create or replace function public.stock_glance()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform public._admin_only();
  return jsonb_build_object(
    'low', (select count(*) from public.stock_levels where on_shelf > set_aside and on_shelf - set_aside <= low_at),
    'out', (select count(*) from public.stock_levels where on_shelf = set_aside),
    'pending', (select coalesce(sum(s.pending), 0) from public.supply_lines s join public.orders o on o.id = s.order_id where s.pending > 0 and o.status = 'placed')
             + (select coalesce(sum(packs), 0) from public.pending_entries where status = 'open'),
    'ready_orders', (select count(distinct s.order_id) from public.supply_lines s join public.orders o on o.id = s.order_id where s.set_aside > 0 and o.status = 'placed'),
    'ready_packs', (select coalesce(sum(s.set_aside), 0) from public.supply_lines s join public.orders o on o.id = s.order_id where o.status = 'placed'));
end $$;

-- ---------- products: keep stock when a size goes, and protect what shops are waiting for ----------

create or replace function public.guard_product_delete()
returns trigger language plpgsql security definer set search_path = '' as $$
declare k record;
begin
  perform public._stock_lock();
  if exists (
    select 1 from public.supply_lines s
    join public.orders o on o.id = s.order_id
    join public.product_packs pk on pk.id = s.pack_id
    where pk.product_id = old.id and o.status = 'placed' and s.tracked and s.set_aside + s.pending > 0
  ) or exists (
    select 1 from public.pending_entries e join public.product_packs pk on pk.id = e.pack_id where pk.product_id = old.id and e.status = 'open'
  ) then
    raise exception '% still has packs set aside or pending, so it can’t be deleted. Hide it instead.', old.name using errcode = 'P0001';
  end if;
  -- Close the count in the history before the packs go.
  for k in select s.pack_id, s.on_shelf from public.stock_levels s join public.product_packs pk on pk.id = s.pack_id where pk.product_id = old.id and s.on_shelf > 0 loop
    perform public._stock_move(k.pack_id, -k.on_shelf, 0, 'removed', 'Product deleted');
  end loop;
  return old;
end $$;
drop trigger if exists products_guard_delete on public.products;
create trigger products_guard_delete before delete on public.products for each row execute function public.guard_product_delete();

create or replace function public.save_product(
  p_id uuid, p_company_id uuid, p_trade_id uuid, p_trade_name text, p_trade_sizes text[],
  p_name text, p_mrp numeric, p_description text,
  p_colours text[], p_sizes text[], p_image_paths text[],
  p_pack_of integer, p_is_active boolean default true
)
returns public.products language plpgsql security definer set search_path = '' as $$
declare
  v_trade   uuid := p_trade_id;
  v_tname   text := regexp_replace(btrim(coalesce(p_trade_name, '')), '\s+', ' ', 'g');
  v_tsizes  text[] := public.sort_sizes(p_trade_sizes);
  v_name    text := regexp_replace(btrim(coalesce(p_name, '')), '\s+', ' ', 'g');
  v_desc    text := nullif(btrim(coalesce(p_description, '')), '');
  v_colours text[] := public.clean_list(p_colours);
  v_sizes   text[] := public.sort_sizes(p_sizes);
  v_images  text[] := public.clean_list(p_image_paths);
  v         public.products;
  i         int;
  v_pack    uuid;
  v_kept    uuid[] := '{}';
begin
  if not public.is_admin() then
    raise exception 'Only admins can manage products' using errcode = '42501';
  end if;
  perform public._stock_lock();
  if not exists (select 1 from public.companies where id = p_company_id) then
    raise exception 'Company not found' using errcode = 'P0002';
  end if;

  if cardinality(v_tsizes) > 60 or exists (select 1 from unnest(v_tsizes) s where char_length(s) > 20) then
    raise exception 'Up to 60 sizes, each up to 20 characters' using errcode = '22023';
  end if;

  if v_trade is null then
    if v_tname = '' then
      raise exception 'Choose a category or type a new one' using errcode = '22023';
    elsif char_length(v_tname) > 80 then
      raise exception 'Category names can be up to 80 characters' using errcode = '22023';
    end if;
    select id into v_trade from public.trades where lower(name) = lower(v_tname);
    if v_trade is null then
      if cardinality(v_tsizes) = 0 then
        raise exception 'Enter the sizes this category comes in' using errcode = '22023';
      end if;
      insert into public.trades (name, sizes) values (v_tname, v_tsizes) returning id into v_trade;
    end if;
  elsif not exists (select 1 from public.trades where id = v_trade) then
    raise exception 'Category not found' using errcode = 'P0002';
  end if;

  -- An older category with no sizes gets the ones typed now.
  if cardinality(v_tsizes) > 0 then
    update public.trades set sizes = v_tsizes where id = v_trade and cardinality(sizes) = 0;
  end if;

  if char_length(v_name) not between 1 and 120 then
    raise exception 'Enter a product name (up to 120 characters)' using errcode = '22023';
  end if;
  if p_mrp is null or p_mrp <= 0 or p_mrp >= 10000000 then
    raise exception 'Enter the MRP' using errcode = '22023';
  end if;
  if char_length(coalesce(v_desc, '')) > 2000 then
    raise exception 'Descriptions can be up to 2000 characters' using errcode = '22023';
  end if;
  if p_pack_of is null or p_pack_of not between 1 and 999 then
    raise exception 'Pack of must be a whole number from 1 to 999' using errcode = '22023';
  end if;
  if cardinality(v_sizes) = 0 then
    raise exception 'Choose at least one size' using errcode = '22023';
  end if;
  if cardinality(v_sizes) > 30 or exists (select 1 from unnest(v_sizes) s where char_length(s) > 20) then
    raise exception 'Up to 30 sizes, each up to 20 characters' using errcode = '22023';
  end if;
  if cardinality(v_colours) > 30 or exists (select 1 from unnest(v_colours) c where char_length(c) > 40) then
    raise exception 'Up to 30 colours, each up to 40 characters' using errcode = '22023';
  end if;
  if cardinality(v_images) = 0 then
    raise exception 'Add a photo of the product' using errcode = '22023';
  end if;
  if cardinality(v_images) > 8 then
    raise exception 'Up to 8 images per product' using errcode = '22023';
  end if;
  if exists (
    select 1 from unnest(v_images) u
    where not (u ~ '^https?://[^\s<>"'']+$' and char_length(u) <= 1000)
      and u !~ '^[A-Za-z0-9_-]+/[A-Za-z0-9_.-]+$'
  ) then
    raise exception 'Every image must be a web address starting with http:// or https://' using errcode = '22023';
  end if;
  if exists (
    select 1 from public.products
    where company_id = p_company_id and trade_id = v_trade and lower(name) = lower(v_name)
      and id is distinct from p_id
  ) then
    raise exception '“%” already exists in this category for this company', v_name using errcode = '23505';
  end if;

  if p_id is null then
    insert into public.products (company_id, trade_id, name, mrp, description, colours, sizes, image_paths, pack_of, is_active)
    values (p_company_id, v_trade, v_name, p_mrp, v_desc, v_colours, v_sizes, v_images, p_pack_of, coalesce(p_is_active, true))
    returning * into v;
  else
    update public.products set
      company_id = p_company_id, trade_id = v_trade, name = v_name, mrp = p_mrp, description = v_desc,
      colours = v_colours, sizes = v_sizes, image_paths = v_images, pack_of = p_pack_of,
      is_active = coalesce(p_is_active, is_active)
    where id = p_id
    returning * into v;
    if not found then
      raise exception 'Product not found' using errcode = 'P0002';
    end if;
  end if;

  if exists (
    select 1 from public.product_packs k
    where k.product_id = v.id and jsonb_array_length(k.composition) = 1 and k.pieces <> p_pack_of
      and (exists (select 1 from public.stock_levels s where s.pack_id = k.id and s.on_shelf > 0)
        or exists (select 1 from public.supply_lines s join public.orders o on o.id = s.order_id
                   where s.pack_id = k.id and o.status = 'placed' and s.tracked and s.set_aside + s.pending > 0)
        or exists (select 1 from public.pending_entries e where e.pack_id = k.id and e.status = 'open'))
  ) then
    raise exception '“Pack of” can’t change while this product has stock or unfinished orders. Add it as a new product instead.' using errcode = 'P0001';
  end if;

  -- A size that goes is switched off, not deleted, so its stock and history stay with it.
  for i in 1 .. cardinality(v_sizes) loop
    v_pack := (
      select k.id from public.product_packs k left join public.stock_levels s on s.pack_id = k.id
      where k.product_id = v.id and jsonb_array_length(k.composition) = 1 and (k.composition -> 0 ->> 'size') = v_sizes[i]
      order by s.pack_id is null, k.created_at, k.id limit 1);
    if v_pack is null then
      insert into public.product_packs (product_id, label, composition, sort_order)
      values (v.id, v_sizes[i], jsonb_build_array(jsonb_build_object('size', v_sizes[i], 'qty', p_pack_of)), i)
      returning id into v_pack;
    else
      update public.product_packs set
        label = v_sizes[i], composition = jsonb_build_array(jsonb_build_object('size', v_sizes[i], 'qty', p_pack_of)),
        is_active = true, sort_order = i
      where id = v_pack;
    end if;
    v_kept := v_kept || v_pack;
  end loop;
  update public.product_packs set is_active = false where product_id = v.id and is_active and id <> all (v_kept);

  v.price_per_piece := null;  -- never hand a rate back to the browser
  return v;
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
  perform public._stock_lock();

  select coalesce(array_agg(logo_path) filter (where logo_path is not null), '{}') into v_logos from public.companies;
  select coalesce(array_agg(i), '{}') into v_images from public.products p, unnest(p.image_paths) i;

  delete from public.notifications where true;
  delete from public.pending_entries where true;
  delete from public.supply_lines where true;
  delete from public.dispatches where true;
  delete from public.order_items where true;
  delete from public.orders where true;
  delete from public.stock_moves where true;
  delete from public.stock_levels where true;
  delete from public.announcements where true;
  delete from public.products where true;
  delete from public.companies where true;
  delete from public.trades where true;

  return jsonb_build_object('logos', to_jsonb(v_logos), 'images', to_jsonb(v_images));
end $$;

-- ---------- audit ----------

-- Deleted orders and changed lines are kept in the audit log too.
drop trigger if exists audit_orders on public.orders;
create trigger audit_orders after insert or update or delete on public.orders for each row execute function public.audit_row();
drop trigger if exists audit_order_items on public.order_items;
create trigger audit_order_items after update or delete on public.order_items for each row execute function public.audit_row();
drop trigger if exists audit_pending_entries on public.pending_entries;
create trigger audit_pending_entries after insert or update or delete on public.pending_entries for each row execute function public.audit_row();

-- ---------- who can call what ----------

do $$
declare f record;
begin
  -- Everything starting with an underscore is for the database itself.
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like '\_%' loop
    execute format('revoke execute on function %s from public, anon, authenticated', f.sig);
  end loop;
  for f in
    select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = any (array[
      'stock_count','stock_change','stock_set_low','stock_glance','admin_send_ready','admin_close_rest','admin_correct_dispatch',
      'admin_set_aside','admin_move_aside','admin_reopen_order','admin_create_order','admin_edit_order','admin_set_pending',
      'pending_entry_save','pending_entry_close','pending_entries_to_order','pending_set_total',
      'create_order','set_order_status','admin_delete_order','admin_clear_catalogue_and_orders','save_product'])
  loop
    execute format('revoke execute on function %s from public, anon', f.sig);
    execute format('grant execute on function %s to authenticated', f.sig);
  end loop;
end $$;
revoke execute on function public.guard_product_delete() from public, anon, authenticated;

-- ######## 20261230000100_popularity_artwork_edits.sql ########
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

select 'Update finished' as result,
  (select count(*) from public.profiles) as people,
  (select count(*) from public.products) as products,
  (select count(*) from public.orders) as orders;
