-- Placement speaking: 15 tasks picked at random per band group instead of 6 fixed slots.
-- Plan: 3 from A1 (pre-A1 to A1.L3), 3 from A2, 5 from B1, 4 from B2, always asked from easiest to hardest.
-- A task belongs to the group of its "band from" (the lowest level it suits). If a group has too few approved tasks
-- the plan is filled from the other approved tasks so the test never comes up short.
alter table public.placement_recordings drop constraint if exists placement_recordings_slot_check;
alter table public.placement_recordings add constraint placement_recordings_slot_check check (slot >= 1 and slot <= 20);

update public.placement_thresholds
   set cfg = cfg || '{"speaking_tasks": 15, "speaking_plan": {"a1": 3, "a2": 3, "b1": 5, "b2": 4}}'::jsonb where id = 1;

-- the learner sees the tasks in the order they were picked; the slot is the position (1, 2, 3 ...)
create or replace function public.pl_prompts_payload(p_ids jsonb) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'slot', t.ord::int, 'text', p.text,
      'prep_seconds', p.prep_seconds, 'max_seconds', p.max_seconds) order by t.ord), '[]'::jsonb)
  from jsonb_array_elements_text(coalesce(p_ids, '[]'::jsonb)) with ordinality t(v, ord)
  join placement_prompts p on p.id::text = t.v
$$;

create or replace function public.pl_enter_speaking(p_id uuid) returns void
language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare a public.placement_attempts; sc jsonb; pid uuid; prompts jsonb := '[]'::jsonb; pre boolean; sts text[];
        plan jsonb := coalesce(pl_cfg()->'speaking_plan', '{"a1":3,"a2":3,"b1":5,"b2":4}'::jsonb);
        grp text; bands text[]; want int; got int; chosen uuid[] := '{}';
begin
  select * into a from placement_attempts where id = p_id;
  if a.stage >= 4 then return; end if;
  pre := coalesce((a.paper->>'preview')::boolean, false);
  sts := case when pre then array['approved','draft'] else array['approved'] end;
  sc := pl_score(p_id);
  foreach grp in array array['a1','a2','b1','b2'] loop
    want := coalesce((plan->>grp)::int, 0);
    bands := case grp when 'a1' then array['pre_a1','a1_1','a1_2','a1_3'] when 'a2' then array['a2'] when 'b1' then array['b1'] else array['b2'] end;
    got := 0;
    for pid in select id from placement_prompts where status = any (sts) and band_from = any (bands) and id <> all (chosen) order by random() limit want loop
      chosen := chosen || pid; prompts := prompts || to_jsonb(pid::text); got := got + 1;
    end loop;
    if got < want then
      for pid in select id from placement_prompts where status = any (sts) and id <> all (chosen) order by random() limit (want - got) loop
        chosen := chosen || pid; prompts := prompts || to_jsonb(pid::text);
      end loop;
    end if;
  end loop;
  if not pre then
    update placement_items it set times_correct = it.times_correct + 1
      from placement_responses r where r.attempt_id = p_id and r.item_id = it.id and r.is_correct;
  end if;
  update placement_attempts set stage = 4, scores = sc, band_written = sc->>'band',
      paper = a.paper || jsonb_build_object('prompts', prompts, 'waiting_intro', true) where id = p_id;
end $$;

-- new tasks (approved so the plan works at once; retire or edit any of them in the Question bank)
insert into public.placement_prompts (code, slot, band_from, band_to, text, prep_seconds, max_seconds, status) values
 ('SP-A2-01',1,'a2','a2','Tell us about a friend or a family member. What is he or she like, and what do you do together?',15,90,'approved'),
 ('SP-A2-02',1,'a2','a2','Describe your usual weekend. What do you usually do, and what did you do last weekend?',15,90,'approved'),
 ('SP-A2-03',1,'a2','a2','Tell us about your job or your studies. What do you like about it, and what is difficult?',15,90,'approved'),
 ('SP-A2-04',1,'a2','a2','What did you do yesterday? Tell us about your day from the morning to the evening.',15,90,'approved'),
 ('SP-A2-05',1,'a2','a2','Describe the place where you live. How many rooms does it have, and which room do you like best?',15,90,'approved'),
 ('SP-A2-06',1,'a2','a2','What are you going to do next weekend or on your next holiday? Tell us your plans.',15,90,'approved'),
 ('SP-B1-01',1,'b1','b1','Describe a person who has been important in your life. Explain why this person matters to you.',15,90,'approved'),
 ('SP-B1-02',1,'b1','b1','Talk about a difficult situation you faced. What happened, and how did you deal with it?',15,90,'approved'),
 ('SP-B1-03',1,'b1','b1','Some people prefer living in a big city, others in a small town. Which do you prefer, and why?',15,90,'approved'),
 ('SP-B1-04',1,'b1','b1','Tell us about a film, a book or a series you enjoyed recently. What was it about, and would you recommend it?',15,90,'approved'),
 ('SP-B1-05',1,'b1','b1','What are the advantages and disadvantages of learning English online instead of in a classroom?',15,90,'approved'),
 ('SP-B1-06',1,'b1','b1','Describe a goal you want to reach in the next two years. What will you need to do to reach it?',15,90,'approved'),
 ('SP-B2-01',1,'b2','b2','Technology changes the way we work and study. Discuss the positive and negative effects, with examples from your own experience.',15,90,'approved'),
 ('SP-B2-02',1,'b2','b2','Do you think young people today have more opportunities than their parents had? Explain your view and consider the other side.',15,90,'approved'),
 ('SP-B2-03',1,'b2','b2','Some people say that money is the most important factor when choosing a career. To what extent do you agree?',15,90,'approved'),
 ('SP-B2-04',1,'b2','b2','Describe a time when you changed your mind about something important. What made you reconsider?',15,90,'approved'),
 ('SP-B2-05',1,'b2','b2','What should governments do to reduce traffic and pollution in big cities? Compare at least two possible solutions.',15,90,'approved'),
 ('SP-B2-06',1,'b2','b2','Is it better to have a few close friends or many acquaintances? Justify your answer.',15,90,'approved'),
 ('SP-B2-07',1,'b2','b2','Talk about a trend in your country that has changed daily life in recent years. Is it a change for the better?',15,90,'approved'),
 ('SP-B2-08',1,'b2','b2','How important is it to preserve traditions in a rapidly changing world? Give reasons and examples.',15,90,'approved'),
 ('SP-B2-09',1,'b2','b2','If you could give advice to someone starting work in your field, what would you say, and why?',15,90,'approved');
