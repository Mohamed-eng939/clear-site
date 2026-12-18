-- 040_placement_approve_bank.sql: load the written part and the speaking tasks into the live online placement test.
-- Why: the live test serves approved content only, and the whole bank was still draft. So real candidates
-- (7 Nov, 7 Nov, 20 Nov 2026) got no questions and no speaking tasks, and the test submitted itself.
-- What: approves vocabulary and grammar items, reading texts with their questions, and speaking prompts.
-- Listening stays draft and switched off (no audio yet). Nothing is deleted; retired rows stay retired.
-- Run only after Mohamed's yes.

update public.placement_items    set status = 'approved', updated_at = now()
  where section = 'vocab_grammar' and status = 'draft';

update public.placement_passages set status = 'approved', updated_at = now()
  where section = 'reading' and status = 'draft';

update public.placement_items i  set status = 'approved', updated_at = now()
  where i.section = 'reading' and i.status = 'draft'
    and exists (select 1 from public.placement_passages p where p.id = i.passage_id and p.status = 'approved');

update public.placement_prompts  set status = 'approved', updated_at = now()
  where status = 'draft';

-- more time to read each speaking task before recording starts (was 10 seconds)
update public.placement_prompts set prep_seconds = 15, updated_at = now() where prep_seconds < 15;
