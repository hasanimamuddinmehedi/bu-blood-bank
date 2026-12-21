create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text not null check (char_length(btrim(full_name)) between 2 and 120),
  student_id text,
  email text not null unique,
  phone text not null check (char_length(btrim(phone)) between 5 and 32),
  department text not null check (char_length(btrim(department)) between 2 and 120),
  program text not null check (char_length(btrim(program)) between 2 and 120),
  batch text,
  semester text,
  member_type text not null default 'student'
    check (member_type in ('student', 'faculty', 'staff', 'alumni')),
  avatar_url text,
  bio text check (bio is null or char_length(bio) <= 1000),
  role text not null default 'member'
    check (role in ('member', 'moderator', 'admin')),
  membership_status text not null default 'pending'
    check (membership_status in ('pending', 'approved', 'rejected', 'suspended')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (member_type <> 'student' or nullif(btrim(student_id), '') is not null)
);

create unique index profiles_student_id_unique
  on public.profiles (student_id)
  where student_id is not null;
create index profiles_membership_status_idx
  on public.profiles (membership_status);
create index profiles_department_idx
  on public.profiles (department);

create table public.donor_profiles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references public.profiles (id) on delete cascade,
  blood_group text not null
    check (blood_group in ('A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-')),
  last_donation_date date,
  availability_status text not null default 'unavailable'
    check (availability_status in ('available', 'unavailable')),
  eligibility_status text not null default 'unknown'
    check (eligibility_status in ('unknown', 'eligible', 'deferred')),
  preferred_contact_method text not null default 'platform'
    check (preferred_contact_method in ('platform', 'email', 'phone')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index donor_profiles_group_availability_idx
  on public.donor_profiles (blood_group, availability_status);

create table public.donation_records (
  id uuid primary key default gen_random_uuid(),
  donor_id uuid not null references public.donor_profiles (id) on delete cascade,
  donation_date date not null check (donation_date <= current_date),
  donation_location text not null
    check (char_length(btrim(donation_location)) between 2 and 200),
  donation_type text not null
    check (char_length(btrim(donation_type)) between 2 and 80),
  proof_image_url text not null,
  verification_status text not null default 'pending'
    check (verification_status in ('pending', 'approved', 'rejected')),
  verified_by uuid references public.profiles (id) on delete set null,
  verification_date timestamptz,
  admin_note text check (admin_note is null or char_length(admin_note) <= 2000),
  created_at timestamptz not null default now(),
  check (
    (verification_status = 'pending' and verified_by is null and verification_date is null)
    or (verification_status <> 'pending' and verification_date is not null)
  )
);
create index donation_records_donor_date_idx
  on public.donation_records (donor_id, donation_date desc);
create index donation_records_verification_idx
  on public.donation_records (verification_status, created_at desc);

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 160),
  message text not null check (char_length(btrim(message)) between 1 and 2000),
  notification_type text not null
    check (notification_type in ('membership', 'donation', 'request', 'campaign', 'system')),
  is_read boolean not null default false,
  related_record_id uuid,
  created_at timestamptz not null default now()
);
create index notifications_user_unread_idx
  on public.notifications (user_id, is_read, created_at desc);

create table public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references public.profiles (id) on delete set null,
  action text not null check (char_length(btrim(action)) between 1 and 120),
  entity_type text not null check (char_length(btrim(entity_type)) between 1 and 80),
  entity_id uuid,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index audit_logs_entity_idx
  on public.audit_logs (entity_type, entity_id, created_at desc);
create index audit_logs_actor_idx
  on public.audit_logs (actor_id, created_at desc);

create function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger profiles_set_updated_at
before update on public.profiles
for each row execute function public.set_updated_at();

create trigger donor_profiles_set_updated_at
before update on public.donor_profiles
for each row execute function public.set_updated_at();

create function public.current_auth_user_is_verified()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from auth.users as auth_user
    where auth_user.id = (select auth.uid())
      and auth_user.email_confirmed_at is not null
  );
$$;

create function public.current_user_role()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select profile.role
  from public.profiles as profile
  where profile.id = (select auth.uid());
$$;

create function public.current_user_membership_status()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select profile.membership_status
  from public.profiles as profile
  where profile.id = (select auth.uid());
$$;

create function public.current_user_is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(public.current_user_role() = 'admin', false)
  and coalesce(public.current_user_membership_status() = 'approved', false)
  and public.current_auth_user_is_verified();
$$;

create function public.current_user_is_approved_member()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(public.current_user_membership_status() = 'approved', false)
    and public.current_auth_user_is_verified();
$$;

create function public.create_profile_for_auth_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  metadata jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  member_type_value text := coalesce(nullif(btrim(metadata ->> 'member_type'), ''), 'student');
begin
  insert into public.profiles (
    id,
    full_name,
    student_id,
    email,
    phone,
    department,
    program,
    batch,
    semester,
    member_type,
    role,
    membership_status
  )
  values (
    new.id,
    nullif(btrim(metadata ->> 'full_name'), ''),
    nullif(btrim(metadata ->> 'student_id'), ''),
    lower(new.email),
    nullif(btrim(metadata ->> 'phone'), ''),
    nullif(btrim(metadata ->> 'department'), ''),
    nullif(btrim(metadata ->> 'program'), ''),
    nullif(btrim(metadata ->> 'batch'), ''),
    nullif(btrim(metadata ->> 'semester'), ''),
    member_type_value,
    'member',
    'pending'
  );

  insert into public.donor_profiles (user_id, blood_group)
  values (
    new.id,
    coalesce(nullif(btrim(metadata ->> 'blood_group'), ''), '')
  );

  return new;
end;
$$;

create trigger auth_user_create_profile
after insert on auth.users
for each row execute function public.create_profile_for_auth_user();

create function public.sync_profile_email_from_auth_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.email is distinct from old.email then
    update public.profiles
    set email = lower(new.email)
    where id = new.id;
  end if;
  return new;
end;
$$;

create trigger auth_user_sync_profile_email
after update of email on auth.users
for each row execute function public.sync_profile_email_from_auth_user();

create function public.complete_my_registration()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  auth_user auth.users%rowtype;
  metadata jsonb;
begin
  if (select auth.uid()) is null or not public.current_auth_user_is_verified() then
    raise exception 'A verified signed-in account is required.';
  end if;

  select *
  into auth_user
  from auth.users
  where id = (select auth.uid());

  if auth_user.id is null or auth_user.email is null then
    raise exception 'Registration metadata is unavailable.';
  end if;

  metadata := coalesce(auth_user.raw_user_meta_data, '{}'::jsonb);

  insert into public.profiles (
    id, full_name, student_id, email, phone, department, program, batch,
    semester, member_type, role, membership_status
  )
  values (
    auth_user.id,
    nullif(btrim(metadata ->> 'full_name'), ''),
    nullif(btrim(metadata ->> 'student_id'), ''),
    lower(auth_user.email),
    nullif(btrim(metadata ->> 'phone'), ''),
    nullif(btrim(metadata ->> 'department'), ''),
    nullif(btrim(metadata ->> 'program'), ''),
    nullif(btrim(metadata ->> 'batch'), ''),
    nullif(btrim(metadata ->> 'semester'), ''),
    coalesce(nullif(btrim(metadata ->> 'member_type'), ''), 'student'),
    'member',
    'pending'
  )
  on conflict (id) do nothing;

  insert into public.donor_profiles (user_id, blood_group)
  values (
    auth_user.id,
    coalesce(nullif(btrim(metadata ->> 'blood_group'), ''), '')
  )
  on conflict (user_id) do nothing;
end;
$$;

create function public.admin_update_member_access(
  target_user_id uuid,
  next_role text,
  next_membership_status text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.current_user_is_admin() then
    raise exception 'Administrator permission is required.';
  end if;

  if target_user_id = (select auth.uid()) then
    raise exception 'Administrators cannot change their own access.';
  end if;

  if next_role not in ('member', 'moderator', 'admin') then
    raise exception 'Invalid role.';
  end if;

  if next_membership_status not in ('pending', 'approved', 'rejected', 'suspended') then
    raise exception 'Invalid membership status.';
  end if;

  update public.profiles
  set role = next_role,
      membership_status = next_membership_status
  where id = target_user_id;

  if not found then
    raise exception 'Member profile was not found.';
  end if;
end;
$$;

create function public.admin_review_donation(
  target_donation_id uuid,
  next_status text,
  review_note text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.current_user_is_admin() then
    raise exception 'Administrator permission is required.';
  end if;

  if exists (
    select 1
    from public.donation_records as record
    join public.donor_profiles as donor on donor.id = record.donor_id
    where record.id = target_donation_id
      and donor.user_id = (select auth.uid())
  ) then
    raise exception 'Administrators cannot review their own donation records.';
  end if;

  if next_status not in ('approved', 'rejected') then
    raise exception 'Invalid donation verification status.';
  end if;

  update public.donation_records
  set verification_status = next_status,
      verified_by = (select auth.uid()),
      verification_date = now(),
      admin_note = nullif(btrim(review_note), '')
  where id = target_donation_id
    and verification_status = 'pending';

  if not found then
    raise exception 'Pending donation record was not found.';
  end if;
end;
$$;

create function public.admin_update_donor_eligibility(
  target_user_id uuid,
  next_eligibility_status text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.current_user_is_admin() then
    raise exception 'Administrator permission is required.';
  end if;

  if target_user_id = (select auth.uid()) then
    raise exception 'Administrators cannot change their own eligibility.';
  end if;

  if next_eligibility_status not in ('unknown', 'eligible', 'deferred') then
    raise exception 'Invalid eligibility status.';
  end if;

  update public.donor_profiles
  set eligibility_status = next_eligibility_status
  where user_id = target_user_id;

  if not found then
    raise exception 'Donor profile was not found.';
  end if;

  insert into public.audit_logs (
    actor_id, action, entity_type, entity_id, metadata
  )
  select
    (select auth.uid()),
    'donor_eligibility_updated',
    'donor_profile',
    donor.id,
    jsonb_build_object('eligibility_status', next_eligibility_status)
  from public.donor_profiles as donor
  where donor.user_id = target_user_id;
end;
$$;

create function public.apply_approved_donation_to_donor()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.verification_status = 'pending'
     and new.verification_status = 'approved' then
    update public.donor_profiles as donor
    set last_donation_date = greatest(
      coalesce(donor.last_donation_date, new.donation_date),
      new.donation_date
    )
    where donor.id = new.donor_id;
  end if;
  return new;
end;
$$;

create trigger donation_approval_updates_last_donation
after update of verification_status on public.donation_records
for each row execute function public.apply_approved_donation_to_donor();

create function public.write_member_access_audit_log()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.role is distinct from new.role
     or old.membership_status is distinct from new.membership_status then
    insert into public.audit_logs (
      actor_id, action, entity_type, entity_id, metadata
    )
    values (
      (select auth.uid()),
      'member_access_updated',
      'profile',
      new.id,
      jsonb_build_object(
        'old_role', old.role,
        'new_role', new.role,
        'old_membership_status', old.membership_status,
        'new_membership_status', new.membership_status
      )
    );
  end if;
  return new;
end;
$$;

create trigger profiles_audit_access_changes
after update of role, membership_status on public.profiles
for each row execute function public.write_member_access_audit_log();

create function public.write_donation_review_audit_log()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.verification_status is distinct from new.verification_status then
    insert into public.audit_logs (
      actor_id, action, entity_type, entity_id, metadata
    )
    values (
      new.verified_by,
      'donation_' || new.verification_status,
      'donation_record',
      new.id,
      jsonb_build_object('previous_status', old.verification_status)
    );
  end if;
  return new;
end;
$$;

create trigger donation_records_audit_reviews
after update of verification_status on public.donation_records
for each row execute function public.write_donation_review_audit_log();

create view public.member_directory
with (security_invoker = false)
as
select
  profile.id,
  profile.full_name,
  profile.department,
  profile.program,
  profile.avatar_url,
  donor.blood_group,
  donor.availability_status
from public.profiles as profile
join public.donor_profiles as donor on donor.user_id = profile.id
where profile.membership_status = 'approved'
  and donor.availability_status = 'available'
  and public.current_user_is_approved_member();

comment on view public.member_directory is
  'Approved, available donors only. Excludes contact details and medical eligibility.';

alter table public.profiles enable row level security;
alter table public.donor_profiles enable row level security;
alter table public.donation_records enable row level security;
alter table public.notifications enable row level security;
alter table public.audit_logs enable row level security;

create policy "profiles_select_self_or_admin"
on public.profiles for select to authenticated
using (
  public.current_auth_user_is_verified()
  and (id = (select auth.uid()) or public.current_user_is_admin())
);

create policy "profiles_update_self"
on public.profiles for update to authenticated
using (
  id = (select auth.uid())
  and public.current_auth_user_is_verified()
)
with check (
  id = (select auth.uid())
  and public.current_auth_user_is_verified()
  and role = (select public.current_user_role())
  and membership_status = (select public.current_user_membership_status())
);

create policy "donor_profiles_select_self_or_admin"
on public.donor_profiles for select to authenticated
using (
  public.current_auth_user_is_verified()
  and (
    public.current_user_is_admin()
    or (
      public.current_user_is_approved_member()
      and user_id = (select auth.uid())
    )
  )
);

create policy "donor_profiles_update_own_availability"
on public.donor_profiles for update to authenticated
using (
  user_id = (select auth.uid())
  and public.current_user_is_approved_member()
)
with check (
  user_id = (select auth.uid())
  and public.current_user_is_approved_member()
);

create policy "donation_records_select_own_or_admin"
on public.donation_records for select to authenticated
using (
  public.current_auth_user_is_verified()
  and (
    public.current_user_is_admin()
    or exists (
      select 1
      from public.donor_profiles as donor
      where donor.id = donor_id
        and donor.user_id = (select auth.uid())
        and public.current_user_is_approved_member()
    )
  )
);

create policy "donation_records_insert_pending_own"
on public.donation_records for insert to authenticated
with check (
  public.current_user_is_approved_member()
  and verification_status = 'pending'
  and verified_by is null
  and verification_date is null
  and exists (
    select 1
    from public.donor_profiles as donor
    where donor.id = donor_id
      and donor.user_id = (select auth.uid())
  )
  and proof_image_url like (select auth.uid()::text || '/%')
);

create policy "notifications_select_own_or_admin"
on public.notifications for select to authenticated
using (
  public.current_user_is_approved_member()
  and (user_id = (select auth.uid()) or public.current_user_is_admin())
);

create policy "notifications_mark_own_read"
on public.notifications for update to authenticated
using (
  user_id = (select auth.uid())
  and public.current_auth_user_is_verified()
)
with check (
  user_id = (select auth.uid())
  and public.current_auth_user_is_verified()
);

create policy "audit_logs_select_admin"
on public.audit_logs for select to authenticated
using (public.current_user_is_admin());

revoke all on public.profiles from anon, authenticated;
revoke all on public.donor_profiles from anon, authenticated;
revoke all on public.donation_records from anon, authenticated;
revoke all on public.notifications from anon, authenticated;
revoke all on public.audit_logs from anon, authenticated;
revoke all on public.member_directory from anon, authenticated;

grant select on public.profiles to authenticated;
grant update (
  full_name, phone, bio
) on public.profiles to authenticated;

grant select on public.donor_profiles to authenticated;
grant update (availability_status, preferred_contact_method)
  on public.donor_profiles to authenticated;

grant select on public.donation_records to authenticated;
grant insert (
  donor_id, donation_date, donation_location, donation_type, proof_image_url
) on public.donation_records to authenticated;

grant select on public.notifications to authenticated;
grant update (is_read) on public.notifications to authenticated;
grant select on public.audit_logs to authenticated;
grant select on public.member_directory to authenticated;

revoke all on function public.current_auth_user_is_verified() from public, anon;
revoke all on function public.current_user_role() from public, anon;
revoke all on function public.current_user_membership_status() from public, anon;
revoke all on function public.current_user_is_admin() from public, anon;
revoke all on function public.current_user_is_approved_member() from public, anon;
revoke all on function public.complete_my_registration() from public, anon;
revoke all on function public.admin_update_member_access(uuid, text, text) from public, anon;
revoke all on function public.admin_review_donation(uuid, text, text) from public, anon;
revoke all on function public.admin_update_donor_eligibility(uuid, text) from public, anon;

grant execute on function public.current_auth_user_is_verified() to authenticated;
grant execute on function public.current_user_role() to authenticated;
grant execute on function public.current_user_membership_status() to authenticated;
grant execute on function public.current_user_is_admin() to authenticated;
grant execute on function public.current_user_is_approved_member() to authenticated;
grant execute on function public.complete_my_registration() to authenticated;
grant execute on function public.admin_update_member_access(uuid, text, text) to authenticated;
grant execute on function public.admin_review_donation(uuid, text, text) to authenticated;
grant execute on function public.admin_update_donor_eligibility(uuid, text) to authenticated;

insert into storage.buckets (
  id, name, public, file_size_limit, allowed_mime_types
)
values (
  'donation-proofs',
  'donation-proofs',
  false,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
set name = excluded.name,
    public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

create policy "donation_proofs_insert_own"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'donation-proofs'
  and public.current_user_is_approved_member()
  and (storage.foldername(name))[1] = (select auth.uid()::text)
);

create policy "donation_proofs_select_owner_or_admin"
on storage.objects for select to authenticated
using (
  bucket_id = 'donation-proofs'
  and public.current_auth_user_is_verified()
  and (
    (storage.foldername(name))[1] = (select auth.uid()::text)
    or public.current_user_is_admin()
  )
);

create policy "donation_proofs_delete_own"
on storage.objects for delete to authenticated
using (
  bucket_id = 'donation-proofs'
  and public.current_user_is_approved_member()
  and (storage.foldername(name))[1] = (select auth.uid()::text)
  and not exists (
    select 1
    from public.donation_records as record
    where record.proof_image_url = name
  )
);
