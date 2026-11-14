-- =====================================================================
-- Scheduled updates.
--
--   * announcements.publish_at: when retailers first see the update.
--     Defaults to now; an admin can pick a later time. Automatic posts
--     (new company / new product) always go out at once.
--   * retailers only read updates whose time has come; admins see all of
--     them, scheduled ones included, and can delete any of them.
-- Safe to run more than once. Needs 20261112000000_delete_data.sql first.
-- =====================================================================

alter table public.announcements add column if not exists publish_at timestamptz not null default now();
update public.announcements set publish_at = created_at where publish_at > created_at and kind <> 'announcement';
create index if not exists announcements_publish on public.announcements (publish_at desc);

-- A time in the past (or missing) just means "now"; nothing is scheduled more than a year ahead.
create or replace function public.announcements_publish_at()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.kind <> 'announcement' or new.publish_at is null or new.publish_at < now() then
    new.publish_at := now();
  elsif new.publish_at > now() + interval '366 days' then
    raise exception 'Updates can be scheduled up to a year ahead' using errcode = '22023';
  end if;
  return new;
end $$;

drop trigger if exists announcements_publish_at on public.announcements;
create trigger announcements_publish_at before insert on public.announcements
  for each row execute function public.announcements_publish_at();

drop policy if exists "active users read announcements" on public.announcements;
create policy "active users read announcements" on public.announcements
  for select to authenticated using (
    public.is_admin() or (
      public.is_active_user()
      and publish_at <= now()
      and (company_id is null or exists (select 1 from public.companies c where c.id = company_id))
      and (product_id is null or exists (select 1 from public.products p where p.id = product_id))
    )
  );

grant insert (title, body, publish_at) on public.announcements to authenticated;
