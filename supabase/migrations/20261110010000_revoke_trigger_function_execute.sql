revoke all on function public.set_updated_at() from public, anon, authenticated;
revoke all on function public.create_profile_for_auth_user() from public, anon, authenticated;
revoke all on function public.sync_profile_email_from_auth_user() from public, anon, authenticated;
revoke all on function public.apply_approved_donation_to_donor() from public, anon, authenticated;
revoke all on function public.write_member_access_audit_log() from public, anon, authenticated;
revoke all on function public.write_donation_review_audit_log() from public, anon, authenticated;
