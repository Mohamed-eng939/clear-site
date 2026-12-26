-- 045: Listening on (applied 26 Dec 2026 on Mohamed's yes, together with 044).
-- Audio is served by the site itself from public/placement/audio/<code>.mp3 (audio_path 'static/<code>.mp3').
update public.placement_passages set audio_path = 'static/' || code || '.mp3', status = 'approved', updated_at = now() where section = 'listening';
update public.placement_items set status = 'approved', updated_at = now() where passage_id in (select id from public.placement_passages where section = 'listening');
update public.placement_thresholds set cfg = cfg || '{"listening_enabled": true}'::jsonb where id = 1;
