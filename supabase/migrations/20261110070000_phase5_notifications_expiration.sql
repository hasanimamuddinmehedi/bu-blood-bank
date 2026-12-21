alter table public.notifications
  add column title_bn text,
  add column message_bn text,
  add column related_entity_type text,
  add column related_entity_id uuid,
  add column read_at timestamptz,
  add column is_dismissed boolean not null default false,
  add column metadata jsonb not null default '{}'::jsonb,
  add constraint notifications_related_entity_type_check
    check (
      related_entity_type is null
      or related_entity_type in (
        'membership', 'blood_request', 'donation', 'community_post',
        'moderator_assignment', 'campaign', 'system'
      )
    ),
  add constraint notifications_metadata_object_check
    check (jsonb_typeof(metadata) = 'object');

update public.notifications
set read_at = created_at
where is_read and read_at is null;

update public.notifications
set related_entity_id = related_record_id,
    related_entity_type = case notification_type
      when 'membership' then 'membership'
      when 'donation' then 'donation'
      when 'request' then 'blood_request'
      when 'campaign' then 'campaign'
      else 'system'
    end
where related_record_id is not null;

alter table public.notifications
  add constraint notifications_read_at_consistency_check
    check (is_read = (read_at is not null));
create index notifications_user_recent_idx
  on public.notifications (user_id, created_at desc)
  where not is_dismissed;

create table public.notification_preferences (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  locale text not null default 'en' check (locale in ('en', 'bn')),
  in_app_enabled boolean not null default true,
  email_enabled boolean not null default false,
  blood_request_enabled boolean not null default true,
  donation_enabled boolean not null default true,
  community_enabled boolean not null default true,
  updated_at timestamptz not null default now()
);
alter table public.notification_preferences enable row level security;
create policy "notification_preferences_select_own"
on public.notification_preferences for select to authenticated
using (user_id = (select auth.uid()) and public.current_auth_user_is_verified());
create policy "notification_preferences_insert_own"
on public.notification_preferences for insert to authenticated
with check (user_id = (select auth.uid()) and public.current_auth_user_is_verified());
create policy "notification_preferences_update_own"
on public.notification_preferences for update to authenticated
using (user_id = (select auth.uid()) and public.current_auth_user_is_verified())
with check (user_id = (select auth.uid()) and public.current_auth_user_is_verified());
revoke all on public.notification_preferences from anon, authenticated;
grant select, insert, update (
  locale, in_app_enabled, email_enabled, blood_request_enabled,
  donation_enabled, community_enabled
) on public.notification_preferences to authenticated;

create function public.guard_notification_preferences()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if new.user_id <> (select auth.uid()) then
    raise exception 'Notification preferences can only be changed by their owner.';
  end if;
  new.updated_at := now();
  return new;
end;
$$;
create trigger notification_preferences_guard
before insert or update on public.notification_preferences
for each row execute function public.guard_notification_preferences();
revoke all on function public.guard_notification_preferences() from public, anon, authenticated;

alter table public.notifications enable row level security;
drop policy "notifications_select_own_or_admin" on public.notifications;
drop policy "notifications_mark_own_read" on public.notifications;
create policy "notifications_select_own"
on public.notifications for select to authenticated
using (user_id = (select auth.uid()) and public.current_auth_user_is_verified());
create policy "notifications_update_own"
on public.notifications for update to authenticated
using (user_id = (select auth.uid()) and public.current_auth_user_is_verified())
with check (user_id = (select auth.uid()) and public.current_auth_user_is_verified());
create policy "notifications_delete_own"
on public.notifications for delete to authenticated
using (
  user_id = (select auth.uid())
  and public.current_auth_user_is_verified()
  and notification_type not in ('membership', 'system')
);
revoke all on public.notifications from anon, authenticated;
grant select, delete on public.notifications to authenticated;
grant update (is_read, is_dismissed) on public.notifications to authenticated;

create function public.set_notification_read_timestamp()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.is_read then
    new.read_at := coalesce(old.read_at, now());
  else
    new.read_at := null;
  end if;
  return new;
end;
$$;
create trigger notifications_read_timestamp
before update of is_read on public.notifications
for each row execute function public.set_notification_read_timestamp();
revoke all on function public.set_notification_read_timestamp() from public, anon, authenticated;

create function public.preserve_critical_notifications()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.notification_type in ('membership', 'system') then
    new.is_dismissed := false;
  end if;
  return new;
end;
$$;
create trigger notifications_preserve_critical
before update of is_dismissed on public.notifications
for each row execute function public.preserve_critical_notifications();
revoke all on function public.preserve_critical_notifications() from public, anon, authenticated;

create function public.normalize_notification()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  preference public.notification_preferences%rowtype;
  request_row public.blood_requests%rowtype;
begin
  if new.related_entity_id is null then
    new.related_entity_id := new.related_record_id;
  end if;
  if new.related_record_id is null then
    new.related_record_id := new.related_entity_id;
  end if;
  if new.related_entity_type is null and new.related_record_id is not null then
    new.related_entity_type := case new.notification_type
      when 'membership' then 'membership'
      when 'donation' then 'donation'
      when 'request' then 'blood_request'
      when 'campaign' then 'campaign'
      else 'system'
    end;
  end if;
  if new.notification_type in ('membership', 'system') then
    new.is_dismissed := false;
  else
    select * into preference
    from public.notification_preferences
    where user_id = new.user_id;
    if found then
      new.is_dismissed := new.is_dismissed or not preference.in_app_enabled
        or (
          new.notification_type = 'request'
          and not preference.blood_request_enabled
        )
        or (
          new.notification_type = 'donation'
          and not preference.donation_enabled
        )
        or (
          new.notification_type = 'campaign'
          and not preference.community_enabled
        );
    end if;
  end if;

  if new.title_bn is null then
    new.title_bn := case new.title
      when 'Membership application received' then 'সদস্যতার আবেদন জমা হয়েছে'
      when 'Membership approved' then 'সদস্যপদ অনুমোদিত হয়েছে'
      when 'Membership rejected' then 'সদস্যপদ অনুমোদিত হয়নি'
      when 'Membership suspended' then 'সদস্যপদ স্থগিত করা হয়েছে'
      when 'Membership restored' then 'সদস্যপদ পুনর্বহাল হয়েছে'
      when 'Membership status updated' then 'সদস্যতার অবস্থা হালনাগাদ হয়েছে'
      when 'New membership application' then 'নতুন সদস্যতার আবেদন'
      when 'Donation received' then 'রক্তদানের তথ্য জমা হয়েছে'
      when 'Donation approved' then 'রক্তদানের তথ্য অনুমোদিত হয়েছে'
      when 'Donation not approved' then 'রক্তদানের তথ্য অনুমোদিত হয়নি'
      when 'Donation review note added' then 'রক্তদানের পর্যালোচনা নোট যোগ হয়েছে'
      when 'New donation awaiting verification' then 'নতুন রক্তদান যাচাইয়ের অপেক্ষায়'
      when 'Blood request submitted' then 'রক্তের অনুরোধ জমা হয়েছে'
      when 'New blood request awaiting review' then 'নতুন রক্তের অনুরোধ পর্যালোচনার অপেক্ষায়'
      when 'Blood request approved' then 'রক্তের অনুরোধ অনুমোদিত হয়েছে'
      when 'Blood request not approved' then 'রক্তের অনুরোধ অনুমোদিত হয়নি'
      when 'Donor response received' then 'দাতার সাড়া পাওয়া গেছে'
      when 'Blood request fulfilled' then 'রক্তের অনুরোধ পূরণ হয়েছে'
      when 'Blood request cancelled' then 'রক্তের অনুরোধ বাতিল হয়েছে'
      when 'Blood request expired' then 'রক্তের অনুরোধের সময় শেষ হয়েছে'
      when 'Blood request status changed' then 'রক্তের অনুরোধের অবস্থা হালনাগাদ হয়েছে'
      when 'Critical blood request' then 'জরুরি রক্তের অনুরোধ'
      when 'Urgent blood request' then 'জরুরি রক্তের অনুরোধ'
      when 'Blood request near your preferred location' then 'আপনার পছন্দের এলাকার রক্তের অনুরোধ'
      when 'Request assigned to you' then 'আপনাকে অনুরোধটি বরাদ্দ করা হয়েছে'
      when 'Moderator assigned to your request' then 'আপনার অনুরোধে মডারেটর বরাদ্দ হয়েছে'
      when 'Moderator accepted your request' then 'মডারেটর আপনার অনুরোধ গ্রহণ করেছেন'
      when 'Post approved' then 'পোস্ট অনুমোদিত হয়েছে'
      when 'Post not approved' then 'পোস্ট অনুমোদিত হয়নি'
      when 'Important administrative activity' then 'গুরুত্বপূর্ণ প্রশাসনিক কার্যক্রম'
      else new.title
    end;
  end if;
  if new.message_bn is null then
    new.message_bn := case new.notification_type
      when 'membership' then 'আপনার সদস্যতার অবস্থা দেখতে BU Blood Bank-এ সাইন ইন করুন।'
      when 'donation' then 'আপনার রক্তদানের যাচাইয়ের অগ্রগতি দেখতে অ্যাকাউন্টে সাইন ইন করুন।'
      when 'request' then 'বিস্তারিত ও সমন্বয়ের তথ্য দেখতে BU Blood Bank-এ সাইন ইন করুন।'
      when 'campaign' then 'কমিউনিটি কার্যক্রম দেখতে BU Blood Bank-এ সাইন ইন করুন।'
      else 'BU Blood Bank-এ নতুন কার্যক্রম হয়েছে।'
    end;
  end if;
  if new.notification_type = 'request'
     and new.title in (
       'Critical blood request',
       'Urgent blood request',
       'Blood request near your preferred location'
     )
     and new.related_entity_id is not null then
    select * into request_row
    from public.blood_requests
    where id = new.related_entity_id;
    if found then
      new.message_bn := request_row.blood_group || ' রক্তের প্রয়োজন · '
        || request_row.units::text || ' ইউনিট · ' || request_row.hospital
        || ', ' || request_row.location || ' · প্রয়োজন '
        || to_char(request_row.needed_by at time zone 'Asia/Dhaka', 'YYYY-MM-DD HH24:MI')
        || ' (বাংলাদেশ সময়)। এটি কেবল প্রাথমিক মিল; চিকিৎসাগত সামঞ্জস্য বা দানের যোগ্যতা নিশ্চিত করে না।';
    end if;
  end if;
  return new;
end;
$$;
create trigger notifications_normalize
before insert on public.notifications
for each row execute function public.normalize_notification();
revoke all on function public.normalize_notification() from public, anon, authenticated;

update public.notifications
set title_bn = case title
      when 'Membership application received' then 'সদস্যতার আবেদন জমা হয়েছে'
      when 'Membership approved' then 'সদস্যপদ অনুমোদিত হয়েছে'
      when 'Membership rejected' then 'সদস্যপদ অনুমোদিত হয়নি'
      when 'Membership suspended' then 'সদস্যপদ স্থগিত করা হয়েছে'
      when 'Membership restored' then 'সদস্যপদ পুনর্বহাল হয়েছে'
      when 'New membership application' then 'নতুন সদস্যতার আবেদন'
      when 'Donation received' then 'রক্তদানের তথ্য জমা হয়েছে'
      when 'Donation approved' then 'রক্তদানের তথ্য অনুমোদিত হয়েছে'
      when 'Donation not approved' then 'রক্তদানের তথ্য অনুমোদিত হয়নি'
      when 'Donation review note added' then 'রক্তদানের পর্যালোচনা নোট যোগ হয়েছে'
      when 'New donation awaiting verification' then 'নতুন রক্তদান যাচাইয়ের অপেক্ষায়'
      when 'Blood request submitted' then 'রক্তের অনুরোধ জমা হয়েছে'
      when 'New blood request awaiting review' then 'নতুন রক্তের অনুরোধ পর্যালোচনার অপেক্ষায়'
      when 'Blood request approved' then 'রক্তের অনুরোধ অনুমোদিত হয়েছে'
      when 'Blood request not approved' then 'রক্তের অনুরোধ অনুমোদিত হয়নি'
      when 'Donor response received' then 'দাতার সাড়া পাওয়া গেছে'
      when 'Blood request fulfilled' then 'রক্তের অনুরোধ পূরণ হয়েছে'
      when 'Blood request cancelled' then 'রক্তের অনুরোধ বাতিল হয়েছে'
      when 'Blood request expired' then 'রক্তের অনুরোধের সময় শেষ হয়েছে'
      when 'Critical blood request' then 'জরুরি রক্তের অনুরোধ'
      when 'Urgent blood request' then 'জরুরি রক্তের অনুরোধ'
      when 'Blood request near your preferred location' then 'আপনার পছন্দের এলাকার রক্তের অনুরোধ'
      when 'Request assigned to you' then 'আপনাকে অনুরোধটি বরাদ্দ করা হয়েছে'
      when 'Moderator assigned to your request' then 'আপনার অনুরোধে মডারেটর বরাদ্দ হয়েছে'
      when 'Moderator accepted your request' then 'মডারেটর আপনার অনুরোধ গ্রহণ করেছেন'
      when 'Membership status updated' then 'সদস্যতার অবস্থা হালনাগাদ হয়েছে'
      when 'Blood request status changed' then 'রক্তের অনুরোধের অবস্থা হালনাগাদ হয়েছে'
      when 'Post approved' then 'পোস্ট অনুমোদিত হয়েছে'
      when 'Post not approved' then 'পোস্ট অনুমোদিত হয়নি'
      when 'Important administrative activity' then 'গুরুত্বপূর্ণ প্রশাসনিক কার্যক্রম'
      else coalesce(title_bn, title)
    end,
    message_bn = case notification_type
      when 'membership' then 'আপনার সদস্যতার অবস্থা দেখতে BU Blood Bank-এ সাইন ইন করুন।'
      when 'donation' then 'আপনার রক্তদানের যাচাইয়ের অগ্রগতি দেখতে অ্যাকাউন্টে সাইন ইন করুন।'
      when 'request' then 'বিস্তারিত ও সমন্বয়ের তথ্য দেখতে BU Blood Bank-এ সাইন ইন করুন।'
      when 'campaign' then 'কমিউনিটি কার্যক্রম দেখতে BU Blood Bank-এ সাইন ইন করুন।'
      else 'BU Blood Bank-এ নতুন কার্যক্রম হয়েছে।'
    end
where title_bn is null or message_bn is null;

update public.notifications notification
set metadata = notification.metadata || jsonb_build_object(
  'status',
  coalesce(profile.membership_status, notification.metadata ->> 'status')
)
from public.profiles profile
where notification.notification_type = 'membership'
  and notification.related_entity_id = profile.id;

update public.notifications notification
set message_bn = request.blood_group || ' রক্তের প্রয়োজন · '
  || request.units::text || ' ইউনিট · ' || request.hospital
  || ', ' || request.location || ' · প্রয়োজন '
  || to_char(request.needed_by at time zone 'Asia/Dhaka', 'YYYY-MM-DD HH24:MI')
  || ' (বাংলাদেশ সময়)। এটি কেবল প্রাথমিক মিল; চিকিৎসাগত সামঞ্জস্য বা দানের যোগ্যতা নিশ্চিত করে না।'
from public.blood_requests request
where notification.related_entity_type = 'blood_request'
  and notification.related_entity_id = request.id
  and notification.title in (
    'Critical blood request',
    'Urgent blood request',
    'Blood request near your preferred location'
  );

create table public.notification_email_outbox (
  id uuid primary key default gen_random_uuid(),
  notification_id uuid not null unique
    references public.notifications (id) on delete cascade,
  status text not null default 'pending'
    check (status in ('pending', 'sending', 'sent', 'failed', 'suppressed')),
  attempts integer not null default 0 check (attempts between 0 and 5),
  next_attempt_at timestamptz not null default now(),
  provider_message_id text,
  last_error text check (last_error is null or char_length(last_error) <= 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index notification_email_outbox_due_idx
  on public.notification_email_outbox (next_attempt_at, created_at)
  where status in ('pending', 'sending');
alter table public.notification_email_outbox enable row level security;
revoke all on public.notification_email_outbox from public, anon, authenticated, service_role;
grant select, update on public.notification_email_outbox to service_role;
grant select on public.notifications, public.profiles, public.notification_preferences to service_role;

create function public.queue_notification_email()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  preference public.notification_preferences%rowtype;
begin
  if not exists (
    select 1
    from auth.users auth_user
    where auth_user.id = new.user_id
      and auth_user.email_confirmed_at is not null
  ) then
    return new;
  end if;

  if new.notification_type in ('membership', 'system') then
    insert into public.notification_email_outbox (notification_id)
    values (new.id)
    on conflict (notification_id) do nothing;
    return new;
  end if;

  select * into preference
  from public.notification_preferences
  where user_id = new.user_id;

  if not found or not preference.email_enabled then
    return new;
  end if;
  if new.notification_type = 'request' and not preference.blood_request_enabled then
    return new;
  end if;
  if new.notification_type = 'donation' and not preference.donation_enabled then
    return new;
  end if;
  if new.notification_type = 'campaign' and not preference.community_enabled then
    return new;
  end if;
  insert into public.notification_email_outbox (notification_id)
  values (new.id)
  on conflict (notification_id) do nothing;
  return new;
end;
$$;
create trigger notifications_queue_email
after insert on public.notifications
for each row execute function public.queue_notification_email();
revoke all on function public.queue_notification_email() from public, anon, authenticated;

create function public.claim_notification_emails(batch_size integer default 20)
returns table (
  outbox_id uuid,
  notification_id uuid,
  recipient_email text,
  locale text,
  title text,
  title_bn text,
  message text,
  message_bn text,
  entity_type text,
  entity_id uuid,
  attempts integer
)
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.notification_email_outbox outbox
  set status = 'suppressed',
      last_error = 'Recipient email is unverified or email preferences are disabled.',
      updated_at = now()
  from public.notifications notification
  left join auth.users auth_user on auth_user.id = notification.user_id
  left join public.notification_preferences preference on preference.user_id = notification.user_id
  where outbox.notification_id = notification.id
    and outbox.status in ('pending', 'sending')
    and (
      outbox.status = 'pending'
      or outbox.updated_at < now() - interval '10 minutes'
    )
    and (
      auth_user.id is null
      or auth_user.email_confirmed_at is null
      or (
        notification.notification_type not in ('membership', 'system')
        and (
          preference.email_enabled is distinct from true
          or (notification.notification_type = 'request' and not preference.blood_request_enabled)
          or (notification.notification_type = 'donation' and not preference.donation_enabled)
          or (notification.notification_type = 'campaign' and not preference.community_enabled)
        )
      )
    );

  update public.notification_email_outbox
  set status = 'failed',
      last_error = coalesce(last_error, 'Delivery worker stopped before recording a result.'),
      updated_at = now()
  where status = 'sending'
    and attempts >= 5
    and updated_at < now() - interval '10 minutes';

  return query
  with candidates as (
    select outbox.id
    from public.notification_email_outbox outbox
    where (
      (
        outbox.status = 'pending'
        and outbox.next_attempt_at <= now()
      ) or (
        outbox.status = 'sending'
        and outbox.updated_at < now() - interval '10 minutes'
        and outbox.attempts < 5
      )
    )
    and exists (
      select 1
      from public.notifications notification
      join auth.users auth_user
        on auth_user.id = notification.user_id
       and auth_user.email_confirmed_at is not null
      left join public.notification_preferences preference
        on preference.user_id = notification.user_id
      where notification.id = outbox.notification_id
        and (
          notification.notification_type in ('membership', 'system')
          or (
            preference.email_enabled is true
            and (notification.notification_type <> 'request' or preference.blood_request_enabled)
            and (notification.notification_type <> 'donation' or preference.donation_enabled)
            and (notification.notification_type <> 'campaign' or preference.community_enabled)
          )
        )
    )
    order by outbox.next_attempt_at, outbox.created_at
    for update skip locked
    limit greatest(1, least(coalesce(batch_size, 20), 50))
  ), claimed as (
    update public.notification_email_outbox outbox
    set status = 'sending',
        attempts = outbox.attempts + 1,
        updated_at = now()
    from candidates
    where outbox.id = candidates.id
    returning outbox.id, outbox.notification_id, outbox.attempts
  )
  select claimed.id,
         notification.id,
         auth_user.email,
         coalesce(preference.locale, 'en'),
         notification.title,
         notification.title_bn,
         notification.message,
         notification.message_bn,
         notification.related_entity_type,
         notification.related_entity_id,
         claimed.attempts
  from claimed
  join public.notifications notification on notification.id = claimed.notification_id
  join auth.users auth_user
    on auth_user.id = notification.user_id
   and auth_user.email_confirmed_at is not null
  left join public.notification_preferences preference
    on preference.user_id = notification.user_id;
end;
$$;

create function public.record_notification_email_result(
  target_outbox_id uuid,
  delivery_succeeded boolean,
  message_id text default null,
  failure_reason text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  attempt_count integer;
begin
  select attempts into attempt_count
  from public.notification_email_outbox
  where id = target_outbox_id
  for update;
  if not found then raise exception 'Email delivery record was not found.'; end if;
  if delivery_succeeded then
    update public.notification_email_outbox
    set status = 'sent',
        provider_message_id = left(message_id, 200),
        last_error = null,
        updated_at = now()
    where id = target_outbox_id;
  else
    update public.notification_email_outbox
    set status = case when attempt_count >= 5 then 'failed' else 'pending' end,
        next_attempt_at = now() + make_interval(
          mins => least(60, power(2, greatest(attempt_count - 1, 0))::integer)
        ),
        last_error = left(coalesce(failure_reason, 'Email provider rejected the message.'), 1000),
        updated_at = now()
    where id = target_outbox_id;
  end if;
end;
$$;
revoke all on function public.claim_notification_emails(integer) from public, anon, authenticated;
revoke all on function public.record_notification_email_result(uuid, boolean, text, text) from public, anon, authenticated;
grant execute on function public.claim_notification_emails(integer) to service_role;
grant execute on function public.record_notification_email_result(uuid, boolean, text, text) to service_role;

create function public.notify_pending_membership()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.membership_status <> 'pending' then return new; end if;
  insert into public.notifications (
    user_id, title, message, notification_type, related_record_id,
    related_entity_type, related_entity_id, dedupe_key, metadata
  )
  values (
    new.id,
    'Membership application received',
    'Your application is pending university membership review.',
    'membership',
    new.id,
    'membership',
    new.id,
    'membership-application-received:' || new.id::text,
    jsonb_build_object('status', 'pending')
  )
  on conflict (dedupe_key) where dedupe_key is not null do nothing;
  insert into public.notifications (
    user_id, title, message, notification_type, related_record_id,
    related_entity_type, related_entity_id, dedupe_key, metadata
  )
  select profile.id,
         'New membership application',
         'A university membership application is waiting for review.',
         'membership',
         new.id,
         'membership',
         new.id,
         'membership-application:' || new.id::text || ':' || profile.id::text,
         jsonb_build_object('status', 'pending')
  from public.profiles profile
  where profile.role in ('admin', 'super_admin')
    and profile.membership_status = 'approved'
  on conflict (dedupe_key) where dedupe_key is not null do nothing;
  return new;
end;
$$;
create trigger profiles_notify_pending_membership
after insert on public.profiles
for each row execute function public.notify_pending_membership();
revoke all on function public.notify_pending_membership() from public, anon, authenticated;

create function public.notify_membership_status_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  notification_title text;
begin
  if old.membership_status is not distinct from new.membership_status then
    return new;
  end if;
  notification_title := case new.membership_status
    when 'approved' then case
      when old.membership_status in ('rejected', 'suspended') then 'Membership restored'
      else 'Membership approved'
    end
    when 'rejected' then 'Membership rejected'
    when 'suspended' then 'Membership suspended'
    when 'pending' then 'Membership restored'
    else 'Membership status updated'
  end;
  insert into public.notifications (
    user_id, title, message, notification_type, related_record_id,
    related_entity_type, related_entity_id, dedupe_key, metadata
  )
  values (
    new.id,
    notification_title,
    'Your membership status changed. Sign in to view your account access.',
    'membership',
    new.id,
    'membership',
    new.id,
    'membership-status:' || new.id::text || ':' || new.membership_status || ':' || new.updated_at::text,
    jsonb_build_object('status', new.membership_status)
  )
  on conflict (dedupe_key) where dedupe_key is not null do nothing;
  return new;
end;
$$;
create trigger profiles_notify_membership_status
after update of membership_status on public.profiles
for each row execute function public.notify_membership_status_change();
revoke all on function public.notify_membership_status_change() from public, anon, authenticated;

create function public.notify_admins_new_donation()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.notifications (
    user_id, title, message, notification_type, related_record_id,
    related_entity_type, related_entity_id, dedupe_key
  )
  select profile.id,
         'New donation awaiting verification',
         'A member submitted a donation record for review.',
         'donation',
         new.id,
         'donation',
         new.id,
         'donation-review-queue:' || new.id::text || ':' || profile.id::text
  from public.profiles profile
  where profile.role in ('admin', 'super_admin')
    and profile.membership_status = 'approved'
  on conflict (dedupe_key) where dedupe_key is not null do nothing;
  return new;
end;
$$;
create trigger donation_records_notify_admins
after insert on public.donation_records
for each row execute function public.notify_admins_new_donation();
revoke all on function public.notify_admins_new_donation() from public, anon, authenticated;

create function public.notify_new_blood_request()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status <> 'pending_review' then return new; end if;
  insert into public.notifications (
    user_id, title, message, notification_type, related_record_id,
    related_entity_type, related_entity_id, dedupe_key
  )
  values (
    new.requester_id,
    'Blood request submitted',
    'Your request is private while administrators review it.',
    'request',
    new.id,
    'blood_request',
    new.id,
    'blood-request-submitted:' || new.id::text
  )
  on conflict (dedupe_key) where dedupe_key is not null do nothing;
  insert into public.notifications (
    user_id, title, message, notification_type, related_record_id,
    related_entity_type, related_entity_id, dedupe_key
  )
  select profile.id,
         'New blood request awaiting review',
         'A member submitted a blood request for administrative review.',
         'request',
         new.id,
         'blood_request',
         new.id,
         'blood-request-review-queue:' || new.id::text || ':' || profile.id::text
  from public.profiles profile
  where profile.role in ('admin', 'super_admin')
    and profile.membership_status = 'approved'
  on conflict (dedupe_key) where dedupe_key is not null do nothing;
  return new;
end;
$$;
create trigger blood_requests_notify_new
after insert on public.blood_requests
for each row execute function public.notify_new_blood_request();
revoke all on function public.notify_new_blood_request() from public, anon, authenticated;

create function public.notify_blood_request_status_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  event_title text;
  event_message text;
begin
  if old.status is not distinct from new.status
     or new.status in ('finding_donors', 'rejected', 'pending_review', 'draft') then
    return new;
  end if;
  event_title := case new.status
    when 'fulfilled' then 'Blood request fulfilled'
    when 'cancelled' then 'Blood request cancelled'
    when 'expired' then 'Blood request expired'
    else 'Blood request status changed'
  end;
  event_message := case new.status
    when 'fulfilled' then 'This request has been marked fulfilled. Donors can no longer respond.'
    when 'cancelled' then 'This request has been cancelled and is no longer active.'
    when 'expired' then 'The requested deadline passed. This request is no longer active.'
    else 'The status of your blood request changed.'
  end;
  insert into public.notifications (
    user_id, title, message, notification_type, related_record_id,
    related_entity_type, related_entity_id, dedupe_key, metadata
  )
  select recipient.user_id,
         event_title,
         event_message,
         'request',
         new.id,
         'blood_request',
         new.id,
         'blood-request-status:' || new.id::text || ':' || new.status || ':'
           || recipient.user_id::text || ':' || new.updated_at::text,
         jsonb_build_object('status', new.status)
  from (
    select new.requester_id as user_id
    union
    select assignment.moderator_id
    from public.blood_request_moderators assignment
    where assignment.request_id = new.id
      and new.status in ('fulfilled', 'cancelled', 'expired')
    union
    select donor.user_id
    from public.blood_request_matches matched
    join public.donor_profiles donor on donor.id = matched.donor_id
    where matched.request_id = new.id
      and new.status in ('fulfilled', 'cancelled', 'expired')
  ) recipient
  on conflict (dedupe_key) where dedupe_key is not null do nothing;
  return new;
end;
$$;
create trigger blood_requests_notify_status_change
after update of status on public.blood_requests
for each row execute function public.notify_blood_request_status_change();
revoke all on function public.notify_blood_request_status_change() from public, anon, authenticated;

create function public.notify_moderator_assignment()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  request_author_id uuid;
begin
  select requester_id into request_author_id
  from public.blood_requests
  where id = new.request_id;
  insert into public.notifications (
    user_id, title, message, notification_type, related_record_id,
    related_entity_type, related_entity_id, dedupe_key
  )
  values (
    new.moderator_id,
    'Request assigned to you',
    'A blood request was assigned to you for coordination.',
    'request',
    new.request_id,
    'moderator_assignment',
    new.request_id,
    'blood-request-assigned:' || new.request_id::text || ':' || new.moderator_id::text
  )
  on conflict (dedupe_key) where dedupe_key is not null do nothing;
  if request_author_id is not null then
    insert into public.notifications (
      user_id, title, message, notification_type, related_record_id,
      related_entity_type, related_entity_id, dedupe_key
    )
    values (
      request_author_id,
      'Moderator assigned to your request',
      'A moderator is now assigned to help coordinate your blood request.',
      'request',
      new.request_id,
      'moderator_assignment',
      new.request_id,
      'blood-request-moderator-assigned:' || new.request_id::text || ':' || new.moderator_id::text
    )
    on conflict (dedupe_key) where dedupe_key is not null do nothing;
  end if;
  return new;
end;
$$;
create trigger blood_request_moderators_notify_assignment
after insert on public.blood_request_moderators
for each row execute function public.notify_moderator_assignment();
revoke all on function public.notify_moderator_assignment() from public, anon, authenticated;

alter table public.blood_request_moderators
  add column accepted_at timestamptz;

create function public.moderator_accept_blood_request_assignment(target_request_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.current_user_is_assigned_request_moderator(target_request_id) then
    raise exception 'Only the assigned moderator can accept this request.';
  end if;
  update public.blood_request_moderators
  set accepted_at = coalesce(accepted_at, now())
  where request_id = target_request_id
    and moderator_id = (select auth.uid());
  if not found then raise exception 'The moderator assignment was not found.'; end if;
end;
$$;
revoke all on function public.moderator_accept_blood_request_assignment(uuid) from public, anon;
grant execute on function public.moderator_accept_blood_request_assignment(uuid) to authenticated;

create function public.notify_moderator_assignment_accepted()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  request_author_id uuid;
begin
  if old.accepted_at is not distinct from new.accepted_at or new.accepted_at is null then
    return new;
  end if;
  select requester_id into request_author_id
  from public.blood_requests
  where id = new.request_id;
  if request_author_id is not null then
    insert into public.notifications (
      user_id, title, message, notification_type, related_record_id,
      related_entity_type, related_entity_id, dedupe_key
    )
    values (
      request_author_id,
      'Moderator accepted your request',
      'The assigned moderator accepted the coordination assignment.',
      'request',
      new.request_id,
      'moderator_assignment',
      new.request_id,
      'blood-request-assignment-accepted:' || new.request_id::text || ':' || new.moderator_id::text
    )
    on conflict (dedupe_key) where dedupe_key is not null do nothing;
  end if;
  return new;
end;
$$;
create trigger blood_request_moderators_notify_accepted
after update of accepted_at on public.blood_request_moderators
for each row execute function public.notify_moderator_assignment_accepted();
revoke all on function public.notify_moderator_assignment_accepted() from public, anon, authenticated;

create function public.notify_super_admin_important_activity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.action not in (
    'member_access_updated',
    'blood_request_moderator_assigned'
  )
    and new.action not like 'blood_request_status_%'
    and new.action not like 'donation_%'
    and new.action not like 'community_%' then
    return new;
  end if;

  insert into public.notifications (
    user_id, title, message, notification_type, related_record_id,
    related_entity_type, related_entity_id, dedupe_key,
    metadata
  )
  select profile.id,
         'Important administrative activity',
         'A platform action was recorded. Review the administrative activity log.',
         'system',
         new.entity_id,
         'system',
         new.entity_id,
         'super-admin-activity:' || new.id::text || ':' || profile.id::text,
         jsonb_build_object('action', new.action, 'entity_type', new.entity_type)
  from public.profiles profile
  where profile.role = 'super_admin'
  on conflict (dedupe_key) where dedupe_key is not null do nothing;
  return new;
end;
$$;
create trigger audit_logs_notify_super_admin
after insert on public.audit_logs
for each row execute function public.notify_super_admin_important_activity();
revoke all on function public.notify_super_admin_important_activity() from public, anon, authenticated;

alter table public.blood_requests
  add column expired_at timestamptz;

create function public.set_blood_request_expired_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status = 'expired' and old.status is distinct from 'expired' then
    new.expired_at := coalesce(new.expired_at, now());
    new.reviewed_at := coalesce(new.reviewed_at, now());
  end if;
  return new;
end;
$$;
create trigger blood_requests_set_expired_at
before update of status on public.blood_requests
for each row execute function public.set_blood_request_expired_at();
revoke all on function public.set_blood_request_expired_at() from public, anon, authenticated;

create function public.expire_overdue_blood_requests()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  expired_count integer;
begin
  with expired as (
    update public.blood_requests request
    set status = 'expired',
        expired_at = coalesce(request.expired_at, now()),
        reviewed_at = coalesce(request.reviewed_at, now()),
        updated_at = now()
    where request.status in ('draft', 'pending_review', 'finding_donors', 'donors_contacted')
      and request.needed_by <= now()
    returning request.id
  )
  select count(*)::integer into expired_count from expired;
  update public.blood_request_matches matched
  set is_active = false
  where matched.is_active
    and matched.request_id in (
      select request.id from public.blood_requests request
      where request.status = 'expired' and request.expired_at is not null
    );
  return coalesce(expired_count, 0);
end;
$$;
revoke all on function public.expire_overdue_blood_requests() from public, anon, authenticated;
grant execute on function public.expire_overdue_blood_requests() to service_role;

create function public.get_super_admin_operations(
  from_time timestamptz default now() - interval '30 days',
  to_time timestamptz default now()
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  result jsonb;
begin
  if not public.current_user_is_super_admin() then
    raise exception 'Super Admin permission is required.';
  end if;
  if from_time is null or to_time is null or from_time > to_time
     or to_time > now() + interval '1 minute'
     or from_time < to_time - interval '366 days' then
    raise exception 'The requested reporting date range is invalid.';
  end if;

  select jsonb_build_object(
    'notifications_generated',
      (select count(*) from public.notifications n
       where n.created_at >= from_time and n.created_at <= to_time),
    'unread_notifications',
      (select count(*) from public.notifications n
       where not n.is_read and not n.is_dismissed),
    'email_sent',
      (select count(*) from public.notification_email_outbox e
       where e.status = 'sent' and e.updated_at >= from_time and e.updated_at <= to_time),
    'email_failed',
      (select count(*) from public.notification_email_outbox e
       where e.status = 'failed' and e.updated_at >= from_time and e.updated_at <= to_time),
    'email_pending',
      (select count(*) from public.notification_email_outbox e
       where e.status in ('pending', 'sending')),
    'expired_requests',
      (select count(*) from public.blood_requests r
       where r.status = 'expired' and r.expired_at >= from_time and r.expired_at <= to_time),
    'active_requests',
      (select count(*) from public.blood_requests r
       where r.status in ('finding_donors', 'donors_contacted') and r.needed_by > now()),
    'requests_awaiting_moderation',
      (select count(*) from public.blood_requests r where r.status = 'pending_review'),
    'recent_notification_activity',
      coalesce((
        select jsonb_agg(jsonb_build_object(
          'title', notification.title,
          'notification_type', notification.notification_type,
          'created_at', notification.created_at,
          'related_entity_type', notification.related_entity_type
        ) order by notification.created_at desc)
        from (
          select n.title, n.notification_type, n.created_at, n.related_entity_type
          from public.notifications n
          where n.created_at >= from_time and n.created_at <= to_time
          order by n.created_at desc
          limit 12
        ) notification
      ), '[]'::jsonb),
    'recent_actions',
      coalesce((
        select jsonb_agg(jsonb_build_object(
          'action', action,
          'entity_type', entity_type,
          'entity_id', entity_id,
          'created_at', created_at
        ) order by created_at desc)
        from (
          select log.action, log.entity_type, log.entity_id, log.created_at
          from public.audit_logs log
          where log.created_at >= from_time and log.created_at <= to_time
          order by log.created_at desc
          limit 12
        ) recent
      ), '[]'::jsonb)
  ) into result;
  return result;
end;
$$;
revoke all on function public.get_super_admin_operations(timestamptz, timestamptz) from public, anon;
grant execute on function public.get_super_admin_operations(timestamptz, timestamptz) to authenticated;

do $$
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    raise exception 'The Supabase Realtime publication is unavailable.';
  end if;
  if not exists (
       select 1
       from pg_publication_tables
       where pubname = 'supabase_realtime'
         and schemaname = 'public'
         and tablename = 'notifications'
  ) then
    alter publication supabase_realtime add table public.notifications;
  end if;
end;
$$;

create extension if not exists pg_cron with schema pg_catalog;
do $$
declare
  existing_job bigint;
begin
  select jobid into existing_job from cron.job
  where jobname = 'bu-blood-bank-expire-requests';
  if existing_job is not null then
    perform cron.unschedule(existing_job);
  end if;
  perform cron.schedule(
    'bu-blood-bank-expire-requests',
    '*/5 * * * *',
    'select public.expire_overdue_blood_requests();'
  );
end;
$$;
