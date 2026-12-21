begin;

create temporary table pgtap_test_output (result text);
grant insert, select on pgtap_test_output to authenticated, anon;
create extension if not exists pgtap with schema extensions;
select extensions.plan(22);

insert into auth.users (
  id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_user_meta_data, created_at, updated_at
)
values
  (
    '00000000-0000-4000-8000-000000000031',
    'authenticated', 'authenticated', 'superadmin-test-admin@example.invalid', '',
    now(), jsonb_build_object(
      'full_name', 'Super Admin Test Administrator',
      'phone', '01234567031',
      'department', 'Computer Science',
      'program', 'BSc CSE',
      'member_type', 'student',
      'student_id', 'SA-TEST-031',
      'blood_group', 'A+'
    ), now(), now()
  ),
  (
    '00000000-0000-4000-8000-000000000032',
    'authenticated', 'authenticated', 'superadmin-test-moderator@example.invalid', '',
    now(), jsonb_build_object(
      'full_name', 'Super Admin Test Moderator',
      'phone', '01234567032',
      'department', 'Computer Science',
      'program', 'BSc CSE',
      'member_type', 'student',
      'student_id', 'SA-TEST-032',
      'blood_group', 'B+'
    ), now(), now()
  ),
  (
    '00000000-0000-4000-8000-000000000033',
    'authenticated', 'authenticated', 'superadmin-test-member@example.invalid', '',
    now(), jsonb_build_object(
      'full_name', 'Super Admin Test Member',
      'phone', '01234567033',
      'department', 'Computer Science',
      'program', 'BSc CSE',
      'member_type', 'student',
      'student_id', 'SA-TEST-033',
      'blood_group', 'O+'
    ), now(), now()
  ),
  (
    '00000000-0000-4000-8000-000000000034',
    'authenticated', 'authenticated', 'superadmin-test-unverified@example.invalid', '',
    null, jsonb_build_object(
      'full_name', 'Unverified Super Admin Test',
      'phone', '01234567034',
      'department', 'Computer Science',
      'program', 'BSc CSE',
      'member_type', 'student',
      'student_id', 'SA-TEST-034',
      'blood_group', 'O-'
    ), now(), now()
  ),
  (
    '00000000-0000-4000-8000-000000000035',
    'authenticated', 'authenticated', 'superadmin-test-pending@example.invalid', '',
    now(), jsonb_build_object(
      'full_name', 'Pending Super Admin Test',
      'phone', '01234567035',
      'department', 'Computer Science',
      'program', 'BSc CSE',
      'member_type', 'student',
      'student_id', 'SA-TEST-035',
      'blood_group', 'AB+'
    ), now(), now()
  );

update public.profiles
set role = case id
      when '00000000-0000-4000-8000-000000000031' then 'admin'
      when '00000000-0000-4000-8000-000000000032' then 'moderator'
      when '00000000-0000-4000-8000-000000000034' then 'super_admin'
      when '00000000-0000-4000-8000-000000000035' then 'super_admin'
      else role
    end,
    membership_status = case
      when id = '00000000-0000-4000-8000-000000000035' then 'pending'
      else 'approved'
    end
where id in (
  '00000000-0000-4000-8000-000000000031',
  '00000000-0000-4000-8000-000000000032',
  '00000000-0000-4000-8000-000000000033',
  '00000000-0000-4000-8000-000000000034',
  '00000000-0000-4000-8000-000000000035'
);

insert into pgtap_test_output select * from extensions.is(
  (select count(*)::integer from auth.users
    where id = '00000000-0000-4000-8000-000000000035'
      and email = 'superadmin-test-pending@example.invalid'),
  1,
  'the synthetic Super Admin Auth account exists once'
);
insert into pgtap_test_output select * from extensions.is(
  (select count(*)::integer from public.profiles profile
    join auth.users auth_user on auth_user.id = profile.id
    where auth_user.id = '00000000-0000-4000-8000-000000000035'
      and profile.email = 'superadmin-test-pending@example.invalid'),
  1,
  'the synthetic Super Admin profile is unique'
);
insert into pgtap_test_output select * from extensions.is(
  (select profile.role from public.profiles profile
    where profile.id = '00000000-0000-4000-8000-000000000035'),
  'super_admin',
  'the synthetic test identity receives the fixture Super Admin role'
);
insert into pgtap_test_output select * from extensions.is(
  (select profile.membership_status from public.profiles profile
    where profile.id = '00000000-0000-4000-8000-000000000035'),
  'pending',
  'the synthetic Super Admin fixture remains pending'
);
insert into pgtap_test_output select * from extensions.is(
  (select auth_user.email_confirmed_at is not null from auth.users auth_user
    where auth_user.id = '00000000-0000-4000-8000-000000000035'),
  true,
  'the synthetic Super Admin fixture has a confirmed test email'
);

select set_config('test.super_admin_id', '00000000-0000-4000-8000-000000000035', true);
set local role authenticated;
select set_config('request.jwt.claim.sub', current_setting('test.super_admin_id'), true);
select set_config('request.jwt.claim.role', 'authenticated', true);
insert into pgtap_test_output select * from extensions.is(
  public.current_user_is_super_admin(),
  true,
  'a verified platform owner is recognized as super admin'
);
insert into pgtap_test_output select * from extensions.is(
  public.current_user_is_admin(),
  true,
  'super admin receives administrator authorization'
);
insert into pgtap_test_output select * from extensions.is(
  public.current_user_is_approved_member(),
  true,
  'super admin passes the approved-member authorization check'
);
insert into pgtap_test_output select * from extensions.is(
  (select count(*) > 0 from public.profiles),
  true,
  'super admin can read protected member profiles'
);
insert into pgtap_test_output select * from extensions.lives_ok(
  $$select public.admin_update_member_access(
    '00000000-0000-4000-8000-000000000033',
    'moderator',
    'approved'
  )$$,
  'super admin can manage member and moderator access'
);
insert into pgtap_test_output select * from extensions.throws_ok(
  $$select public.admin_update_member_access(
    '00000000-0000-4000-8000-000000000033',
    'super_admin',
    'approved'
  )$$,
  'P0001',
  'Invalid role. Super Admin can only be assigned by the platform-owner bootstrap.',
  'application role management cannot create another super admin'
);

reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000031', true);
select set_config('request.jwt.claim.role', 'authenticated', true);
insert into pgtap_test_output select * from extensions.throws_ok(
  $$select public.admin_update_member_access(
    '00000000-0000-4000-8000-000000000031',
    'member',
    'approved'
  )$$,
  'P0001',
  'Administrators cannot change their own access.',
  'administrators cannot promote or alter themselves'
);
insert into pgtap_test_output select * from extensions.throws_ok(
  $$select public.admin_update_member_access(
    '00000000-0000-4000-8000-000000000033',
    'super_admin',
    'approved'
  )$$,
  'P0001',
  'Invalid role. Super Admin can only be assigned by the platform-owner bootstrap.',
  'administrators cannot promote members to super admin'
);
insert into pgtap_test_output select * from extensions.throws_ok(
  $$select public.admin_update_member_access(
    current_setting('test.super_admin_id')::uuid,
    'admin',
    'suspended'
  )$$,
  'P0001',
  'The platform-owner account cannot be modified.',
  'administrators cannot demote or suspend the platform owner'
);

reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000032', true);
select set_config('request.jwt.claim.role', 'authenticated', true);
insert into pgtap_test_output select * from extensions.is(
  public.current_user_is_admin(),
  false,
  'a moderator has no administrator access'
);
insert into pgtap_test_output select * from extensions.throws_ok(
  $$select public.admin_update_member_access(
    '00000000-0000-4000-8000-000000000033',
    'admin',
    'approved'
  )$$,
  'P0001',
  'Administrator permission is required.',
  'a moderator cannot invoke super admin operations'
);

reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000033', true);
select set_config('request.jwt.claim.role', 'authenticated', true);
insert into pgtap_test_output select * from extensions.throws_ok(
  $$update public.profiles set role = 'super_admin'
    where id = '00000000-0000-4000-8000-000000000033'$$,
  '42501',
  null,
  'regular members cannot change their own role'
);

reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000035', true);
select set_config('request.jwt.claim.role', 'authenticated', true);
insert into pgtap_test_output select * from extensions.is(
  public.current_user_is_approved_member(),
  true,
  'verified super admins bypass pending membership status'
);

reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000034', true);
select set_config('request.jwt.claim.role', 'authenticated', true);
insert into pgtap_test_output select * from extensions.is(
  public.current_user_is_super_admin(),
  false,
  'an unverified super admin account is not authorized'
);
insert into pgtap_test_output select * from extensions.is(
  public.current_user_is_admin(),
  false,
  'administrator access continues to require email verification'
);
insert into pgtap_test_output select * from extensions.is(
  public.current_user_is_approved_member(),
  false,
  'membership bypass does not bypass email verification'
);

reset role;
set local role anon;
select set_config('request.jwt.claim.sub', '', true);
select set_config('request.jwt.claim.role', 'anon', true);
insert into pgtap_test_output select * from extensions.throws_ok(
  $$select public.admin_update_member_access(
    '00000000-0000-4000-8000-000000000033',
    'admin',
    'approved'
  )$$,
  '42501',
  null,
  'unauthenticated users cannot invoke administrative operations'
);

reset role;
select * from extensions.finish();
select string_agg(result, E'\n' order by ctid) as test_results
from pgtap_test_output;
rollback;
