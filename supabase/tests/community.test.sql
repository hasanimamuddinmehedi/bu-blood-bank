begin;

create temporary table pgtap_test_output (result text);
grant insert, select on pgtap_test_output to authenticated;
create extension if not exists pgtap with schema extensions;
select extensions.plan(15);

insert into auth.users (
  id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_user_meta_data, created_at, updated_at
)
values
  (
    '00000000-0000-4000-8000-000000000011',
    'authenticated', 'authenticated', 'community-a@example.invalid', '',
    now(), jsonb_build_object(
      'full_name', 'Community Member A',
      'phone', '01234567011',
      'department', 'Computer Science',
      'program', 'BSc CSE',
      'member_type', 'student',
      'student_id', 'COMM-TEST-011',
      'blood_group', 'A+'
    ), now(), now()
  ),
  (
    '00000000-0000-4000-8000-000000000012',
    'authenticated', 'authenticated', 'community-b@example.invalid', '',
    now(), jsonb_build_object(
      'full_name', 'Community Member B',
      'phone', '01234567012',
      'department', 'Computer Science',
      'program', 'BSc CSE',
      'member_type', 'student',
      'student_id', 'COMM-TEST-012',
      'blood_group', 'O+'
    ), now(), now()
  ),
  (
    '00000000-0000-4000-8000-000000000013',
    'authenticated', 'authenticated', 'community-admin@example.invalid', '',
    now(), jsonb_build_object(
      'full_name', 'Community Admin',
      'phone', '01234567013',
      'department', 'Administration',
      'program', 'University Staff',
      'member_type', 'staff',
      'blood_group', 'O+'
    ), now(), now()
  );

update public.profiles
set membership_status = 'approved'
where id in (
  '00000000-0000-4000-8000-000000000011',
  '00000000-0000-4000-8000-000000000013'
);
update public.profiles
set role = 'admin'
where id = '00000000-0000-4000-8000-000000000013';

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000011', true);
select set_config('request.jwt.claim.role', 'authenticated', true);

insert into pgtap_test_output select * from extensions.lives_ok(
  $$insert into public.posts (kind, details)
    values ('awareness', 'Pending test post by member A')$$,
  'approved members can submit pending posts'
);
insert into pgtap_test_output select * from extensions.lives_ok(
  $$select public.create_blood_request(
    'A+', 2::smallint, 'Test Hospital', 'Bandarban', now() + interval '1 day',
    'normal', null, null, null
  )$$,
  'approved members can submit pending requests'
);

reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000012', true);
select set_config('request.jwt.claim.role', 'authenticated', true);

insert into pgtap_test_output select * from extensions.is(
  (select count(*)::integer from public.posts where status = 'pending'),
  0,
  'members cannot read another member pending post'
);
insert into pgtap_test_output select * from extensions.is(
  (select count(*)::integer from public.blood_requests where status = 'pending_review'),
  0,
  'members cannot read another member pending request'
);
insert into pgtap_test_output select * from extensions.throws_ok(
  $$insert into public.posts (kind, details)
    values ('donation', 'Unapproved member post')$$,
  '42501',
  null,
  'unapproved members cannot submit posts'
);
insert into pgtap_test_output select * from extensions.throws_ok(
  $$select public.create_blood_request(
    'O+', 1::smallint, 'Test Hospital', 'Bandarban', now() + interval '1 day',
    'normal', null, null, null
  )$$,
  'P0001',
  'An approved membership is required.',
  'unapproved members cannot submit blood requests'
);

reset role;
update public.profiles
set membership_status = 'approved'
where id = '00000000-0000-4000-8000-000000000012';
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000013', true);
select set_config('request.jwt.claim.role', 'authenticated', true);

insert into pgtap_test_output select * from extensions.lives_ok(
  $$select public.admin_review_community_post(
    (select id from public.posts where details = 'Pending test post by member A'),
    'approved',
    'Test approval'
  )$$,
  'administrators can approve another member post'
);
insert into pgtap_test_output select * from extensions.lives_ok(
  $$select public.admin_review_blood_request(
    (select id from public.blood_requests where requester_id = '00000000-0000-4000-8000-000000000011'),
    'finding_donors',
    'Test approval'
  )$$,
  'administrators can approve another member request'
);
insert into pgtap_test_output select * from extensions.lives_ok(
  $$insert into public.posts (kind, details)
    values ('announcement', 'Admin pending post')$$,
  'administrators also submit content for review'
);
insert into pgtap_test_output select * from extensions.throws_ok(
  $$select public.admin_review_community_post(
    (select id from public.posts where details = 'Admin pending post'),
    'approved',
    null
  )$$,
  'P0001',
  'Administrators cannot review their own posts.',
  'administrators cannot review their own posts'
);

reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000011', true);
select set_config('request.jwt.claim.role', 'authenticated', true);

insert into pgtap_test_output select * from extensions.is(
  (select count(*)::integer from public.posts where status = 'approved'),
  1,
  'members can read approved posts but not other pending posts'
);
insert into pgtap_test_output select * from extensions.is(
  (select count(*)::integer from public.blood_requests where status = 'finding_donors'),
  1,
  'members can read active blood requests after approval'
);
insert into pgtap_test_output select * from extensions.throws_ok(
  $$update public.posts set status = 'rejected'
    where details = 'Pending test post by member A'$$,
  '42501',
  null,
  'members cannot change post moderation status'
);
insert into pgtap_test_output select * from extensions.lives_ok(
  $$select public.close_my_blood_request(
    (select id from public.blood_requests where requester_id = '00000000-0000-4000-8000-000000000011')
  )$$,
  'request owners can close their approved request'
);

reset role;
insert into pgtap_test_output select * from extensions.is(
  (select count(*)::integer from public.audit_logs
    where entity_type in ('post', 'blood_request')
      and entity_id in (select id from public.posts union select id from public.blood_requests)),
  3,
  'content reviews and request closure are audited'
);

select * from extensions.finish();
select string_agg(result, E'\n' order by ctid) as test_results
from pgtap_test_output;
rollback;
