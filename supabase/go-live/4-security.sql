-- Paste all of this into the Supabase SQL editor and press Run. Safe to run more than once.
-- Same as supabase/migrations/20261231000000_security_hardening.sql, plus a check at the end.

-- =====================================================================
-- Security: closes what the December 2026 check found.
--
--   * apply_admin_invite() is a helper for the sign-up functions. No
--     browser can call it any more.
--   * announcements keeps only the rights the app uses. Signed-out
--     visitors have none.
--   * One shop can place at most 30 orders in 10 minutes.
--   * Hidden characters are removed from everything people type: control
--     codes, text-direction tricks and invisible "tag" letters. They can
--     disguise a name, or hide instructions from a person while a program
--     (an AI assistant reading an exported list, say) still sees them.
--     Letters of Indian languages and emoji are left alone.
-- Safe to run more than once. Needs 20261230000100_popularity_artwork_edits.sql.
-- =====================================================================

do $$
begin
  if to_regclass('public.cart_adds') is null then
    raise exception 'Run 20261230000100_popularity_artwork_edits.sql first, then run this file again.';
  end if;
end $$;

-- ---------- rights ----------

revoke execute on function public.apply_admin_invite(uuid) from public, anon, authenticated;
revoke execute on function public.sort_sizes(text[]), public.clean_list(text[]) from public, anon;
revoke execute on function public.announcements_publish_at(), public.trades_tidy_sizes() from public, anon, authenticated;
grant execute on function public.sort_sizes(text[]), public.clean_list(text[]) to authenticated;

revoke all on public.announcements from public, anon, authenticated;
revoke insert (id, kind, title, body, company_id, trade_id, product_id, created_by, created_at, publish_at),
       update (id, kind, title, body, company_id, trade_id, product_id, created_by, created_at, publish_at)
  on public.announcements from anon, authenticated;
grant select, delete on public.announcements to authenticated;
grant insert (title, body, publish_at), update (title, body, publish_at) on public.announcements to authenticated;

-- ---------- too many orders ----------

create or replace function public.limit_orders()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  -- Only when a shop orders for itself; the office can enter as many as it needs.
  if new.retailer_id = auth.uid() and (
    select count(*) from public.orders where retailer_id = new.retailer_id and created_at > now() - interval '10 minutes'
  ) >= 30 then
    raise exception 'That is a lot of orders in a few minutes. Please wait a little, or call the office.' using errcode = 'P0001';
  end if;
  return new;
end $$;
revoke execute on function public.limit_orders() from public, anon, authenticated;
drop trigger if exists orders_limit on public.orders;
create trigger orders_limit before insert on public.orders for each row execute function public.limit_orders();

-- ---------- hidden characters ----------

create or replace function public.visible_text(p text)
returns text language sql immutable set search_path = '' as $$
  select regexp_replace(p,
    -- control codes except tab and new line, zero-width space and marks, direction overrides, byte-order mark, tag letters
    E'[\\x01-\\x08\\x0B\\x0C\\x0E-\\x1F\\x7F-\\x9F\\u200B\\u200E\\u200F\\u202A-\\u202E\\u2060-\\u2064\\u2066-\\u206F\\uFEFF\\U000E0000-\\U000E007F]', '', 'g')
$$;
revoke execute on function public.visible_text(text) from public, anon, authenticated;

/* Cleans the columns named in the trigger. */
create or replace function public.keep_text_visible()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_row   jsonb := to_jsonb(new);
  v_clean jsonb := '{}';
  c       text;
begin
  foreach c in array tg_argv loop
    if v_row ->> c is not null and public.visible_text(v_row ->> c) <> v_row ->> c then
      v_clean := v_clean || jsonb_build_object(c, public.visible_text(v_row ->> c));
    end if;
  end loop;
  if v_clean <> '{}' then
    new := jsonb_populate_record(new, v_clean);
  end if;
  return new;
end $$;
revoke execute on function public.keep_text_visible() from public, anon, authenticated;

-- "a_" so it runs before the triggers that check or copy these texts.
do $$
declare t record;
begin
  for t in select * from (values
    ('profiles',        array['full_name', 'shop_name', 'area', 'city', 'state']),
    ('orders',          array['note', 'cancel_reason', 'retailer_name', 'shop_name', 'city']),
    ('companies',       array['name']),
    ('trades',          array['name']),
    ('products',        array['name', 'sku', 'description']),
    ('announcements',   array['title', 'body']),
    ('pending_entries', array['shop_name', 'note']),
    ('supply_lines',    array['note'])
  ) v(tab, cols) loop
    execute format('drop trigger if exists a_visible_text on public.%I', t.tab);
    execute format('create trigger a_visible_text before insert or update on public.%I for each row execute function public.keep_text_visible(%s)',
      t.tab, (select string_agg(quote_literal(c), ', ') from unnest(t.cols) c));
  end loop;
end $$;

-- Anything hidden that is already there.
update public.profiles set full_name = full_name where public.visible_text(concat(full_name, shop_name, area, city, state)) <> concat(full_name, shop_name, area, city, state);
update public.orders set note = note where public.visible_text(concat(note, cancel_reason, retailer_name, shop_name, city)) <> concat(note, cancel_reason, retailer_name, shop_name, city);

-- Every line of the answer should say true.
select
  not has_function_privilege('authenticated', 'public.apply_admin_invite(uuid)', 'execute') as invite_helper_closed,
  not has_table_privilege('anon', 'public.announcements', 'select, insert, update, delete, truncate') as visitors_locked_out,
  has_table_privilege('authenticated', 'public.announcements', 'select') as shops_can_read_updates,
  exists (select 1 from pg_trigger where tgname = 'orders_limit') as order_limit_on,
  (select count(*) from pg_trigger where tgname = 'a_visible_text') = 8 as hidden_characters_removed;
