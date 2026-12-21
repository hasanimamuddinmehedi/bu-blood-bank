create table public.posts (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null default auth.uid()
    references public.profiles (id) on delete cascade,
  kind text not null check (kind in ('awareness', 'donation', 'announcement')),
  details text not null check (char_length(btrim(details)) between 1 and 2000),
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'rejected')),
  reviewed_by uuid references public.profiles (id) on delete set null,
  reviewed_at timestamptz,
  admin_note text check (admin_note is null or char_length(admin_note) <= 2000),
  created_at timestamptz not null default now(),
  check (
    (status = 'pending' and reviewed_by is null and reviewed_at is null)
    or (status <> 'pending' and reviewed_at is not null)
  )
);
create index posts_feed_idx on public.posts (status, created_at desc);
create index posts_author_idx on public.posts (author_id, created_at desc);

create table public.blood_requests (
  id uuid primary key default gen_random_uuid(),
  requester_id uuid not null default auth.uid()
    references public.profiles (id) on delete cascade,
  blood_group text not null
    check (blood_group in ('A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-')),
  units smallint not null check (units between 1 and 10),
  hospital text not null check (char_length(btrim(hospital)) between 2 and 100),
  needed_by timestamptz not null,
  is_urgent boolean not null default false,
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'rejected', 'closed')),
  reviewed_by uuid references public.profiles (id) on delete set null,
  reviewed_at timestamptz,
  admin_note text check (admin_note is null or char_length(admin_note) <= 2000),
  created_at timestamptz not null default now(),
  check (
    (status = 'pending' and reviewed_by is null and reviewed_at is null)
    or (status in ('approved', 'rejected') and reviewed_at is not null)
    or status = 'closed'
  )
);
create index blood_requests_active_idx
  on public.blood_requests (status, is_urgent desc, needed_by asc);
create index blood_requests_requester_idx
  on public.blood_requests (requester_id, created_at desc);

alter table public.posts enable row level security;
alter table public.blood_requests enable row level security;

create policy "posts_select_approved_or_own_or_admin"
on public.posts for select to authenticated
using (
  public.current_auth_user_is_verified()
  and (
    (status = 'approved' and public.current_user_is_approved_member())
    or author_id = (select auth.uid())
    or public.current_user_is_admin()
  )
);

create policy "posts_insert_pending_own"
on public.posts for insert to authenticated
with check (
  public.current_user_is_approved_member()
  and author_id = (select auth.uid())
  and status = 'pending'
  and reviewed_by is null
  and reviewed_at is null
);

create policy "blood_requests_select_approved_or_own_or_admin"
on public.blood_requests for select to authenticated
using (
  public.current_auth_user_is_verified()
  and (
    (
      status = 'approved'
      and needed_by > now()
      and public.current_user_is_approved_member()
    )
    or requester_id = (select auth.uid())
    or public.current_user_is_admin()
  )
);

create policy "blood_requests_insert_pending_own"
on public.blood_requests for insert to authenticated
with check (
  public.current_user_is_approved_member()
  and requester_id = (select auth.uid())
  and status = 'pending'
  and reviewed_by is null
  and reviewed_at is null
  and needed_by > now()
);

create policy "blood_requests_close_own_approved"
on public.blood_requests for update to authenticated
using (
  requester_id = (select auth.uid())
  and status = 'approved'
  and public.current_user_is_approved_member()
)
with check (
  requester_id = (select auth.uid())
  and status = 'closed'
  and public.current_user_is_approved_member()
);

revoke all on public.posts from anon, authenticated;
revoke all on public.blood_requests from anon, authenticated;
grant select on public.posts to authenticated;
grant insert (kind, details) on public.posts to authenticated;
grant select on public.blood_requests to authenticated;
grant insert (blood_group, units, hospital, needed_by, is_urgent)
  on public.blood_requests to authenticated;
grant update (status) on public.blood_requests to authenticated;

create function public.admin_review_community_post(
  target_post_id uuid,
  next_status text,
  review_note text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  post_author_id uuid;
begin
  if not public.current_user_is_admin() then
    raise exception 'Administrator permission is required.';
  end if;

  if next_status not in ('approved', 'rejected') then
    raise exception 'Invalid post review status.';
  end if;

  select author_id into post_author_id
  from public.posts
  where id = target_post_id and status = 'pending'
  for update;

  if not found then
    raise exception 'Pending post was not found.';
  end if;
  if post_author_id = (select auth.uid()) then
    raise exception 'Administrators cannot review their own posts.';
  end if;

  update public.posts
  set status = next_status,
      reviewed_by = (select auth.uid()),
      reviewed_at = now(),
      admin_note = nullif(btrim(review_note), '')
  where id = target_post_id;

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
  values (
    (select auth.uid()),
    'community_post_' || next_status,
    'post',
    target_post_id,
    jsonb_build_object('admin_note', nullif(btrim(review_note), ''))
  );

  insert into public.notifications (user_id, title, message, notification_type, related_record_id)
  values (
    post_author_id,
    case when next_status = 'approved' then 'Post approved' else 'Post not approved' end,
    case when next_status = 'approved'
      then 'Your community post is now visible to approved members.'
      else 'Your community post was not approved. Contact an administrator if you need more information.'
    end,
    'system',
    target_post_id
  );
end;
$$;

create function public.admin_review_blood_request(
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
begin
  if not public.current_user_is_admin() then
    raise exception 'Administrator permission is required.';
  end if;

  if next_status not in ('approved', 'rejected') then
    raise exception 'Invalid blood request review status.';
  end if;

  select requester_id into request_author_id
  from public.blood_requests
  where id = target_request_id and status = 'pending' and needed_by > now()
  for update;

  if not found then
    raise exception 'Pending blood request was not found.';
  end if;
  if request_author_id = (select auth.uid()) then
    raise exception 'Administrators cannot review their own blood requests.';
  end if;

  update public.blood_requests
  set status = next_status,
      reviewed_by = (select auth.uid()),
      reviewed_at = now(),
      admin_note = nullif(btrim(review_note), '')
  where id = target_request_id;

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
  values (
    (select auth.uid()),
    'blood_request_' || next_status,
    'blood_request',
    target_request_id,
    jsonb_build_object('admin_note', nullif(btrim(review_note), ''))
  );

  insert into public.notifications (user_id, title, message, notification_type, related_record_id)
  values (
    request_author_id,
    case when next_status = 'approved' then 'Blood request approved' else 'Blood request not approved' end,
    case when next_status = 'approved'
      then 'Your blood request is now visible to approved members.'
      else 'Your blood request was not approved. Contact an administrator if you need more information.'
    end,
    'request',
    target_request_id
  );
end;
$$;

create function public.close_my_blood_request(target_request_id uuid)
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
  set status = 'closed'
  where id = target_request_id
    and requester_id = (select auth.uid())
    and status = 'approved';

  if not found then
    raise exception 'An open blood request was not found.';
  end if;

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
  values (
    (select auth.uid()),
    'blood_request_closed',
    'blood_request',
    target_request_id,
    '{}'::jsonb
  );
end;
$$;

revoke all on function public.admin_review_community_post(uuid, text, text) from public, anon;
revoke all on function public.admin_review_blood_request(uuid, text, text) from public, anon;
revoke all on function public.close_my_blood_request(uuid) from public, anon;
grant execute on function public.admin_review_community_post(uuid, text, text) to authenticated;
grant execute on function public.admin_review_blood_request(uuid, text, text) to authenticated;
grant execute on function public.close_my_blood_request(uuid) to authenticated;
