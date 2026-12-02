-- 024: let a student's page group slides and files by level and session.
-- Students cannot read cur_levels / cur_lessons (they hold teacher plans and notes), so this
-- function returns ONLY safe columns (level code, name, position; session number and title, and
-- the ids of this student's own materials in that session) for sessions in which the student has
-- a file or a slide deck she may see. Staff may ask for any student.
drop function if exists public.student_file_index(uuid);
create or replace function public.student_file_index(p_student uuid)
returns table (cur_lesson_id uuid, number int, title text, level_code text, level_name text, level_position int, material_ids uuid[])
language sql stable security definer set search_path to 'public'
as $$
  select cl.id, cl.number, cl.title, lv.code, lv.name, lv.position,
         coalesce((select array_agg(m.id order by m.created_at) from public.materials m join public.cur_files cf on cf.id = m.cur_file_id
                    where m.student_id = p_student and cf.lesson_id = cl.id), '{}'::uuid[])
    from public.cur_lessons cl
    join public.cur_levels lv on lv.id = cl.level_id
   where (public.is_staff() or p_student in (select public.my_student_ids()))
     and (
       cl.id in (select cf.lesson_id from public.materials m join public.cur_files cf on cf.id = m.cur_file_id where m.student_id = p_student)
       or cl.id in (select d.cur_lesson_id from public.decks d
                     where d.visible_to_students
                       and d.cur_lesson_id in (select l.cur_lesson_id from public.lessons l where l.student_id = p_student and l.cur_lesson_id is not null))
     )
$$;
revoke all on function public.student_file_index(uuid) from public, anon;
grant execute on function public.student_file_index(uuid) to authenticated;
