-- QUERY 1 of 3: backup. Copies every table into a separate, private schema.
-- Changes nothing in your existing tables. Runs once; a second run is refused.
do $$
declare t record;
begin
  if to_regclass('public.stock_levels') is not null then
    raise exception 'The update has already been run, so a backup now would not be a copy from before it.';
  end if;
  create schema backup_before_stock;
  revoke all on schema backup_before_stock from public, anon, authenticated;
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('create table backup_before_stock.%I as table public.%I', t.tablename, t.tablename);
    execute format('revoke all on backup_before_stock.%I from public, anon, authenticated', t.tablename);
    execute format('alter table backup_before_stock.%I enable row level security', t.tablename);
  end loop;
end $$;

select 'Backup made' as result,
  (select count(*) from backup_before_stock.profiles) as people,
  (select count(*) from backup_before_stock.products) as products,
  (select count(*) from backup_before_stock.orders) as orders;
