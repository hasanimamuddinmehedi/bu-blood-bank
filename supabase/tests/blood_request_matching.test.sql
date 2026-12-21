begin;

create temporary table pgtap_test_output (result text);
grant insert, select on pgtap_test_output to authenticated;
select extensions.plan(28);

insert into auth.users (
  id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_user_meta_data, created_at, updated_at
)
values
  (
    '00000000-0000-4000-8000-000000000021',
    'authenticated', 'authenticated', 'request-owner@example.invalid', '',
    now(), jsonb_build_object(
      'full_name', 'Request Owner',
      'phone', '01234567021',
      'department', 'Computer Science',
      'program', 'BSc CSE',
      'member_type', 'student',
      'student_id', 'REQ-TEST-021',
      'blood_group', 'A+'
    ), now(), now()
  ),
  (
    '00000000-0000-4000-8000-000000000022',
    'authenticated', 'authenticated', 'request-donor@example.invalid', '',
    now(), jsonb_build_object(
      'full_name', 'Preliminary Donor',
      'phone', '01234567022',
      'department', 'Computer Science',
      'program', 'BSc CSE',
      'member_type', 'student',
      'student_id', 'REQ-TEST-022',
      'blood_group', 'O+'
    ), now(), now()
  ),
  (
    '00000000-0000-4000-8000-000000000023',
    'authenticated', 'authenticated', 'request-admin@example.invalid', '',
    now(), jsonb_build_object(
      'full_name', 'Request Admin',
      'phone', '01234567023',
      'department', 'Administration',
      'program', 'University Staff',
      'member_type', 'staff',
      'blood_group', 'O+'
    ), now(), now()
  ),
  (
    '00000000-0000-4000-8000-000000000024',
    'authenticated', 'authenticated', 'request-moderator@example.invalid', '',
    now(), jsonb_build_object(
      'full_name', 'Request Moderator',
      'phone', '01234567024',
      'department', 'Computer Science',
      'program', 'BSc CSE',
      'member_type', 'student',
      'student_id', 'REQ-TEST-024',
      'blood_group', 'B+'
    ), now(), now()
  );

update public.profiles
set membership_status = 'approved'
where id in (
  '00000000-0000-4000-8000-000000000021',
  '00000000-0000-4000-8000-000000000022',
  '00000000-0000-4000-8000-000000000023',
  '00000000-0000-4000-8000-000000000024'
);
update public.profiles
set role = 'admin'
where id = '00000000-0000-4000-8000-000000000023';
update public.profiles
set role = 'moderator'
where id = '00000000-0000-4000-8000-000000000024';
update public.donor_profiles
set availability_status = 'available'
where user_id = '00000000-0000-4000-8000-000000000022';

insert into pgtap_test_output select * from extensions.is(
  public.blood_group_preliminary_compatible('A+', 'O+'),
  true,
  'the preliminary filter accepts O positive for an A positive request'
);
insert into pgtap_test_output select * from extensions.is(
  public.blood_group_preliminary_compatible('A-', 'O+'),
  false,
  'the preliminary filter respects Rh-negative requests'
);
insert into pgtap_test_output select * from extensions.is(
  public.blood_group_preliminary_compatible('O+', 'A+'),
  false,
  'the preliminary filter does not match incompatible ABO groups'
);

insert into pgtap_test_output select * from extensions.is(
  (select count(*)::integer from public.donor_profiles
    where user_id in (
      '00000000-0000-4000-8000-000000000021',
      '00000000-0000-4000-8000-000000000022'
    )),
  2,
  'registered members have donor profiles'
);

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000021', true);
select set_config('request.jwt.claim.role', 'authenticated', true);
select public.create_blood_request(
  'A+', 2::smallint, 'Test Hospital', 'Bandarban', now() + interval '1 day',
  'critical', 'Patient-21', 'Urgent transfusion request', 'Use hospital entrance B'
);

insert into pgtap_test_output select * from extensions.is(
  (select status from public.blood_requests
    where requester_id = '00000000-0000-4000-8000-000000000021'
      and hospital = 'Test Hospital'),
  'pending_review',
  'new requests remain private pending review'
);

reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000022', true);
select set_config('request.jwt.claim.role', 'authenticated', true);

insert into pgtap_test_output select * from extensions.throws_ok(
  $$select public.admin_review_blood_request(
    (select id from public.blood_requests
      where requester_id = '00000000-0000-4000-8000-000000000021'
        and hospital = 'Test Hospital'),
    'finding_donors',
    null
  )$$,
  'P0001',
  'Administrator or assigned moderator permission is required.',
  'ordinary members cannot approve a blood request'
);
insert into pgtap_test_output select * from extensions.is(
  (select count(*)::integer from public.blood_request_private_details),
  0,
  'matched donors cannot read private patient details'
);

reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000023', true);
select set_config('request.jwt.claim.role', 'authenticated', true);

insert into pgtap_test_output select * from extensions.lives_ok(
  $$select public.admin_review_blood_request(
    (select id from public.blood_requests
      where requester_id = '00000000-0000-4000-8000-000000000021'
        and hospital = 'Test Hospital'),
    'finding_donors',
    'Verified with the hospital'
  )$$,
  'authorized administrators can approve a request'
);
insert into pgtap_test_output select * from extensions.is(
  (select count(*)::integer from public.blood_request_matches
    where request_id = (
      select id from public.blood_requests
      where requester_id = '00000000-0000-4000-8000-000000000021'
        and hospital = 'Test Hospital'
    ) and is_active),
  1,
  'approved requests receive a preliminary ABO/Rh and availability match'
);

insert into pgtap_test_output select * from extensions.lives_ok(
  $$select public.admin_update_blood_request_status(
    (select id from public.blood_requests
      where requester_id = '00000000-0000-4000-8000-000000000021'
        and hospital = 'Test Hospital'),
    'donors_contacted',
    null
  )$$,
  'administrators can update an active request status'
);
insert into pgtap_test_output select * from extensions.is(
  (select count(*)::integer from public.blood_request_matches
    where request_id = (
      select id from public.blood_requests
      where requester_id = '00000000-0000-4000-8000-000000000021'
        and hospital = 'Test Hospital'
    )),
  1,
  'refreshing matches does not create duplicates'
);

reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000022', true);
select set_config('request.jwt.claim.role', 'authenticated', true);

insert into pgtap_test_output select * from extensions.throws_ok(
  $$select public.submit_blood_request_response(
    (select id from public.blood_requests
      where requester_id = '00000000-0000-4000-8000-000000000021'
        and hospital = 'Test Hospital'),
    'contact_me',
    false
  )$$,
  'P0001',
  'Consent is required before requesting contact.',
  'donor contact sharing requires explicit consent'
);
insert into pgtap_test_output select * from extensions.lives_ok(
  $$select public.submit_blood_request_response(
    (select id from public.blood_requests
      where requester_id = '00000000-0000-4000-8000-000000000021'
        and hospital = 'Test Hospital'),
    'contact_me',
    true
  )$$,
  'matched donors can respond with explicit contact consent'
);
insert into pgtap_test_output select * from extensions.throws_ok(
  $$update public.blood_requests set status = 'fulfilled'
    where requester_id = '00000000-0000-4000-8000-000000000021'$$,
  '42501',
  null,
  'members cannot change request status directly'
);
insert into pgtap_test_output select * from extensions.is(
  (select count(*)::integer from public.notifications
    where user_id = '00000000-0000-4000-8000-000000000022'
      and related_record_id = (
        select id from public.blood_requests
        where requester_id = '00000000-0000-4000-8000-000000000021'
          and hospital = 'Test Hospital'
      )
      and dedupe_key like 'blood-request-match:%'),
  1,
  'a donor receives only one in-app notification for a request'
);

reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000021', true);
select set_config('request.jwt.claim.role', 'authenticated', true);

insert into pgtap_test_output select * from extensions.is(
  (select donor_phone from public.blood_request_coordination
    where request_id = (
      select id from public.blood_requests
      where requester_id = '00000000-0000-4000-8000-000000000021'
        and hospital = 'Test Hospital'
    )),
  '01234567022',
  'request owners can see donor contact only after consent'
);
insert into pgtap_test_output select * from extensions.is(
  (select count(*)::integer from public.blood_request_public_stats
    where request_id = (
      select id from public.blood_requests
      where requester_id = '00000000-0000-4000-8000-000000000021'
        and hospital = 'Test Hospital'
    )),
  1,
  'approved members can read aggregated request matching statistics'
);

select public.create_blood_request(
  'B+', 1::smallint, 'Moderator Test Hospital', 'Bandarban',
  now() + interval '2 days', 'urgent', null, null, null
);
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000024', true);
select set_config('request.jwt.claim.role', 'authenticated', true);
insert into pgtap_test_output select * from extensions.throws_ok(
  $$select public.admin_review_blood_request(
    (select id from public.blood_requests
      where requester_id = '00000000-0000-4000-8000-000000000021'
        and hospital = 'Moderator Test Hospital'),
    'rejected',
    null
  )$$,
  'P0001',
  'Administrator or assigned moderator permission is required.',
  'unassigned moderators cannot review a request'
);
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000023', true);
select set_config('request.jwt.claim.role', 'authenticated', true);
insert into pgtap_test_output select * from extensions.lives_ok(
  $$select public.admin_assign_blood_request_moderator(
    (select id from public.blood_requests
      where requester_id = '00000000-0000-4000-8000-000000000021'
        and hospital = 'Moderator Test Hospital'),
    '00000000-0000-4000-8000-000000000024'
  )$$,
  'administrators can assign a moderator to a request'
);
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000024', true);
select set_config('request.jwt.claim.role', 'authenticated', true);
insert into pgtap_test_output select * from extensions.is(
  (select count(*)::integer from public.blood_request_private_details
    where request_id = (
      select id from public.blood_requests
      where requester_id = '00000000-0000-4000-8000-000000000021'
        and hospital = 'Moderator Test Hospital'
    )),
  1,
  'assigned moderators can read private details for review'
);
reset role;
update auth.users
set email_confirmed_at = null
where id = '00000000-0000-4000-8000-000000000024';
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000024', true);
select set_config('request.jwt.claim.role', 'authenticated', true);
insert into pgtap_test_output select * from extensions.throws_ok(
  $$select public.admin_review_blood_request(
    (select id from public.blood_requests
      where requester_id = '00000000-0000-4000-8000-000000000021'
        and hospital = 'Moderator Test Hospital'),
    'rejected',
    null
  )$$,
  'P0001',
  'Administrator or assigned moderator permission is required.',
  'unverified assigned moderators cannot review a request'
);
reset role;
update auth.users
set email_confirmed_at = now()
where id = '00000000-0000-4000-8000-000000000024';
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000024', true);
select set_config('request.jwt.claim.role', 'authenticated', true);
insert into pgtap_test_output select * from extensions.lives_ok(
  $$select public.admin_review_blood_request(
    (select id from public.blood_requests
      where requester_id = '00000000-0000-4000-8000-000000000021'
        and hospital = 'Moderator Test Hospital'),
    'rejected',
    'Moderator review'
  )$$,
  'assigned moderators can reject a request'
);

reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000021', true);
select set_config('request.jwt.claim.role', 'authenticated', true);

reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000022', true);
select set_config('request.jwt.claim.role', 'authenticated', true);
update public.donor_profiles
set preferred_location = 'Different campus'
where user_id = '00000000-0000-4000-8000-000000000022';
insert into pgtap_test_output select * from extensions.is(
  (select count(*)::integer from public.blood_request_matches
    where request_id = (
      select id from public.blood_requests
      where requester_id = '00000000-0000-4000-8000-000000000021'
        and hospital = 'Test Hospital'
    ) and is_active),
  0,
  'a donor location preference filters out a nonmatching request'
);
update public.donor_profiles
set preferred_location = null
where user_id = '00000000-0000-4000-8000-000000000022';
insert into pgtap_test_output select * from extensions.is(
  (select count(*)::integer from public.blood_request_matches
    where request_id = (
      select id from public.blood_requests
      where requester_id = '00000000-0000-4000-8000-000000000021'
        and hospital = 'Test Hospital'
    ) and is_active),
  1,
  'clearing a location preference refreshes the preliminary match'
);
insert into pgtap_test_output select * from extensions.is(
  (select count(*)::integer from public.notifications
    where user_id = '00000000-0000-4000-8000-000000000022'
      and related_record_id = (
        select id from public.blood_requests
        where requester_id = '00000000-0000-4000-8000-000000000021'
          and hospital = 'Test Hospital'
      )
      and dedupe_key like 'blood-request-match:%'),
  1,
  'reactivating a match does not send a duplicate notification'
);

reset role;
update public.donor_profiles
set eligibility_status = 'deferred'
where user_id = '00000000-0000-4000-8000-000000000022';
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000021', true);
select set_config('request.jwt.claim.role', 'authenticated', true);
insert into pgtap_test_output select * from extensions.is(
  (select count(*)::integer from public.blood_request_matches
    where request_id = (
      select id from public.blood_requests
      where requester_id = '00000000-0000-4000-8000-000000000021'
        and hospital = 'Test Hospital'
    ) and is_active),
  0,
  'deferred donors are excluded from preliminary matching'
);

reset role;
update public.donor_profiles
set eligibility_status = 'unknown'
where user_id = '00000000-0000-4000-8000-000000000022';
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000021', true);
select set_config('request.jwt.claim.role', 'authenticated', true);
insert into pgtap_test_output select * from extensions.is(
  (select count(*)::integer from public.blood_request_matches
    where request_id = (
      select id from public.blood_requests
      where requester_id = '00000000-0000-4000-8000-000000000021'
        and hospital = 'Test Hospital'
    ) and is_active),
  1,
  'restoring a non-deferred status refreshes the preliminary match'
);

reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000022', true);
select set_config('request.jwt.claim.role', 'authenticated', true);
update public.donor_profiles
set availability_status = 'unavailable'
where user_id = '00000000-0000-4000-8000-000000000022';

reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000021', true);
select set_config('request.jwt.claim.role', 'authenticated', true);
insert into pgtap_test_output select * from extensions.is(
  (select count(*)::integer from public.blood_request_matches
    where request_id = (
      select id from public.blood_requests
      where requester_id = '00000000-0000-4000-8000-000000000021'
        and hospital = 'Test Hospital'
    ) and is_active),
  0,
  'availability changes deactivate preliminary matches'
);

select * from extensions.finish();
select string_agg(result, E'\n' order by ctid) as test_results
from pgtap_test_output;
rollback;
