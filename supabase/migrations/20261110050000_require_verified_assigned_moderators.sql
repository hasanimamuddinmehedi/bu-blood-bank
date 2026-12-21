create or replace function public.current_user_is_assigned_request_moderator(target_request_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.current_auth_user_is_verified()
    and exists (
      select 1
      from public.blood_request_moderators assignment
      join public.profiles moderator on moderator.id = assignment.moderator_id
      where assignment.request_id = target_request_id
        and assignment.moderator_id = (select auth.uid())
        and moderator.role = 'moderator'
        and moderator.membership_status = 'approved'
    )
$$;
