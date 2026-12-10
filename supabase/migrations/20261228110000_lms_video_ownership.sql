-- A lesson takes only its own course's video, and only the server says a video is ready.
--
-- lms_teach_video_set accepted any VdoCipher id, so a creator calling it directly could attach a
-- video from another creator's course and play it. lms_teach_video_mark let a creator mark their own
-- video 'ready' without VdoCipher's word, which skips the publish check.

create or replace function public.lms_teach_video_set(p_lesson uuid, p_video_id text, p_source text, p_seconds integer)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_title text;
  v_course uuid := public.lms_teach_video_target(p_lesson);
  secs integer := least(greatest(coalesce(p_seconds, 0), 0), 86400);
begin
  if p_video_id is null or p_video_id !~ '^[0-9a-zA-Z]{16,64}$' then
    raise exception 'That video id isn''t valid.' using errcode = 'P0001';
  end if;
  if p_source is null or p_source not like v_course::text || '/' || p_lesson::text || '/%' or p_source ~ '\.\.' then
    raise exception 'That file does not belong to this lesson.' using errcode = 'P0001';
  end if;
  -- New: the video must not belong to another course.
  if exists (
    select 1 from public.lms_lessons l
    join public.lms_course_versions v on v.id = l.course_version_id
    where l.video_id = p_video_id and v.course_id <> v_course
  ) then
    raise exception 'That video belongs to another course.' using errcode = 'P0001';
  end if;
  update public.lms_lessons
     set video_id = p_video_id, video_status = 'processing', video_checked_at = now(), video_source_path = p_source,
         duration_seconds = case when secs > 0 then secs else duration_seconds end
   where id = p_lesson
  returning title into v_title;
  perform private.lms_audit('video.attached', 'lms_lessons', p_lesson::text, 'Sent a video to VdoCipher for "' || v_title || '"');
end;
$$;

revoke all on function public.lms_teach_video_set(uuid, text, text, integer) from public, anon;
grant execute on function public.lms_teach_video_set(uuid, text, text, integer) to authenticated;

-- The server records VdoCipher's answer with lms_video_mark_by_id (service role), as the webhook does.
drop function public.lms_teach_video_mark(uuid, text, text, integer);
