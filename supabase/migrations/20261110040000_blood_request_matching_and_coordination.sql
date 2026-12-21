alter table public.donor_profiles
  add column preferred_location text
    check (preferred_location is null or char_length(preferred_location) <= 160);

alter table public.blood_requests
  drop constraint blood_requests_status_check,
  add column location text,
  add column updated_at timestamptz not null default now(),
  add column urgency text not null default 'normal'
    check (urgency in ('critical', 'urgent', 'normal'));

update public.blood_requests
set location = hospital,
    urgency = case when is_urgent then 'urgent' else 'normal' end,
    status = case status
      when 'pending' then 'pending_review'
      when 'approved' then 'finding_donors'
      when 'closed' then 'cancelled'
      else status
    end;

alter table public.blood_requests
  alter column location set not null,
  drop constraint if exists blood_requests_check,
  add constraint blood_requests_location_check
    check (char_length(btrim(location)) between 2 and 160),
  add constraint blood_requests_review_state_check
    check (
      (status in ('draft', 'pending_review') and reviewed_by is null and reviewed_at is null)
      or status = 'cancelled'
      or (status in (
        'approved', 'finding_donors', 'donors_contacted', 'fulfilled', 'rejected', 'expired'
      ) and reviewed_at is not null)
    ),
  add constraint blood_requests_status_check
    check (status in (
      'draft', 'pending_review', 'approved', 'finding_donors',
      'donors_contacted', 'fulfilled', 'rejected', 'cancelled', 'expired'
    ));

alter table public.blood_requests
  alter column status set default 'pending_review';

drop index public.blood_requests_active_idx;
create index blood_requests_active_idx
  on public.blood_requests (status, urgency, needed_by);
create index blood_requests_group_status_idx
  on public.blood_requests (blood_group, status, needed_by);
create index blood_requests_location_idx
  on public.blood_requests (lower(location), needed_by);

create table public.blood_request_private_details (
  request_id uuid primary key
    references public.blood_requests (id) on delete cascade,
  patient_identifier text
    check (patient_identifier is null or char_length(patient_identifier) <= 160),
  patient_condition text
    check (patient_condition is null or char_length(patient_condition) <= 1000),
  requester_name text not null
    check (char_length(btrim(requester_name)) between 1 and 120),
  requester_contact text not null
    check (char_length(btrim(requester_contact)) between 5 and 32),
  instructions text
    check (instructions is null or char_length(instructions) <= 1500),
  admin_note text
    check (admin_note is null or char_length(admin_note) <= 2000),
  updated_at timestamptz not null default now()
);
insert into public.blood_request_private_details (
  request_id, patient_identifier, patient_condition, requester_name,
  requester_contact, instructions, admin_note
)
select request.id, null, null, profile.full_name, profile.phone, null, request.admin_note
from public.blood_requests request
join public.profiles profile on profile.id = request.requester_id;
alter table public.blood_requests drop column admin_note;
alter table public.blood_request_private_details enable row level security;
revoke all on public.blood_request_private_details from anon, authenticated;
grant select on public.blood_request_private_details to authenticated;

create table public.blood_request_moderators (
  request_id uuid not null references public.blood_requests (id) on delete cascade,
  moderator_id uuid not null references public.profiles (id) on delete cascade,
  assigned_by uuid not null references public.profiles (id) on delete restrict,
  assigned_at timestamptz not null default now(),
  primary key (request_id, moderator_id)
);
create index blood_request_moderators_user_idx
  on public.blood_request_moderators (moderator_id, assigned_at desc);
alter table public.blood_request_moderators enable row level security;
create policy "blood_request_moderators_select_assigned_or_admin"
on public.blood_request_moderators for select to authenticated
using (
  public.current_auth_user_is_verified()
  and (moderator_id = (select auth.uid()) or public.current_user_is_admin())
);
revoke all on public.blood_request_moderators from anon, authenticated;
grant select on public.blood_request_moderators to authenticated;

create function public.current_user_is_assigned_request_moderator(target_request_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.blood_request_moderators assignment
    join public.profiles moderator on moderator.id = assignment.moderator_id
    where assignment.request_id = target_request_id
      and assignment.moderator_id = (select auth.uid())
      and moderator.role = 'moderator'
      and moderator.membership_status = 'approved'
  )
$$;
revoke all on function public.current_user_is_assigned_request_moderator(uuid) from public, anon, authenticated;
grant execute on function public.current_user_is_assigned_request_moderator(uuid) to authenticated;

create policy "blood_request_private_details_owner_admin_assigned"
on public.blood_request_private_details for select to authenticated
using (
  public.current_auth_user_is_verified()
  and exists (
    select 1
    from public.blood_requests request
    where request.id = blood_request_private_details.request_id
      and (
        request.requester_id = (select auth.uid())
        or public.current_user_is_admin()
        or public.current_user_is_assigned_request_moderator(request.id)
      )
  )
);

create table public.blood_request_matches (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.blood_requests (id) on delete cascade,
  donor_id uuid not null references public.donor_profiles (id) on delete cascade,
  compatibility_reason text not null
    check (char_length(compatibility_reason) between 1 and 500),
  is_active boolean not null default true,
  matched_at timestamptz not null default now(),
  unique (request_id, donor_id),
  unique (request_id, donor_id, id)
);
create index blood_request_matches_donor_idx
  on public.blood_request_matches (donor_id, matched_at desc);
alter table public.blood_request_matches enable row level security;
create policy "blood_request_matches_select_participants"
on public.blood_request_matches for select to authenticated
using (
  public.current_auth_user_is_verified()
  and exists (
    select 1 from public.blood_requests request
    where request.id = blood_request_matches.request_id
      and (
        request.requester_id = (select auth.uid())
        or public.current_user_is_admin()
        or public.current_user_is_assigned_request_moderator(request.id)
        or exists (
          select 1 from public.donor_profiles donor
          where donor.id = blood_request_matches.donor_id
            and donor.user_id = (select auth.uid())
        )
      )
  )
);
revoke all on public.blood_request_matches from anon, authenticated;
grant select on public.blood_request_matches to authenticated;

alter table public.notifications
  add column dedupe_key text;
create unique index notifications_dedupe_key_idx
  on public.notifications (dedupe_key)
  where dedupe_key is not null;

create table public.blood_request_responses (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null,
  donor_id uuid not null,
  match_id uuid not null,
  response text not null
    check (response in ('interested', 'contact_me', 'unable')),
  contact_consent boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (request_id, donor_id),
  foreign key (request_id, donor_id, match_id)
    references public.blood_request_matches (request_id, donor_id, id)
    on delete cascade,
  check (response <> 'contact_me' or contact_consent)
);
create index blood_request_responses_request_idx
  on public.blood_request_responses (request_id, response, created_at desc);
alter table public.blood_request_responses enable row level security;
create policy "blood_request_responses_select_participants"
on public.blood_request_responses for select to authenticated
using (
  public.current_auth_user_is_verified()
  and (
    exists (
      select 1 from public.blood_request_matches matched
      join public.donor_profiles donor on donor.id = matched.donor_id
      where matched.request_id = blood_request_responses.request_id
        and matched.donor_id = blood_request_responses.donor_id
        and donor.user_id = (select auth.uid())
    )
    or exists (
      select 1 from public.blood_requests request
      where request.id = blood_request_responses.request_id
        and (
          request.requester_id = (select auth.uid())
          or public.current_user_is_admin()
          or public.current_user_is_assigned_request_moderator(request.id)
        )
    )
  )
);
revoke all on public.blood_request_responses from anon, authenticated;
grant select on public.blood_request_responses to authenticated;

create or replace function public.blood_group_preliminary_compatible(
  recipient_group text,
  donor_group text
)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select case recipient_group
    when 'O-' then donor_group = 'O-'
    when 'O+' then donor_group in ('O-', 'O+')
    when 'A-' then donor_group in ('O-', 'A-')
    when 'A+' then donor_group in ('O-', 'O+', 'A-', 'A+')
    when 'B-' then donor_group in ('O-', 'B-')
    when 'B+' then donor_group in ('O-', 'O+', 'B-', 'B+')
    when 'AB-' then donor_group in ('O-', 'A-', 'B-', 'AB-')
    when 'AB+' then donor_group in ('O-', 'O+', 'A-', 'A+', 'B-', 'B+', 'AB-', 'AB+')
    else false
  end
$$;
revoke all on function public.blood_group_preliminary_compatible(text, text) from public, anon, authenticated;

create function public.blood_request_is_preliminary_match(
  target_request_id uuid,
  target_donor_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.blood_requests request
    join public.donor_profiles donor on donor.id = target_donor_id
    join public.profiles profile on profile.id = donor.user_id
    join auth.users auth_user on auth_user.id = profile.id
    where request.id = target_request_id
      and request.status in ('finding_donors', 'donors_contacted')
      and request.needed_by > now()
      and profile.membership_status = 'approved'
      and auth_user.email_confirmed_at is not null
      and donor.availability_status = 'available'
      and donor.eligibility_status <> 'deferred'
      and public.blood_group_preliminary_compatible(request.blood_group, donor.blood_group)
      and (
        donor.preferred_location is null
        or lower(btrim(donor.preferred_location)) = lower(btrim(request.location))
      )
      and donor.user_id <> request.requester_id
  )
$$;
revoke all on function public.blood_request_is_preliminary_match(uuid, uuid) from public, anon, authenticated;

create function public.refresh_blood_request_matches(target_request_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  request_row public.blood_requests%rowtype;
  donor_row record;
  match_id_value uuid;
begin
  select * into request_row
  from public.blood_requests
  where id = target_request_id
    and status in ('finding_donors', 'donors_contacted')
    and needed_by > now();
  if not found then
    update public.blood_request_matches set is_active = false where request_id = target_request_id;
    return;
  end if;

  for donor_row in
    select donor.id, donor.user_id, donor.blood_group
    from public.donor_profiles donor
    where public.blood_request_is_preliminary_match(target_request_id, donor.id)
  loop
    insert into public.blood_request_matches (request_id, donor_id, compatibility_reason)
    values (
      request_row.id,
      donor_row.id,
      'Preliminary ABO/Rh blood-group filter and donor availability/location preference matched. Clinical compatibility and donation eligibility are unconfirmed.'
    )
    on conflict (request_id, donor_id) do nothing
    returning id into match_id_value;

    if match_id_value is not null then
      insert into public.notifications (
        user_id, title, message, notification_type, related_record_id, dedupe_key
      )
      values (
        donor_row.user_id,
        case request_row.urgency
          when 'critical' then 'Critical blood request'
          when 'urgent' then 'Urgent blood request'
          else 'Blood request near your preferred location'
        end,
        request_row.blood_group || ' requested · ' || request_row.units::text ||
          ' unit(s) · ' || request_row.hospital || ', ' || request_row.location ||
          ' · needed ' || to_char(request_row.needed_by at time zone 'UTC', 'YYYY-MM-DD HH24:MI UTC') ||
          '. A preliminary match is not a medical compatibility or eligibility decision.',
        'request',
        request_row.id,
        'blood-request-match:' || request_row.id::text || ':' || donor_row.user_id::text
      )
      on conflict (dedupe_key) where dedupe_key is not null do nothing;
    end if;
    match_id_value := null;
  end loop;

  update public.blood_request_matches matched
  set is_active = public.blood_request_is_preliminary_match(target_request_id, matched.donor_id)
  where matched.request_id = target_request_id;
end;
$$;
revoke all on function public.refresh_blood_request_matches(uuid) from public, anon, authenticated;

create function public.process_blood_request_approval()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.status in ('finding_donors', 'donors_contacted')
    and new.status not in ('finding_donors', 'donors_contacted') then
    update public.blood_request_matches set is_active = false where request_id = new.id;
  elsif new.status in ('finding_donors', 'donors_contacted') then
    perform public.refresh_blood_request_matches(new.id);
  end if;
  return new;
end;
$$;
create trigger blood_request_matching_after_approval
after update of status on public.blood_requests
for each row execute function public.process_blood_request_approval();

create function public.refresh_matches_after_donor_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  active_request record;
begin
  for active_request in
    select id from public.blood_requests
    where status in ('finding_donors', 'donors_contacted')
      and needed_by > now()
  loop
    perform public.refresh_blood_request_matches(active_request.id);
  end loop;
  return new;
end;
$$;
create trigger donor_profiles_refresh_blood_request_matches
after update of blood_group, availability_status, preferred_location, eligibility_status
on public.donor_profiles
for each row execute function public.refresh_matches_after_donor_change();

create function public.refresh_matches_after_membership_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  active_request record;
begin
  if old.membership_status is distinct from new.membership_status then
    for active_request in
      select id from public.blood_requests
      where status in ('finding_donors', 'donors_contacted')
        and needed_by > now()
    loop
      perform public.refresh_blood_request_matches(active_request.id);
    end loop;
  end if;
  return new;
end;
$$;
create trigger profiles_refresh_blood_request_matches
after update of membership_status on public.profiles
for each row execute function public.refresh_matches_after_membership_change();

create function public.create_blood_request(
  requested_group text,
  requested_units smallint,
  requested_hospital text,
  requested_location text,
  requested_by timestamptz,
  requested_urgency text,
  requested_patient_identifier text default null,
  requested_patient_condition text default null,
  requested_instructions text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  request_id_value uuid;
  requester public.profiles%rowtype;
begin
  if not public.current_user_is_approved_member() then
    raise exception 'An approved membership is required.';
  end if;
  if requested_by <= now() then raise exception 'The requested date must be in the future.'; end if;
  select * into requester from public.profiles where id = (select auth.uid());
  if not found or coalesce(length(btrim(requester.phone)), 0) < 5 then
    raise exception 'A valid requester contact phone is required.';
  end if;

  insert into public.blood_requests (
    requester_id, blood_group, units, hospital, location, needed_by,
    urgency, is_urgent, status
  )
  values (
    requester.id, requested_group, requested_units, btrim(requested_hospital),
    btrim(requested_location), requested_by, requested_urgency,
    requested_urgency in ('critical', 'urgent'), 'pending_review'
  )
  returning id into request_id_value;

  insert into public.blood_request_private_details (
    request_id, patient_identifier, patient_condition, requester_name,
    requester_contact, instructions
  )
  values (
    request_id_value, nullif(btrim(requested_patient_identifier), ''),
    nullif(btrim(requested_patient_condition), ''), requester.full_name,
    requester.phone, nullif(btrim(requested_instructions), '')
  );
  return request_id_value;
end;
$$;

create function public.member_update_pending_blood_request(
  target_request_id uuid,
  requested_group text,
  requested_units smallint,
  requested_hospital text,
  requested_location text,
  requested_by timestamptz,
  requested_urgency text,
  requested_patient_identifier text default null,
  requested_patient_condition text default null,
  requested_instructions text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.current_user_is_approved_member() then
    raise exception 'An approved membership is required.';
  end if;
  if requested_by <= now() then raise exception 'The requested date must be in the future.'; end if;

  update public.blood_requests
  set blood_group = requested_group,
      units = requested_units,
      hospital = btrim(requested_hospital),
      location = btrim(requested_location),
      needed_by = requested_by,
      urgency = requested_urgency,
      is_urgent = requested_urgency in ('critical', 'urgent'),
      updated_at = now()
  where id = target_request_id
    and requester_id = (select auth.uid())
    and status = 'pending_review';
  if not found then raise exception 'Only your pending requests can be edited.'; end if;

  update public.blood_request_private_details
  set patient_identifier = nullif(btrim(requested_patient_identifier), ''),
      patient_condition = nullif(btrim(requested_patient_condition), ''),
      instructions = nullif(btrim(requested_instructions), ''),
      updated_at = now()
  where request_id = target_request_id;

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
  values ((select auth.uid()), 'blood_request_updated', 'blood_request', target_request_id, '{}'::jsonb);
end;
$$;

create function public.cancel_my_blood_request(target_request_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.current_user_is_approved_member() then
    raise exception 'An approved membership is required.';
  end if;
  update public.blood_requests
  set status = 'cancelled', updated_at = now()
  where id = target_request_id
    and requester_id = (select auth.uid())
    and status in ('draft', 'pending_review', 'finding_donors', 'donors_contacted');
  if not found then raise exception 'This request can no longer be cancelled.'; end if;
  insert into public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
  values ((select auth.uid()), 'blood_request_cancelled', 'blood_request', target_request_id, '{}'::jsonb);
end;
$$;

create function public.submit_blood_request_response(
  target_request_id uuid,
  next_response text,
  consent_to_contact boolean default false
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  donor_profile_id uuid;
  match_row_id uuid;
begin
  if not public.current_user_is_approved_member() then
    raise exception 'An approved membership is required.';
  end if;
  if next_response not in ('interested', 'contact_me', 'unable') then
    raise exception 'Invalid donor response.';
  end if;
  if next_response = 'contact_me' and not consent_to_contact then
    raise exception 'Consent is required before requesting contact.';
  end if;

  select id into donor_profile_id from public.donor_profiles
  where user_id = (select auth.uid());
  select matched.id into match_row_id
  from public.blood_request_matches matched
  join public.blood_requests request on request.id = matched.request_id
  where matched.request_id = target_request_id
    and matched.donor_id = donor_profile_id
    and matched.is_active
    and request.status in ('finding_donors', 'donors_contacted')
    and request.needed_by > now();
  if not found then raise exception 'No active preliminary match was found.'; end if;

  insert into public.blood_request_responses (
    request_id, donor_id, match_id, response, contact_consent
  )
  values (target_request_id, donor_profile_id, match_row_id, next_response, consent_to_contact)
  on conflict (request_id, donor_id)
  do update set response = excluded.response,
      contact_consent = excluded.contact_consent,
      updated_at = now();

  insert into public.notifications (
    user_id, title, message, notification_type, related_record_id, dedupe_key
  )
  select request.requester_id,
    'Donor response received',
    'A preliminarily matched donor responded to your blood request. Sign in to view the coordination details.',
    'request',
    target_request_id,
    'blood-request-response:' || target_request_id::text || ':' || donor_profile_id::text || ':' || next_response
  from public.blood_requests request
  where request.id = target_request_id
    and request.requester_id <> (select auth.uid())
  on conflict (dedupe_key) where dedupe_key is not null do nothing;

  if next_response in ('interested', 'contact_me') then
    update public.blood_requests
    set status = 'donors_contacted', updated_at = now()
    where id = target_request_id and status = 'finding_donors';
  end if;
end;
$$;

create or replace function public.admin_review_blood_request(
  target_request_id uuid,
  next_status text,
  review_note text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  request_author_id uuid;
  can_review boolean;
begin
  can_review := public.current_user_is_admin()
    or public.current_user_is_assigned_request_moderator(target_request_id);
  if not can_review then raise exception 'Administrator or assigned moderator permission is required.'; end if;
  if next_status not in ('finding_donors', 'rejected') then
    raise exception 'Invalid review decision.';
  end if;

  select requester_id into request_author_id
  from public.blood_requests
  where id = target_request_id and status = 'pending_review' and needed_by > now()
  for update;
  if not found then raise exception 'Pending blood request was not found.'; end if;
  if request_author_id = (select auth.uid()) then
    raise exception 'Members cannot review their own blood requests.';
  end if;

  update public.blood_requests
  set status = next_status,
      reviewed_by = (select auth.uid()),
      reviewed_at = now(),
      updated_at = now()
  where id = target_request_id;
  update public.blood_request_private_details
  set admin_note = nullif(btrim(review_note), ''), updated_at = now()
  where request_id = target_request_id;

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
  values (
    (select auth.uid()), 'blood_request_' || next_status, 'blood_request',
    target_request_id, jsonb_build_object('has_review_note', nullif(btrim(review_note), '') is not null)
  );

  insert into public.notifications (
    user_id, title, message, notification_type, related_record_id, dedupe_key
  )
  values (
    request_author_id,
    case when next_status = 'finding_donors' then 'Blood request approved' else 'Blood request not approved' end,
    case when next_status = 'finding_donors'
      then 'Your blood request was reviewed. We are finding preliminary donor matches.'
      else 'Your blood request was not approved. Sign in to view the review note.'
    end,
    'request',
    target_request_id,
    'blood-request-review:' || target_request_id::text || ':' || next_status
  )
  on conflict (dedupe_key) where dedupe_key is not null do nothing;
end;
$$;

create function public.admin_update_blood_request_status(
  target_request_id uuid,
  next_status text,
  status_note text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_status text;
begin
  if not public.current_user_is_admin()
    and not public.current_user_is_assigned_request_moderator(target_request_id) then
    raise exception 'Administrator or assigned moderator permission is required.';
  end if;
  if next_status not in ('donors_contacted', 'fulfilled', 'expired', 'cancelled') then
    raise exception 'Invalid request status.';
  end if;
  select status into current_status from public.blood_requests where id = target_request_id for update;
  if not found or current_status not in ('finding_donors', 'donors_contacted') then
    raise exception 'Only active requests can be updated.';
  end if;
  update public.blood_requests
  set status = next_status,
      updated_at = now()
  where id = target_request_id;
  if nullif(btrim(status_note), '') is not null then
    update public.blood_request_private_details
    set admin_note = btrim(status_note), updated_at = now()
    where request_id = target_request_id;
  end if;
  insert into public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
  values (
    (select auth.uid()), 'blood_request_status_' || next_status, 'blood_request',
    target_request_id, jsonb_build_object('has_note', nullif(btrim(status_note), '') is not null)
  );
end;
$$;

create function public.admin_assign_blood_request_moderator(
  target_request_id uuid,
  target_moderator_id uuid
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.current_user_is_admin() then raise exception 'Administrator permission is required.'; end if;
  if not exists (
    select 1 from public.profiles
    where id = target_moderator_id
      and role = 'moderator'
      and membership_status = 'approved'
  ) then raise exception 'An approved moderator account is required.'; end if;
  insert into public.blood_request_moderators (request_id, moderator_id, assigned_by)
  values (target_request_id, target_moderator_id, (select auth.uid()))
  on conflict (request_id, moderator_id) do nothing;
  insert into public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
  values (
    (select auth.uid()), 'blood_request_moderator_assigned', 'blood_request',
    target_request_id, jsonb_build_object('moderator_id', target_moderator_id)
  );
end;
$$;

create view public.blood_request_public_stats
with (security_invoker = false)
as
select
  request.id as request_id,
  count(distinct matched.donor_id)::integer as matched_donor_count,
  count(distinct response.donor_id) filter (
    where response.response in ('interested', 'contact_me')
  )::integer as interested_donor_count
from public.blood_requests request
left join public.blood_request_matches matched
  on matched.request_id = request.id
  and matched.is_active
left join public.blood_request_responses response
  on response.request_id = matched.request_id
  and response.donor_id = matched.donor_id
where request.status in ('finding_donors', 'donors_contacted')
  and request.needed_by > now()
  and public.current_user_is_approved_member()
group by request.id;
revoke all on public.blood_request_public_stats from anon, authenticated;
grant select on public.blood_request_public_stats to authenticated;

create view public.blood_request_coordination
with (security_invoker = false)
as
select
  response.request_id,
  response.response,
  response.contact_consent,
  response.created_at,
  response.updated_at,
  donor.user_id,
  profile.full_name as donor_name,
  donor.blood_group,
  case
    when response.response = 'contact_me' and response.contact_consent
    then profile.phone
    else null
  end as donor_phone,
  donor.last_donation_date
from public.blood_request_responses response
join public.donor_profiles donor on donor.id = response.donor_id
join public.profiles profile on profile.id = donor.user_id
where public.current_auth_user_is_verified()
  and (
    public.current_user_is_admin()
    or exists (
      select 1 from public.blood_requests request
      where request.id = response.request_id
        and (
          request.requester_id = (select auth.uid())
          or public.current_user_is_assigned_request_moderator(request.id)
        )
    )
  );
revoke all on public.blood_request_coordination from anon, authenticated;
grant select on public.blood_request_coordination to authenticated;

create or replace function public.close_my_blood_request(target_request_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.current_user_is_approved_member() then
    raise exception 'An approved membership is required.';
  end if;
  update public.blood_requests
  set status = 'fulfilled', updated_at = now()
  where id = target_request_id
    and requester_id = (select auth.uid())
    and status in ('finding_donors', 'donors_contacted');
  if not found then raise exception 'An active blood request was not found.'; end if;
  insert into public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
  values ((select auth.uid()), 'blood_request_fulfilled', 'blood_request', target_request_id, '{}'::jsonb);
end;
$$;

create policy "blood_requests_select_approved_or_own_or_authorized_reviewer"
on public.blood_requests for select to authenticated
using (
  public.current_auth_user_is_verified()
  and (
    (
      status in ('finding_donors', 'donors_contacted')
      and needed_by > now()
      and public.current_user_is_approved_member()
    )
    or requester_id = (select auth.uid())
    or public.current_user_is_admin()
    or public.current_user_is_assigned_request_moderator(id)
  )
);
drop policy "blood_requests_select_approved_or_own_or_admin" on public.blood_requests;

revoke all on public.blood_requests from anon, authenticated;
grant select on public.blood_requests to authenticated;
grant insert (blood_group, units, hospital, needed_by, is_urgent, location, urgency)
  on public.blood_requests to authenticated;
revoke update (status) on public.blood_requests from authenticated;

revoke all on public.blood_request_responses from anon, authenticated;
grant select on public.blood_request_responses to authenticated;

grant update (preferred_location) on public.donor_profiles to authenticated;

revoke all on function public.create_blood_request(text, smallint, text, text, timestamptz, text, text, text, text) from public, anon;
revoke all on function public.member_update_pending_blood_request(uuid, text, smallint, text, text, timestamptz, text, text, text, text) from public, anon;
revoke all on function public.cancel_my_blood_request(uuid) from public, anon;
revoke all on function public.submit_blood_request_response(uuid, text, boolean) from public, anon;
revoke all on function public.admin_review_blood_request(uuid, text, text) from public, anon;
revoke all on function public.admin_update_blood_request_status(uuid, text, text) from public, anon;
revoke all on function public.admin_assign_blood_request_moderator(uuid, uuid) from public, anon;
revoke all on function public.close_my_blood_request(uuid) from public, anon;

grant execute on function public.create_blood_request(text, smallint, text, text, timestamptz, text, text, text, text) to authenticated;
grant execute on function public.member_update_pending_blood_request(uuid, text, smallint, text, text, timestamptz, text, text, text, text) to authenticated;
grant execute on function public.cancel_my_blood_request(uuid) to authenticated;
grant execute on function public.submit_blood_request_response(uuid, text, boolean) to authenticated;
grant execute on function public.admin_review_blood_request(uuid, text, text) to authenticated;
grant execute on function public.admin_update_blood_request_status(uuid, text, text) to authenticated;
grant execute on function public.admin_assign_blood_request_moderator(uuid, uuid) to authenticated;
grant execute on function public.close_my_blood_request(uuid) to authenticated;

revoke all on function public.process_blood_request_approval() from public, anon, authenticated;
