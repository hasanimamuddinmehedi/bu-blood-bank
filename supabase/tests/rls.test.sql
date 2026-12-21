begin;

create extension if not exists pgtap with schema extensions;

select extensions.plan(17);

insert into auth.users (
  id,
  aud,
  role,
  email,
  encrypted_password,
  email_confirmed_at,
  raw_user_meta_data,
  created_at,
  updated_at
)
values
  (
    '00000000-0000-4000-8000-000000000001',
    'authenticated',
    'authenticated',
    'rls-member@example.invalid',
    '',
    now(),
    jsonb_build_object(
      'full_name', 'RLS Member',
      'student_id', 'RLS-TEST-001',
      'phone', '01234567890',
      'department', 'Computer Science',
      'program', 'BSc CSE',
      'member_type', 'student',
      'blood_group', 'A+',
      'role', 'admin',
      'membership_status', 'approved'
    ),
    now(),
    now()
  ),
  (
    '00000000-0000-4000-8000-000000000002',
    'authenticated',
    'authenticated',
    'rls-admin@example.invalid',
    '',
    now(),
    jsonb_build_object(
      'full_name', 'RLS Admin',
      'phone', '01234567891',
      'department', 'Administration',
      'program', 'University Staff',
      'member_type', 'staff',
      'blood_group', 'O+'
    ),
    now(),
    now()
  );

select extensions.is(
  (
    select count(*)::integer
    from public.profiles
    where id in (
      '00000000-0000-4000-8000-000000000001',
      '00000000-0000-4000-8000-000000000002'
    )
  ),
  2,
  'auth signup creates a profile for each user'
);

select extensions.is(
  (
    select count(*)::integer
    from public.donor_profiles
    where user_id in (
      '00000000-0000-4000-8000-000000000001',
      '00000000-0000-4000-8000-000000000002'
    )
  ),
  2,
  'auth signup creates a donor profile for each user'
);

select extensions.is(
  (
    select role
    from public.profiles
    where id = '00000000-0000-4000-8000-000000000001'
  ),
  'member',
  'signup metadata cannot assign an administrator role'
);

select extensions.is(
  (
    select membership_status
    from public.profiles
    where id = '00000000-0000-4000-8000-000000000001'
  ),
  'pending',
  'signup metadata cannot approve a membership'
);

update public.profiles
set membership_status = 'approved'
where id in (
  '00000000-0000-4000-8000-000000000001',
  '00000000-0000-4000-8000-000000000002'
);

update public.profiles
set role = 'admin'
where id = '00000000-0000-4000-8000-000000000002';

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000001', true);
select set_config('request.jwt.claim.role', 'authenticated', true);

select extensions.is(
  (select count(*)::integer from public.profiles),
  1,
  'members can only select their own private profile'
);

select extensions.lives_ok(
  $$update public.profiles set bio = 'Updated by member' where id = '00000000-0000-4000-8000-000000000001'$$,
  'members can update an allowed profile field'
);

select extensions.throws_ok(
  $$update public.profiles set role = 'admin' where id = '00000000-0000-4000-8000-000000000001'$$,
  '42501',
  null,
  'members cannot update their own role'
);

select extensions.throws_ok(
  $$update public.donor_profiles set eligibility_status = 'eligible' where user_id = '00000000-0000-4000-8000-000000000001'$$,
  '42501',
  null,
  'members cannot update medical eligibility'
);

select extensions.lives_ok(
  $$insert into public.donation_records (
    donor_id, donation_date, donation_location, donation_type, proof_image_url
  )
  select id, current_date, 'Test Hospital', 'Whole blood',
    '00000000-0000-4000-8000-000000000001/proof.png'
  from public.donor_profiles
  where user_id = '00000000-0000-4000-8000-000000000001'$$,
  'approved members can submit a pending donation record'
);

select extensions.throws_ok(
  $$update public.donation_records
  set verification_status = 'approved'
  where donor_id = (
    select id from public.donor_profiles
    where user_id = '00000000-0000-4000-8000-000000000001'
  )$$,
  '42501',
  null,
  'members cannot approve their own donation'
);

reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000002', true);
select set_config('request.jwt.claim.role', 'authenticated', true);

select extensions.lives_ok(
  $$select public.admin_review_donation(
    (select id from public.donation_records
      where donor_id = (
        select id from public.donor_profiles
        where user_id = '00000000-0000-4000-8000-000000000001'
      )),
    'approved',
    'Reviewed by the test administrator'
  )$$,
  'administrators can review another member donation'
);

reset role;

select extensions.is(
  (
    select last_donation_date
    from public.donor_profiles
    where user_id = '00000000-0000-4000-8000-000000000001'
  ),
  current_date,
  'approving a donation updates the donor date'
);

select extensions.is(
  (
    select verification_status
    from public.donation_records
    where donor_id = (
      select id from public.donor_profiles
      where user_id = '00000000-0000-4000-8000-000000000001'
    )
  ),
  'approved',
  'the admin review is persisted'
);

select extensions.is(
  (
    select count(*)::integer
    from public.notifications
    where user_id = '00000000-0000-4000-8000-000000000001'
      and related_record_id = (
        select id from public.donation_records
        where donor_id = (
          select id from public.donor_profiles
          where user_id = '00000000-0000-4000-8000-000000000001'
        )
      )
      and title = 'Donation received'
  ),
  1,
  'submission creates one member notification'
);

select extensions.is(
  (
    select count(*)::integer
    from public.notifications
    where user_id = '00000000-0000-4000-8000-000000000001'
      and related_record_id = (
        select id from public.donation_records
        where donor_id = (
          select id from public.donor_profiles
          where user_id = '00000000-0000-4000-8000-000000000001'
        )
      )
      and title = 'Donation approved'
  ),
  1,
  'approval creates one member notification'
);

update public.donation_records
set donation_date = current_date - 1
where donor_id = (
  select id from public.donor_profiles
  where user_id = '00000000-0000-4000-8000-000000000001'
);

select extensions.is(
  (
    select last_donation_date
    from public.donor_profiles
    where user_id = '00000000-0000-4000-8000-000000000001'
  ),
  current_date - 1,
  'correcting an approved date recalculates the donor date'
);

update public.donation_records
set verification_status = 'rejected'
where donor_id = (
  select id from public.donor_profiles
  where user_id = '00000000-0000-4000-8000-000000000001'
);

select extensions.is(
  (
    select last_donation_date
    from public.donor_profiles
    where user_id = '00000000-0000-4000-8000-000000000001'
  ),
  null,
  'revoking approval removes the donation from the donor date'
);

select * from extensions.finish();
rollback;
