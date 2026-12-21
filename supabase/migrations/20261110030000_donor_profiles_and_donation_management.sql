alter table public.donor_profiles
  drop constraint donor_profiles_availability_status_check,
  add constraint donor_profiles_availability_status_check
    check (availability_status in ('available', 'unavailable', 'hidden')),
  add column availability_note text
    check (availability_note is null or char_length(availability_note) <= 500);

alter table public.donation_records
  add column description text
    check (description is null or char_length(description) <= 1000);

alter table public.profiles
  add constraint profiles_avatar_path_owned
  check (avatar_url is null or avatar_url like id::text || '/%');

create table public.donor_availability_history (
  id uuid primary key default gen_random_uuid(),
  donor_id uuid not null references public.donor_profiles (id) on delete cascade,
  previous_status text not null,
  new_status text not null,
  note text,
  changed_at timestamptz not null default now(),
  check (previous_status in ('available', 'unavailable', 'hidden')),
  check (new_status in ('available', 'unavailable', 'hidden'))
);
create index donor_availability_history_donor_idx
  on public.donor_availability_history (donor_id, changed_at desc);
alter table public.donor_availability_history enable row level security;

create policy "donor_availability_history_select_owner_or_admin"
on public.donor_availability_history for select to authenticated
using (
  public.current_auth_user_is_verified()
  and (
    public.current_user_is_admin()
    or exists (
      select 1 from public.donor_profiles donor
      where donor.id = donor_id
        and donor.user_id = (select auth.uid())
        and public.current_user_is_approved_member()
    )
  )
);
revoke all on public.donor_availability_history from anon, authenticated;
grant select on public.donor_availability_history to authenticated;

create function public.record_donor_availability_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.availability_status is distinct from new.availability_status
     or old.availability_note is distinct from new.availability_note then
    insert into public.donor_availability_history (
      donor_id, previous_status, new_status, note
    )
    values (
      new.id, old.availability_status, new.availability_status,
      nullif(btrim(new.availability_note), '')
    );
  end if;
  return new;
end;
$$;

create trigger donor_profiles_availability_history
after update of availability_status, availability_note on public.donor_profiles
for each row execute function public.record_donor_availability_change();

drop trigger donation_approval_updates_last_donation on public.donation_records;
create or replace function public.apply_approved_donation_to_donor()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  old_donor_id uuid;
  new_donor_id uuid;
begin
  if tg_op <> 'INSERT' then
    old_donor_id := old.donor_id;
  end if;
  if tg_op <> 'DELETE' then
    new_donor_id := new.donor_id;
  end if;

  if old_donor_id is not null then
    update public.donor_profiles donor
    set last_donation_date = (
      select max(record.donation_date)
      from public.donation_records record
      where record.donor_id = old_donor_id
        and record.verification_status = 'approved'
    )
    where donor.id = old_donor_id;
  end if;

  if new_donor_id is not null and new_donor_id is distinct from old_donor_id then
    update public.donor_profiles donor
    set last_donation_date = (
      select max(record.donation_date)
      from public.donation_records record
      where record.donor_id = new_donor_id
        and record.verification_status = 'approved'
    )
    where donor.id = new_donor_id;
  elsif new_donor_id is not null then
    update public.donor_profiles donor
    set last_donation_date = (
      select max(record.donation_date)
      from public.donation_records record
      where record.donor_id = new_donor_id
        and record.verification_status = 'approved'
    )
    where donor.id = new_donor_id;
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

create trigger donation_records_recalculate_last_donation
after insert or update or delete on public.donation_records
for each row execute function public.apply_approved_donation_to_donor();

create function public.notify_donation_record_changes()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  recipient_id uuid;
  donor_id_value uuid;
begin
  if tg_op = 'INSERT' then
    donor_id_value := new.donor_id;
  else
    donor_id_value := old.donor_id;
  end if;

  select donor.user_id into recipient_id
  from public.donor_profiles donor
  where donor.id = donor_id_value;

  if tg_op = 'INSERT' then
    insert into public.notifications (
      user_id, title, message, notification_type, related_record_id
    )
    values (
      recipient_id,
      'Donation received',
      'Your donation record was submitted and is awaiting administrator verification.',
      'donation',
      new.id
    )
    on conflict do nothing;
    return new;
  end if;

  if old.verification_status is distinct from new.verification_status
     and new.verification_status in ('approved', 'rejected') then
    insert into public.notifications (
      user_id, title, message, notification_type, related_record_id
    )
    values (
      recipient_id,
      case when new.verification_status = 'approved' then 'Donation approved' else 'Donation not approved' end,
      case when new.verification_status = 'approved'
        then 'Your donation record was verified.'
        else 'Your donation record was not approved. Review the note in your account or contact an administrator.'
      end,
      'donation',
      new.id
    )
    on conflict do nothing;
  end if;

  if new.admin_note is not null
     and new.admin_note is distinct from old.admin_note then
    insert into public.notifications (
      user_id, title, message, notification_type, related_record_id
    )
    values (
      recipient_id,
      'Donation review note added',
      'An administrator added a note to your donation review. Sign in to view it.',
      'donation',
      new.id
    )
    on conflict do nothing;
  end if;

  return new;
end;
$$;

create trigger donation_records_notifications
after insert or update of verification_status, admin_note on public.donation_records
for each row execute function public.notify_donation_record_changes();

create table public.donation_gallery (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  donation_id uuid references public.donation_records (id) on delete set null,
  storage_path text not null unique,
  caption text check (caption is null or char_length(caption) <= 500),
  created_at timestamptz not null default now(),
  check (storage_path like user_id::text || '/%')
);
create index donation_gallery_user_created_idx
  on public.donation_gallery (user_id, created_at desc);
alter table public.donation_gallery enable row level security;

create policy "donation_gallery_select_owner_or_approved_members"
on public.donation_gallery for select to authenticated
using (
  public.current_auth_user_is_verified()
  and (
    user_id = (select auth.uid())
    or (
      public.current_user_is_approved_member()
      and exists (
        select 1 from public.profiles profile
        join public.donor_profiles donor on donor.user_id = profile.id
        where profile.id = user_id
          and profile.membership_status = 'approved'
          and (donor.availability_status <> 'hidden' or profile.id = (select auth.uid()))
      )
    )
  )
);

create policy "donation_gallery_insert_own"
on public.donation_gallery for insert to authenticated
with check (
  public.current_user_is_approved_member()
  and user_id = (select auth.uid())
  and (
    donation_id is null
    or exists (
      select 1
      from public.donation_records record
      join public.donor_profiles donor on donor.id = record.donor_id
      where record.id = donation_id
        and donor.user_id = (select auth.uid())
    )
  )
);

create policy "donation_gallery_delete_own"
on public.donation_gallery for delete to authenticated
using (
  user_id = (select auth.uid())
  and public.current_user_is_approved_member()
);

revoke all on public.donation_gallery from anon, authenticated;
grant select on public.donation_gallery to authenticated;
grant insert (user_id, donation_id, storage_path, caption) on public.donation_gallery to authenticated;
grant delete on public.donation_gallery to authenticated;

create view public.donor_public_profiles
with (security_invoker = false)
as
select
  profile.id,
  profile.full_name,
  profile.department,
  profile.program,
  profile.semester,
  profile.member_type,
  profile.avatar_url,
  profile.bio,
  donor.blood_group,
  donor.last_donation_date,
  donor.availability_status,
  (
    select min(record.donation_date)
    from public.donation_records record
    where record.donor_id = donor.id
      and record.verification_status = 'approved'
  ) as first_verified_donation_date,
  (
    select count(*)::integer
    from public.donation_records record
    where record.donor_id = donor.id
      and record.verification_status = 'approved'
  ) as verified_donation_count
from public.profiles profile
join public.donor_profiles donor on donor.user_id = profile.id
where profile.membership_status = 'approved'
  and donor.availability_status <> 'hidden'
  and public.current_user_is_approved_member();

revoke all on public.donor_public_profiles from anon, authenticated;
grant select on public.donor_public_profiles to authenticated;

create view public.donor_gallery_public
with (security_invoker = false)
as
select
  gallery.id,
  gallery.user_id,
  gallery.storage_path,
  gallery.caption,
  gallery.created_at,
  (
    select record.donation_date
    from public.donation_records record
    join public.donor_profiles donor on donor.id = record.donor_id
    where record.id = gallery.donation_id
      and donor.user_id = gallery.user_id
      and record.verification_status = 'approved'
  ) as donation_date
from public.donation_gallery gallery
join public.profiles profile on profile.id = gallery.user_id
join public.donor_profiles donor on donor.user_id = profile.id
where profile.membership_status = 'approved'
  and (donor.availability_status <> 'hidden' or profile.id = (select auth.uid()))
  and public.current_user_is_approved_member();

revoke all on public.donor_gallery_public from anon, authenticated;
grant select on public.donor_gallery_public to authenticated;

update public.donor_profiles donor
set last_donation_date = (
  select max(record.donation_date)
  from public.donation_records record
  where record.donor_id = donor.id
    and record.verification_status = 'approved'
);

update public.donor_profiles
set availability_status = 'unavailable'
where availability_status = 'available'
  and user_id in (
    select profile.id
    from public.profiles profile
    where profile.membership_status <> 'approved'
  );

insert into storage.buckets (
  id, name, public, file_size_limit, allowed_mime_types
)
values
  (
    'profile-avatars', 'profile-avatars', false, 3145728,
    array['image/jpeg', 'image/png', 'image/webp']
  ),
  (
    'donation-gallery', 'donation-gallery', false, 5242880,
    array['image/jpeg', 'image/png', 'image/webp']
  )
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

create policy "profile_avatars_select_approved_members"
on storage.objects for select to authenticated
using (
  bucket_id = 'profile-avatars'
  and public.current_user_is_approved_member()
  and exists (
    select 1 from public.profiles profile
    where profile.id::text = (storage.foldername(name))[1]
      and profile.membership_status = 'approved'
  )
);

create policy "profile_avatars_insert_own"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'profile-avatars'
  and public.current_user_is_approved_member()
  and (storage.foldername(name))[1] = (select auth.uid()::text)
);

create policy "profile_avatars_delete_own"
on storage.objects for delete to authenticated
using (
  bucket_id = 'profile-avatars'
  and public.current_auth_user_is_verified()
  and (storage.foldername(name))[1] = (select auth.uid()::text)
);

create policy "donation_gallery_objects_select_approved_members"
on storage.objects for select to authenticated
using (
  bucket_id = 'donation-gallery'
  and public.current_user_is_approved_member()
  and exists (
    select 1 from public.donation_gallery gallery
    join public.profiles profile on profile.id = gallery.user_id
    join public.donor_profiles donor on donor.user_id = profile.id
    where gallery.storage_path = name
      and profile.membership_status = 'approved'
      and (donor.availability_status <> 'hidden' or profile.id = (select auth.uid()))
  )
);

create policy "donation_gallery_objects_insert_own"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'donation-gallery'
  and public.current_user_is_approved_member()
  and (storage.foldername(name))[1] = (select auth.uid()::text)
);

create policy "donation_gallery_objects_delete_own"
on storage.objects for delete to authenticated
using (
  bucket_id = 'donation-gallery'
  and public.current_user_is_approved_member()
  and (storage.foldername(name))[1] = (select auth.uid()::text)
);

grant update (blood_group, availability_status, availability_note, preferred_contact_method)
  on public.donor_profiles to authenticated;
grant update (avatar_url) on public.profiles to authenticated;
grant insert (donor_id, donation_date, donation_location, donation_type, proof_image_url, description)
  on public.donation_records to authenticated;
revoke update (last_donation_date, eligibility_status)
  on public.donor_profiles from authenticated;
revoke update (verification_status, verified_by, verification_date, admin_note)
  on public.donation_records from authenticated;

create or replace function public.admin_review_donation(
  target_donation_id uuid,
  next_status text,
  review_note text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  donation_owner_id uuid;
begin
  if not public.current_user_is_admin() then
    raise exception 'Administrator permission is required.';
  end if;

  if next_status not in ('approved', 'rejected') then
    raise exception 'Invalid donation verification status.';
  end if;

  select donor.user_id into donation_owner_id
  from public.donation_records record
  join public.donor_profiles donor on donor.id = record.donor_id
  where record.id = target_donation_id
    and record.verification_status = 'pending'
  for update of record;

  if not found then
    raise exception 'Pending donation record was not found.';
  end if;
  if donation_owner_id = (select auth.uid()) then
    raise exception 'Administrators cannot review their own donation records.';
  end if;

  update public.donation_records
  set verification_status = next_status,
      verified_by = (select auth.uid()),
      verification_date = now(),
      admin_note = nullif(btrim(review_note), '')
  where id = target_donation_id;

  insert into public.audit_logs (
    actor_id, action, entity_type, entity_id, metadata
  )
  values (
    (select auth.uid()),
    'donation_record_reviewed',
    'donation_record',
    target_donation_id,
    jsonb_build_object(
      'verification_status', next_status,
      'has_admin_note', nullif(btrim(review_note), '') is not null
    )
  );
end;
$$;

revoke all on function public.record_donor_availability_change() from public, anon, authenticated;
revoke all on function public.notify_donation_record_changes() from public, anon, authenticated;
