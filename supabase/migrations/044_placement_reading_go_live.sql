-- 044: switch on the harder B1/B2 Reading from 043 and time every Reading text by its length.
-- Applied 26 Dec 2026 on Mohamed's yes.
-- Reading time = greatest(old band time, words / reading speed + seconds per question).
begin;

update public.placement_thresholds set cfg = cfg || '{
  "reading_wpm":        {"pre_a1":50,"a1_1":60,"a1_2":60,"a1_3":60,"a2":80,"b1":100,"b2":120},
  "reading_q_seconds":  {"pre_a1":15,"a1_1":15,"a1_2":15,"a1_3":15,"a2":20,"b1":25,"b2":30}
}'::jsonb where id = 1;

create or replace function public.pl_reading_seconds(p_pid uuid, p_band text, p_nq int) returns int
language sql stable security definer set search_path = public as $$
  select greatest(
    coalesce((c.cfg->'reading_seconds'->>p_band)::int, 60),
    ceil(coalesce(array_length(regexp_split_to_array(btrim(p.body), '\s+'), 1), 0) * 60.0
         / nullif(coalesce((c.cfg->'reading_wpm'->>p_band)::numeric, 0), 0))::int
      + p_nq * coalesce((c.cfg->'reading_q_seconds'->>p_band)::int, 20))
  from placement_passages p, placement_thresholds c
  where p.id = p_pid and c.id = 1
$$;

CREATE OR REPLACE FUNCTION public.pl_draw(p_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare a public.placement_attempts; v_cfg jsonb := pl_cfg(); sec text; pre boolean; sts text[]; lastb int; b int; fb int;
        ids jsonb; pid uuid; per int; tot int; cnt int; blk jsonb;
begin
  select * into a from placement_attempts where id = p_id;
  sec := pl_sec(a.stage);
  if a.stage < 1 or a.stage > 3 then return false; end if;
  pre := coalesce((a.paper->>'preview')::boolean, false);
  sts := case when pre then array['approved','draft'] else array['approved'] end;
  if (a.paper->'stopped'->>sec) is not null then return false; end if;
  select coalesce(max(pl_band_idx(x.v->>'band')), -1) into lastb
    from jsonb_array_elements(coalesce(a.paper->'served', '[]'::jsonb)) x(v) where x.v->>'sec' = sec;
  for b in (lastb + 1)..6 loop
    ids := null; pid := null; per := null; tot := null;
    if sec = 'vocab_grammar' then
      cnt := (v_cfg->'vg_items_per_band'->>pl_band_at(b))::int;
      select jsonb_agg(x.id) into ids from (
        select id from placement_items where section = 'vocab_grammar' and band = pl_band_at(b) and status = any (sts)
        order by random() limit cnt) x;
      if ids is not null then
        per := (v_cfg->'vg_item_seconds'->>pl_band_at(b))::int; tot := per * jsonb_array_length(ids);
      end if;
    else
      select p.id into pid from placement_passages p
        where p.section = sec and p.band = pl_band_at(b) and p.status = any (sts)
          and (pre or sec = 'reading' or p.audio_path is not null)
          and exists (select 1 from placement_items i where i.passage_id = p.id and i.status = any (sts))
        order by random() limit 1;
      if pid is not null then
        select jsonb_agg(q.id order by q.code) into ids from (
          select id, code from placement_items where passage_id = pid and status = any (sts) order by code limit 3) q;
        if sec = 'reading' then
          tot := pl_reading_seconds(pid, pl_band_at(b), jsonb_array_length(ids));
        else
          tot := (v_cfg->'listening_seconds'->>pl_band_at(b))::int;
        end if;
      end if;
    end if;
    if ids is not null then fb := b; exit; end if;
  end loop;
  if ids is null then return false; end if;
  blk := jsonb_build_object('sec', sec, 'band', pl_band_at(fb), 'ids', ids, 't', tot, 'per', per, 'pid', pid,
                            'started_at', now(), 'closed', false);
  update placement_attempts set paper = jsonb_set(paper, '{served}', coalesce(paper->'served', '[]'::jsonb) || jsonb_build_array(blk))
    where id = p_id;
  if not pre then
    update placement_items set times_served = times_served + 1 where id in (select jsonb_array_elements_text(ids)::uuid);
  end if;
  return true;
end $function$;

-- swap the B1/B2 texts: new ones on, old short ones retired (kept for history, never deleted)
update public.placement_passages set status = 'approved', updated_at = now() where code in ('R-B1-11','R-B1-12','R-B1-13','R-B2-11','R-B2-12','R-B2-13');
update public.placement_items    set status = 'approved', updated_at = now() where passage_id in (select id from public.placement_passages where code in ('R-B1-11','R-B1-12','R-B1-13','R-B2-11','R-B2-12','R-B2-13'));
update public.placement_passages set status = 'retired',  updated_at = now() where code in ('R-B1-01','R-B1-02','R-B2-01','R-B2-02');
update public.placement_items    set status = 'retired',  updated_at = now() where passage_id in (select id from public.placement_passages where code in ('R-B1-01','R-B1-02','R-B2-01','R-B2-02'));

commit;
