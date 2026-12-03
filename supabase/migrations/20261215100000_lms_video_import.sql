-- Lesson videos as OAS (00770_vdocipher_videos), on Supabase instead of R2: the creator's browser
-- uploads the file to the private lms-videos bucket (a signed upload link), the server checks it
-- and asks VdoCipher to import it from a signed link that works for a few hours (importUrl). The
-- lesson is Processing straight away until VdoCipher says it's ready: its webhook, or the editor
-- asking while it waits. Either way the server asks VdoCipher for the status itself. Our copy of
-- the file stays in the bucket (video_source_path), as OAS keeps it in R2.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('lms-videos', 'lms-videos', false, 52428800, array['video/mp4', 'video/quicktime', 'video/webm'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

alter table public.lms_lessons
  add column if not exists video_source_path text
    check (video_source_path is null or (video_source_path !~ '\.\.' and length(video_source_path) <= 400));

-- The lesson's new video: VdoCipher's id and our copy of the file. Processing until VdoCipher is
-- done; the length read in the browser stands in until VdoCipher's own arrives.
drop function if exists public.lms_teach_video_set(uuid, text);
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

-- VdoCipher's length is the true one: take it whenever it is known.
create or replace function public.lms_teach_video_mark(p_lesson uuid, p_video_id text, p_status text, p_seconds integer)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.lms_teach_video_target(p_lesson);
  if p_status not in ('uploading', 'processing', 'ready', 'failed') then
    raise exception 'Unknown video status.' using errcode = 'P0001';
  end if;
  update public.lms_lessons
     set video_status = p_status, video_checked_at = now(),
         duration_seconds = case when coalesce(p_seconds, 0) between 1 and 86400 then p_seconds else duration_seconds end
   where id = p_lesson and video_id = p_video_id;
end;
$$;

-- The webhook (server only, after it asked VdoCipher itself): every lesson using this video.
create or replace function public.lms_video_mark_by_id(p_video_id text, p_status text, p_seconds integer)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  n integer;
begin
  if p_video_id is null or p_video_id !~ '^[0-9a-zA-Z]{16,64}$' or p_status not in ('processing', 'ready', 'failed') then
    raise exception 'Check what you sent.' using errcode = 'P0001';
  end if;
  update public.lms_lessons
     set video_status = p_status, video_checked_at = now(),
         duration_seconds = case when coalesce(p_seconds, 0) between 1 and 86400 then p_seconds else duration_seconds end
   where video_id = p_video_id and not is_deleted
     and (video_status is distinct from p_status
          or (coalesce(p_seconds, 0) between 1 and 86400 and duration_seconds is distinct from p_seconds));
  get diagnostics n = row_count;
  return n;
end;
$$;
revoke all on function public.lms_video_mark_by_id(text, text, integer) from public, anon, authenticated;
grant execute on function public.lms_video_mark_by_id(text, text, integer) to service_role;
