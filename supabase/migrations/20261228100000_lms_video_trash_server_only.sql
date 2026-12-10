-- A creator's videos can be deleted only by that creator.
--
-- Every lms_teach_* function already checks that the caller created the course. The two functions
-- behind the VdoCipher removal queue did not: any staff member with an LMS menu could call them
-- directly, queue another creator's live video and have the server delete it at VdoCipher.
--
-- They are now server-only (service role). Videos still enter the queue the normal way, through the
-- triggers that fire when a creator removes their own video, lesson or course version. As a last
-- check, the server is never given a video that a kept lesson still uses.

create or replace function public.lms_video_trash_take()
returns text[] language plpgsql security definer set search_path = '' as $$
declare
  ids text[];
begin
  with taken as (
    delete from private.lms_video_trash
    where video_id in (select video_id from private.lms_video_trash order by queued_at limit 50 for update skip locked)
    returning video_id
  )
  select coalesce(array_agg(t.video_id), '{}') into ids
  from taken t
  where not exists (
    select 1 from public.lms_lessons l join public.lms_course_versions v on v.id = l.course_version_id
    where l.video_id = t.video_id and not l.is_deleted and not v.is_deleted
  );
  return ids;
end;
$$;

create or replace function public.lms_video_trash_put(p_ids text[])
returns void language plpgsql security definer set search_path = '' as $$
begin
  insert into private.lms_video_trash (video_id, attempts)
  select x, 1 from unnest(coalesce(p_ids, '{}'::text[])) as x where x ~ '^[0-9a-zA-Z]{16,64}$'
  on conflict (video_id) do update set attempts = private.lms_video_trash.attempts + 1;
end;
$$;

revoke all on function public.lms_video_trash_take() from public, anon, authenticated;
revoke all on function public.lms_video_trash_put(text[]) from public, anon, authenticated;
grant execute on function public.lms_video_trash_take() to service_role;
grant execute on function public.lms_video_trash_put(text[]) to service_role;
