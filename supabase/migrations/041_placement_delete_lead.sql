-- Placement: the teacher can delete enquiries (a lead and everything under it: tests, answers, recordings list,
-- feedback, signals, help requests). Returns the recording file paths so the app can remove the files too.
-- A student made from the lead is kept; a report already created from the feedback is kept.
create or replace function public.pl_delete_leads(p_leads uuid[]) returns jsonb
language plpgsql security definer set search_path = public as $$
declare paths jsonb; atts uuid[];
begin
  if not public.is_admin() then raise exception 'Only the teacher can delete enquiries.' using errcode = '22023'; end if;
  if p_leads is null or array_length(p_leads, 1) is null then return '[]'::jsonb; end if;
  select coalesce(array_agg(id), '{}') into atts from public.placement_attempts where lead_id = any(p_leads);
  select coalesce(jsonb_agg(storage_path), '[]'::jsonb) into paths from public.placement_recordings where attempt_id = any(atts);
  delete from public.placement_feedback_scores where feedback_id in (select id from public.placement_feedback where attempt_id = any(atts));
  delete from public.placement_feedback where attempt_id = any(atts);
  delete from public.placement_events where attempt_id = any(atts);
  delete from public.placement_responses where attempt_id = any(atts);
  delete from public.placement_recordings where attempt_id = any(atts);
  delete from public.placement_help_requests where attempt_id = any(atts) or lead_id = any(p_leads);
  delete from public.placement_attempts where id = any(atts);
  delete from public.placement_leads where id = any(p_leads);
  return paths;
end $$;
revoke all on function public.pl_delete_leads(uuid[]) from public, anon;
grant execute on function public.pl_delete_leads(uuid[]) to authenticated;

drop policy if exists placement_rec_admin_delete on storage.objects;
create policy placement_rec_admin_delete on storage.objects for delete to authenticated
  using (bucket_id = 'placement' and public.is_admin());
