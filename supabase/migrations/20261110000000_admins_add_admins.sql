-- =====================================================================
-- Every admin can give admin access, like the super admin.
--
--   * invite_admin(email), the invite list and cancelling invites: any
--     active admin (was: super admin only).
--   * approving or declining a pending admin request: any active admin.
--   * admin requests notify every active admin, not just the owner.
--   * pausing, restoring and deleting an existing admin stay with the
--     super admin, and nobody can touch the super admin's own account.
-- Safe to run more than once. Needs 20261108000000_super_admin.sql first.
-- =====================================================================

drop policy if exists "owner reads invites" on public.admin_invites;
drop policy if exists "admins read invites" on public.admin_invites;
create policy "admins read invites" on public.admin_invites
  for select to authenticated using (public.is_admin());
drop policy if exists "owner cancels invites" on public.admin_invites;
drop policy if exists "admins cancel invites" on public.admin_invites;
create policy "admins cancel invites" on public.admin_invites
  for delete to authenticated using (public.is_admin());

-- Same rules as before, except a plain admin may settle a *pending* admin request.
create or replace function public.protect_profile()
returns trigger language plpgsql set search_path = '' as $$
begin
  if current_user not in ('authenticated', 'anon') then
    return new;
  end if;

  if new.id <> old.id or new.role <> old.role or new.is_owner <> old.is_owner
     or new.phone is distinct from old.phone
     or new.verified_at is distinct from old.verified_at
     or new.created_at <> old.created_at
     or new.approved_by is distinct from old.approved_by then
    raise exception 'These account fields cannot be changed' using errcode = '42501';
  end if;

  if new.status <> old.status then
    if old.id = auth.uid() then
      raise exception 'You cannot change your own account status' using errcode = '42501';
    elsif not public.is_admin() then
      raise exception 'Only admins can change account status' using errcode = '42501';
    elsif old.is_owner then
      raise exception 'The owner account cannot be blocked' using errcode = '42501';
    elsif old.role = 'admin' and old.status <> 'pending' and not public.is_owner() then
      raise exception 'Only the super admin can pause or restore admins' using errcode = '42501';
    elsif old.verified_at is null then
      raise exception 'This account has not finished signing up' using errcode = '42501';
    end if;
    if old.status = 'pending' and new.status = 'active' then
      new.approved_by := auth.uid();
    end if;
  end if;
  return new;
end $$;

create or replace function public.invite_admin(p_email text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_email text := lower(btrim(coalesce(p_email, '')));
  target  public.profiles;
  known   boolean;
begin
  if not public.is_admin() then
    raise exception 'Only admins can add admins' using errcode = '42501';
  end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'Enter a valid email address' using errcode = '22023';
  end if;

  select * into target from public.profiles where lower(email) = v_email;
  known := found;
  if known then
    if target.role = 'admin' and target.status = 'active' then
      raise exception '% is already an admin', v_email using errcode = 'P0001';
    elsif target.role = 'admin' and target.status = 'pending' then
      update public.profiles set status = 'active', approved_by = auth.uid() where id = target.id;
      return 'approved';
    elsif target.role = 'admin' then
      raise exception 'That admin is paused. Only the super admin can restore them.' using errcode = 'P0001';
    elsif target.shop_name is not null or exists (select 1 from public.orders where retailer_id = target.id) then
      raise exception '% is a retailer account with a shop. Ask them to use a different email for admin work.', v_email using errcode = 'P0001';
    end if;
  end if;

  insert into public.admin_invites (email, invited_by) values (v_email, auth.uid())
  on conflict (email) do update set invited_by = excluded.invited_by, created_at = now();

  if known and target.verified_at is not null and public.apply_admin_invite(target.id) then
    return 'promoted';
  end if;
  return 'invited';
end $$;

-- Admin requests go to every active admin now that any of them can approve.
create or replace function public.activate_profile(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v public.profiles;
  has_owner boolean;
begin
  perform pg_advisory_xact_lock(hashtext('msc.activate_profile'));

  select * into v from public.profiles where id = p_id for update;
  if not found or v.verified_at is not null then
    return;
  end if;

  if v.role = 'retailer' then
    update public.profiles set verified_at = now(), status = 'active' where id = p_id;
    perform public.apply_admin_invite(p_id);
    return;
  end if;

  select exists (select 1 from public.profiles where is_owner) into has_owner;
  if not has_owner then
    update public.profiles set verified_at = now(), status = 'active', is_owner = true where id = p_id;
  else
    update public.profiles set verified_at = now(), status = 'pending' where id = p_id;
    perform public.notify_admins('admin_request', 'Admin access requested', v.full_name || ' is waiting for approval.');
  end if;
end $$;

create or replace function public.request_admin_access()
returns public.account_status language plpgsql security definer set search_path = '' as $$
declare
  me public.profiles;
  has_owner boolean;
begin
  perform pg_advisory_xact_lock(hashtext('msc.activate_profile'));

  select * into me from public.profiles where id = auth.uid() for update;
  if not found or me.verified_at is null then
    raise exception 'Sign in first' using errcode = '42501';
  end if;
  if me.role = 'admin' then
    return me.status;
  end if;
  if me.status = 'blocked' then
    raise exception 'This account is paused' using errcode = '42501';
  end if;
  if me.shop_name is not null or exists (select 1 from public.orders where retailer_id = me.id) then
    raise exception 'This account is already a retailer account. Use a different email for staff access.'
      using errcode = 'P0001';
  end if;

  if public.apply_admin_invite(me.id) then
    return 'active';
  end if;

  select exists (select 1 from public.profiles where is_owner) into has_owner;
  if not has_owner then
    update public.profiles set role = 'admin', status = 'active', is_owner = true where id = me.id;
    return 'active';
  end if;

  update public.profiles set role = 'admin', status = 'pending' where id = me.id;
  perform public.notify_admins('admin_request', 'Admin access requested',
    me.full_name || coalesce(' (' || me.email || ')', '') || ' is waiting for approval.');
  return 'pending';
end $$;
