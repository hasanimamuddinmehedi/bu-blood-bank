begin;

create temporary table pgtap_test_output (result text);
grant insert, select on pgtap_test_output to authenticated;
create extension if not exists pgtap with schema extensions;
select extensions.plan(29);

insert into pgtap_test_output select * from extensions.ok(
  (select relrowsecurity from pg_class where oid = 'public.notifications'::regclass),
  'notifications keep row-level security enabled'
);
insert into pgtap_test_output select * from extensions.ok(
  (select relrowsecurity from pg_class where oid = 'public.notification_preferences'::regclass),
  'notification preferences use row-level security'
);
insert into pgtap_test_output select * from extensions.ok(
  (select relrowsecurity from pg_class where oid = 'public.notification_email_outbox'::regclass),
  'email delivery records use row-level security'
);
insert into pgtap_test_output select * from extensions.ok(
  not has_table_privilege('authenticated', 'public.notifications', 'INSERT'),
  'authenticated members cannot create notifications'
);
insert into pgtap_test_output select * from extensions.ok(
  not has_table_privilege('authenticated', 'public.notification_email_outbox', 'SELECT'),
  'members cannot read email delivery records'
);
insert into pgtap_test_output select * from extensions.ok(
  not has_function_privilege('authenticated', 'public.expire_overdue_blood_requests()', 'EXECUTE'),
  'only the scheduled service can expire requests'
);
insert into pgtap_test_output select * from extensions.ok(
  not has_function_privilege('authenticated', 'public.claim_notification_emails(integer)', 'EXECUTE'),
  'members cannot claim email jobs'
);
insert into pgtap_test_output select * from extensions.ok(
  has_function_privilege('service_role', 'public.claim_notification_emails(integer)', 'EXECUTE'),
  'the trusted worker can claim email jobs'
);
insert into pgtap_test_output select * from extensions.ok(
  exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'notifications'
  ),
  'notifications are enabled for Realtime'
);

insert into auth.users (
  id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_user_meta_data, created_at, updated_at
)
values
  (
    '00000000-0000-4000-8000-000000000061',
    'authenticated', 'authenticated', 'phase5-notify-one@example.invalid', '',
    now(), jsonb_build_object(
      'full_name', 'Phase Five Member One',
      'phone', '01234567061',
      'department', 'Computer Science',
      'program', 'BSc CSE',
      'member_type', 'student',
      'student_id', 'P5-N-061',
      'blood_group', 'A+'
    ), now(), now()
  ),
  (
    '00000000-0000-4000-8000-000000000062',
    'authenticated', 'authenticated', 'phase5-notify-two@example.invalid', '',
    now(), jsonb_build_object(
      'full_name', 'Phase Five Member Two',
      'phone', '01234567062',
      'department', 'Computer Science',
      'program', 'BSc CSE',
      'member_type', 'student',
      'student_id', 'P5-N-062',
      'blood_group', 'O+'
    ), now(), now()
  ),
  (
    '00000000-0000-4000-8000-000000000063',
    'authenticated', 'authenticated', 'phase5-notify-admin@example.invalid', '',
    now(), jsonb_build_object(
      'full_name', 'Phase Five Test Admin',
      'phone', '01234567063',
      'department', 'Administration',
      'program', 'University Staff',
      'member_type', 'staff',
      'blood_group', 'B+'
    ), now(), now()
  );

update public.profiles
set membership_status = 'approved'
where id in (
  '00000000-0000-4000-8000-000000000061',
  '00000000-0000-4000-8000-000000000062',
  '00000000-0000-4000-8000-000000000063'
);
update public.profiles
set role = 'admin'
where id = '00000000-0000-4000-8000-000000000063';

insert into pgtap_test_output select * from extensions.is(
  (select count(*)::integer from public.profiles
   where id in (
     '00000000-0000-4000-8000-000000000061',
     '00000000-0000-4000-8000-000000000062',
     '00000000-0000-4000-8000-000000000063'
   )),
  3,
  'auth fixtures create exactly one linked profile per account'
);

insert into public.notifications (
  id, user_id, title, message, notification_type, dedupe_key
)
values
  (
    '00000000-0000-4000-8000-000000000071',
    '00000000-0000-4000-8000-000000000061',
    'Blood request submitted',
    'Your request is waiting for review.',
    'request',
    'phase5-test-notification-061'
  ),
  (
    '00000000-0000-4000-8000-000000000072',
    '00000000-0000-4000-8000-000000000062',
    'Membership approved',
    'Your membership status changed.',
    'membership',
    'phase5-test-notification-062'
  );

insert into public.notification_preferences (user_id, locale)
values ('00000000-0000-4000-8000-000000000062', 'en');

insert into public.notifications (
  user_id, title, message, notification_type, dedupe_key
)
values (
  '00000000-0000-4000-8000-000000000061',
  'Blood request submitted',
  'Retry of the same event.',
  'request',
  'phase5-test-notification-061'
)
on conflict (dedupe_key) where dedupe_key is not null do nothing;
insert into pgtap_test_output select * from extensions.is(
  (select count(*)::integer from public.notifications
   where dedupe_key = 'phase5-test-notification-061'),
  1,
  'notification retries with the same event key do not create duplicates'
);

insert into pgtap_test_output select * from extensions.is(
  (select title_bn from public.notifications where id = '00000000-0000-4000-8000-000000000071'),
  'রক্তের অনুরোধ জমা হয়েছে',
  'notification records include a Bengali title'
);
insert into pgtap_test_output select * from extensions.is(
  (select count(*)::integer from public.notification_email_outbox
   where notification_id = '00000000-0000-4000-8000-000000000071'),
  0,
  'email is opt-in for ordinary notifications by default'
);
insert into pgtap_test_output select * from extensions.is(
  (select count(*)::integer from public.notification_email_outbox
   where notification_id = '00000000-0000-4000-8000-000000000072'),
  1,
  'essential membership email cannot be silently disabled'
);

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000061', true);
select set_config('request.jwt.claim.role', 'authenticated', true);
insert into pgtap_test_output select * from extensions.is(
  (select count(*)::integer from public.notifications
   where id = '00000000-0000-4000-8000-000000000071'),
  1,
  'members can read their own notification'
);
insert into pgtap_test_output select * from extensions.is(
  (select count(*)::integer from public.notifications
   where user_id = '00000000-0000-4000-8000-000000000062'),
  0,
  'another member notification remains private'
);
update public.notifications
set is_read = true
where id = '00000000-0000-4000-8000-000000000071';
insert into pgtap_test_output select * from extensions.ok(
  (select is_read and read_at is not null
   from public.notifications where id = '00000000-0000-4000-8000-000000000071'),
  'marking a notification read records its timestamp'
);
update public.notifications
set is_read = true
where id = '00000000-0000-4000-8000-000000000072';
insert into public.notification_preferences (user_id, locale, email_enabled)
values ('00000000-0000-4000-8000-000000000061', 'bn', true);
insert into pgtap_test_output select * from extensions.is(
  (select locale from public.notification_preferences
   where user_id = '00000000-0000-4000-8000-000000000061'),
  'bn',
  'members can save their own language and preferences'
);
insert into pgtap_test_output select * from extensions.is(
  (select count(*)::integer from public.notification_preferences
   where user_id = '00000000-0000-4000-8000-000000000062'),
  0,
  'members cannot read another member notification preferences'
);
reset role;
insert into pgtap_test_output select * from extensions.ok(
  not (select is_read from public.notifications where id = '00000000-0000-4000-8000-000000000072'),
  'a member cannot mark another member notification read'
);

insert into public.notifications (
  id, user_id, title, message, notification_type, dedupe_key
)
values (
  '00000000-0000-4000-8000-000000000073',
  '00000000-0000-4000-8000-000000000061',
  'Blood request submitted',
  'Your request is waiting for review.',
  'request',
  'phase5-test-notification-061-email'
);
update public.notification_preferences
set email_enabled = false
where user_id = '00000000-0000-4000-8000-000000000061';
select count(*) from public.claim_notification_emails(10);
insert into pgtap_test_output select * from extensions.is(
  (select status from public.notification_email_outbox
   where notification_id = '00000000-0000-4000-8000-000000000073'),
  'suppressed',
  'email jobs respect preferences changed after notification creation'
);

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000062', true);
select set_config('request.jwt.claim.role', 'authenticated', true);
update public.notifications
set is_dismissed = true
where id = '00000000-0000-4000-8000-000000000072';
reset role;
insert into pgtap_test_output select * from extensions.ok(
  not (select is_dismissed from public.notifications where id = '00000000-0000-4000-8000-000000000072'),
  'critical membership notices cannot be dismissed'
);

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000063', true);
select set_config('request.jwt.claim.role', 'authenticated', true);
insert into pgtap_test_output select * from extensions.is(
  (select count(*)::integer from public.notifications
   where user_id = '00000000-0000-4000-8000-000000000061'),
  0,
  'administrators cannot read another user notification content'
);
reset role;

insert into public.blood_requests (
  id, requester_id, blood_group, units, hospital, location, needed_by,
  urgency, is_urgent, status, reviewed_at
)
values (
  '00000000-0000-4000-8000-000000000081',
  '00000000-0000-4000-8000-000000000061',
  'A+', 1, 'Phase Five Test Hospital', 'Bandarban',
  now() - interval '1 hour', 'normal', false, 'finding_donors', now() - interval '2 hours'
);
insert into public.blood_request_matches (
  request_id, donor_id, compatibility_reason
)
values (
  '00000000-0000-4000-8000-000000000081',
  (select id from public.donor_profiles where user_id = '00000000-0000-4000-8000-000000000062'),
  'Test-only preliminary match.'
);

insert into pgtap_test_output select * from extensions.is(
  public.expire_overdue_blood_requests(),
  1,
  'the scheduled expiration process expires an overdue active request'
);
insert into pgtap_test_output select * from extensions.is(
  public.expire_overdue_blood_requests(),
  0,
  're-running expiration is idempotent'
);
insert into pgtap_test_output select * from extensions.ok(
  (select status = 'expired' and expired_at is not null
   from public.blood_requests where id = '00000000-0000-4000-8000-000000000081'),
  'expiration timestamp and history are persisted'
);
insert into pgtap_test_output select * from extensions.ok(
  not (select is_active from public.blood_request_matches
       where request_id = '00000000-0000-4000-8000-000000000081'),
  'expired requests have no active donor matches'
);
insert into pgtap_test_output select * from extensions.is(
  (select count(*)::integer from public.notifications
   where user_id = '00000000-0000-4000-8000-000000000061'
     and related_entity_id = '00000000-0000-4000-8000-000000000081'
     and title = 'Blood request expired'),
  1,
  'expiration creates one idempotent requester notification'
);

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000062', true);
select set_config('request.jwt.claim.role', 'authenticated', true);
insert into pgtap_test_output select * from extensions.throws_ok(
  $$select public.submit_blood_request_response(
    '00000000-0000-4000-8000-000000000081',
    'interested',
    false
  )$$,
  'P0001',
  'No active preliminary match was found.',
  'expired requests cannot receive donor responses'
);
reset role;

select * from pgtap_test_output;
select * from extensions.finish();
rollback;
