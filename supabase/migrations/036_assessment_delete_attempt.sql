-- Assessment Hub: the teacher can delete one attempt (so the student can be unlocked again).
-- Removes the answers, recordings list, notes, review and signals of that attempt. A level result that
-- already moved the student on is kept (it only loses its link to the deleted attempt).
create or replace function public.ax_delete_attempt(p_attempt uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare paths jsonb;
begin
  if not public.is_admin() then raise exception 'Only the teacher can delete an attempt.' using errcode = '22023'; end if;
  if not exists (select 1 from public.ax_attempts where id = p_attempt) then raise exception 'Attempt not found' using errcode = '22023'; end if;
  select coalesce(jsonb_agg(storage_path), '[]'::jsonb) into paths from public.ax_recordings where attempt_id = p_attempt;
  delete from public.ax_notes where attempt_id = p_attempt;
  delete from public.ax_review_versions where attempt_id = p_attempt;
  delete from public.ax_reviews where attempt_id = p_attempt;
  delete from public.ax_events where attempt_id = p_attempt;
  delete from public.ax_responses where attempt_id = p_attempt;
  delete from public.ax_recordings where attempt_id = p_attempt;
  update public.ax_unlocks set used_attempt_id = null where used_attempt_id = p_attempt;
  update public.level_results set attempt_id = null where attempt_id = p_attempt;
  delete from public.ax_attempts where id = p_attempt;
  return paths;
end $$;
revoke all on function public.ax_delete_attempt(uuid) from public, anon;
grant execute on function public.ax_delete_attempt(uuid) to authenticated;

drop policy if exists ax_rec_admin_delete on storage.objects;
create policy ax_rec_admin_delete on storage.objects for delete to authenticated
  using (bucket_id = 'exam-recordings' and public.is_admin());
