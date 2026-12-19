-- Placement: the teacher can delete enquiries (a lead and everything under it: tests, answers, recordings list,
-- feedback, signals, help requests). Returns the recording file paths so the app can remove the files too.
-- A student made from the lead is kept; a report already created from the feedback is kept.
create or replace function public.pl_delete_leads(p_leads uuid[]) returns jsonb
language plpgsql security definer set search_path = public as $$
declare paths jsonb; atts uuid[];
begin
  if not public.is_admin() then raise exception 'Only the teacher can delete enquiries.' using errcode = '22023'; end if;
  if p_leads is null or array_length(p_leads, 1) is null then return '[]'::jsonb; end if;
  perform set_config('clear.pl_allow_delete', 'on', true);
  select coalesce(array_agg(id), '{}') into atts from public.placement_attempts where lead_id = any(p_leads);
  select coalesce(jsonb_agg(storage_path), '[]'::jsonb) into paths from public.placement_recordings where attempt_id = any(atts);
  delete from public.placement_feedback_scores where feedback_id in (select id from public.placement_feedback where attempt_id = any(atts)) or recording_id in (select id from public.placement_recordings where attempt_id = any(atts));
  delete from public.placement_feedback where attempt_id = any(atts);
  delete from public.placement_events where attempt_id = any(atts);
  delete from public.placement_responses where attempt_id = any(atts);
  delete from public.placement_recordings where attempt_id = any(atts);
  delete from public.placement_help_requests where attempt_id = any(atts) or lead_id = any(p_leads);
  delete from public.placement_attempts where id = any(atts);
  delete from public.placement_leads where id = any(p_leads);
  perform set_config('clear.pl_allow_delete', 'off', true);
  return paths;
end $$;
revoke all on function public.pl_delete_leads(uuid[]) from public, anon;
grant execute on function public.pl_delete_leads(uuid[]) to authenticated;

drop policy if exists placement_rec_admin_delete on storage.objects;
create policy placement_rec_admin_delete on storage.objects for delete to authenticated
  using (bucket_id = 'placement' and public.is_admin());

-- The placement tables carry a "never delete" trigger (pl_no_delete). It now lets a delete through only while
-- the teacher's pl_delete_leads function has set a transaction-local flag, and only for the enquiry tables.
-- Question bank tables (items, passages, prompts, versions, thresholds) and TRUNCATE stay blocked.
create or replace function public.pl_no_delete() returns trigger language plpgsql set search_path to 'public' as $$
begin
  if tg_op = 'DELETE' and current_setting('clear.pl_allow_delete', true) = 'on'
     and tg_table_name in ('placement_leads','placement_attempts','placement_responses','placement_recordings','placement_feedback','placement_feedback_scores','placement_events','placement_help_requests') then
    return old;
  end if;
  raise exception 'Placement records are never deleted. Retire the item or mark the row instead.' using errcode = '42501';
end $$;
