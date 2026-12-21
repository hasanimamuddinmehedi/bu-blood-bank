alter table public.profiles
  drop constraint profiles_role_check,
  add constraint profiles_role_check
    check (role in ('member', 'moderator', 'admin', 'super_admin'));

create or replace function public.current_user_is_super_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles profile
    join auth.users auth_user on auth_user.id = profile.id
    where profile.id = (select auth.uid())
      and profile.role = 'super_admin'
      and auth_user.email_confirmed_at is not null
  );
$$;

create or replace function public.current_user_is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.current_user_is_super_admin()
    or (
      coalesce(public.current_user_role() = 'admin', false)
      and coalesce(public.current_user_membership_status() = 'approved', false)
      and public.current_auth_user_is_verified()
    );
$$;

create or replace function public.current_user_is_approved_member()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.current_user_is_super_admin()
    or (
      coalesce(public.current_user_membership_status() = 'approved', false)
      and public.current_auth_user_is_verified()
    );
$$;

create or replace function public.admin_update_member_access(
  target_user_id uuid,
  next_role text,
  next_membership_status text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_current_role text;
begin
  if not public.current_user_is_admin() then
    raise exception 'Administrator permission is required.';
  end if;

  if target_user_id = (select auth.uid()) then
    raise exception 'Administrators cannot change their own access.';
  end if;

  if next_role not in ('member', 'moderator', 'admin') then
    raise exception 'Invalid role. Super Admin can only be assigned by the platform-owner bootstrap.';
  end if;

  if next_membership_status not in ('pending', 'approved', 'rejected', 'suspended') then
    raise exception 'Invalid membership status.';
  end if;

  select role into target_current_role
  from public.profiles
  where id = target_user_id
  for update;
  if not found then
    raise exception 'Member profile was not found.';
  end if;
  if target_current_role = 'super_admin' then
    raise exception 'The platform-owner account cannot be modified.';
  end if;

  update public.profiles
  set role = next_role,
      membership_status = next_membership_status
  where id = target_user_id;

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
  values (
    (select auth.uid()),
    'member_access_updated',
    'profile',
    target_user_id,
    jsonb_build_object('role', next_role, 'membership_status', next_membership_status)
  );
end;
$$;

revoke all on function public.current_user_is_super_admin() from public, anon;
grant execute on function public.current_user_is_super_admin() to authenticated;

do $$
declare
  owner_user_id uuid;
  owner_email_verified boolean;
  matching_auth_accounts integer;
  matching_profiles integer;
begin
  select count(*) into matching_auth_accounts
  from auth.users
  where lower(email) = lower('hasanimamuddinmehedi@gmail.com');

  if matching_auth_accounts = 0 then
    raise exception 'Super Admin bootstrap failed: create and verify hasanimamuddinmehedi@gmail.com in Supabase Auth first.';
  end if;
  if matching_auth_accounts <> 1 then
    raise exception 'Super Admin bootstrap failed: expected exactly one matching Supabase Auth account.';
  end if;

  select id, email_confirmed_at is not null
    into owner_user_id, owner_email_verified
  from auth.users
  where lower(email) = lower('hasanimamuddinmehedi@gmail.com');

  if not owner_email_verified then
    raise exception 'Super Admin bootstrap failed: verify the existing Supabase Auth account before applying this migration.';
  end if;

  select count(*) into matching_profiles
  from public.profiles
  where id = owner_user_id
    and lower(email) = lower('hasanimamuddinmehedi@gmail.com');

  if matching_profiles <> 1 then
    raise exception 'Super Admin bootstrap failed: expected one existing profile linked to the verified Auth account.';
  end if;

  update public.profiles
  set role = 'super_admin',
      membership_status = 'approved'
  where id = owner_user_id;
end;
$$;
