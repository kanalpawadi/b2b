-- =====================================================================
-- Categories start clean, keep their sizes in increasing order, and
-- every new product needs a photo.
--
--   * sort_sizes(): letter sizes (XS … 6XL) first, then numbers (80, 85,
--     90 cm …) from small to large, then anything else (Free Size).
--   * trades.sizes is always cleaned and sorted on save (trigger), and a
--     category must have at least one size.
--   * save_product(): a product's sizes no longer get copied back into
--     its category, so a size deleted from a category stays deleted. The
--     category's sizes are only set when the category is created (or
--     when an older one has none). At least one image is required.
--   * every category that no product uses is deleted. See the bottom of
--     this file to also clear categories that still have products.
-- Safe to run more than once. Needs 20261110000000_admins_add_admins.sql first.
-- =====================================================================

create or replace function public.sort_sizes(p_sizes text[])
returns text[] language sql immutable set search_path = '' as $$
  select coalesce(array_agg(s order by grp, num, ord, lower(s)), '{}')
  from (
    select s,
      case when k ~ '^(XXXS|XXS|XS|S|M|L|XL|XXL|XXXL|[2-6]XL)$' then 0
           when k ~ '^[0-9]+(\.[0-9]+)?' then 1
           else 2 end as grp,
      case when k ~ '^[0-9]+(\.[0-9]+)?' then substring(k from '^[0-9]+(?:\.[0-9]+)?')::numeric end as num,
      array_position(array['XXXS','XXS','XS','S','M','L','XL','XXL','XXXL','4XL','5XL','6XL'],
        case k when '2XL' then 'XXL' when '3XL' then 'XXXL' else k end) as ord
    from (
      select s, upper(regexp_replace(btrim(s), '\s+', '', 'g')) as k
      from unnest(public.clean_list(p_sizes)) s
    ) a
  ) b;
$$;

create or replace function public.trades_tidy_sizes()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.sizes := public.sort_sizes(new.sizes);
  if exists (select 1 from unnest(new.sizes) s where char_length(s) > 20) then
    raise exception 'Sizes can be up to 20 characters' using errcode = '22023';
  end if;
  return new;
end $$;

drop trigger if exists trades_tidy_sizes on public.trades;
create trigger trades_tidy_sizes before insert or update of sizes on public.trades
  for each row execute function public.trades_tidy_sizes();

-- Clear every category no product uses (re-sorts the rest on the way).
delete from public.trades t where not exists (select 1 from public.products p where p.trade_id = t.id);
update public.trades set sizes = sizes;

alter table public.trades drop constraint if exists trades_sizes_count;
alter table public.trades add constraint trades_sizes_count
  check (cardinality(sizes) between 1 and 60) not valid;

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
begin
  if not public.is_admin() then
    raise exception 'Only admins can manage products' using errcode = '42501';
  end if;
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

  delete from public.product_packs pk
  where pk.product_id = v.id
    and (jsonb_array_length(pk.composition) <> 1 or not ((pk.composition -> 0 ->> 'size') = any (v_sizes)));
  delete from public.product_packs pk
  using public.product_packs keep
  where pk.product_id = v.id and keep.product_id = v.id
    and (pk.composition -> 0 ->> 'size') = (keep.composition -> 0 ->> 'size')
    and (keep.created_at, keep.id) < (pk.created_at, pk.id);

  for i in 1 .. cardinality(v_sizes) loop
    update public.product_packs set
      label = v_sizes[i],
      composition = jsonb_build_array(jsonb_build_object('size', v_sizes[i], 'qty', p_pack_of)),
      is_active = true,
      sort_order = i
    where product_id = v.id and (composition -> 0 ->> 'size') = v_sizes[i];
    if not found then
      insert into public.product_packs (product_id, label, composition, sort_order)
      values (v.id, v_sizes[i], jsonb_build_array(jsonb_build_object('size', v_sizes[i], 'qty', p_pack_of)), i);
    end if;
  end loop;

  v.price_per_piece := null;  -- never hand a rate back to the browser
  return v;
end $$;

-- ---------------------------------------------------------------------
-- OPTIONAL — a full reset of the catalogue. Categories that still have
-- products are kept above. To clear those too, the products in them have
-- to go first. Past orders keep their own copy of every line, so order
-- history is unaffected; the products disappear from the catalogue.
-- Uncomment and run only if that is what you want:
--
-- delete from public.products;
-- delete from public.trades;
-- ---------------------------------------------------------------------
