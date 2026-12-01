begin;

-- PostgreSQL evaluates these reads as the caller, including the source tables' RLS.
create view public.timeline_entries with (security_invoker=true) as
  select 'memory'::text as kind, id, user_id, title, event_date, left(notes, 260) as notes,
         album_id, diary_id, created_at, updated_at from public.memories
  union all
  select 'diary', id, user_id, title, diary_date, left(content,260), null::uuid, id,
         created_at, updated_at from public.diaries where status='published'
  union all
  select 'photo', id, user_id, coalesce(nullif(caption,''),'一张照片'),
         coalesce(taken_at,(created_at at time zone 'UTC')::date), '', album_id, null,
         created_at, updated_at from public.photos where status='ready'
  union all
  select 'travel', id, user_id, title, event_date, left(place || ' · ' || notes,260), album_id,
         diary_id, created_at, updated_at from public.travels
  union all
  select 'anniversary', id, user_id, title, event_date, left(notes,260), null::uuid, null::uuid,
         created_at, updated_at from public.anniversaries;

revoke all on public.timeline_entries from public, anon, authenticated;
grant select on public.timeline_entries to authenticated;

-- Literal, parameterized title/body search. PostgREST applies ordering and pagination.
create function public.journal_search(term text) returns setof public.diaries
language sql stable security invoker set search_path='' as $$
  select d.* from public.diaries d where strpos(lower(d.title),lower(term))>0
      or strpos(lower(d.content),lower(term))>0;
$$;
create function public.journal_days(month_start date, term text, visibility text)
returns table(entry_date date, entries bigint)
language sql stable security invoker set search_path='' as $$
  select d.diary_date, count(*) from public.diaries d
  where d.diary_date >= month_start and d.diary_date < month_start + interval '1 month'
    and (visibility='' or d.status=visibility)
    and (term='' or strpos(lower(d.title),lower(term))>0 or strpos(lower(d.content),lower(term))>0)
  group by d.diary_date;
$$;
revoke all on function public.journal_search(text), public.journal_days(date,text,text) from public, anon, authenticated;
grant execute on function public.journal_search(text), public.journal_days(date,text,text) to authenticated;

-- Only newly attached IDs require validation. Unlinking a deleted file must still work if
-- another attachment is awaiting deletion. Cleanup never grants any client update privileges.
create or replace function public.validate_diary_photos() returns trigger language plpgsql set search_path='' as $$
declare existing uuid[] := '{}';
begin
  if tg_op='UPDATE' then existing := old.photos; end if;
  if exists(select 1 from unnest(new.photos) p where p is null or (not (p=any(existing))
    and not exists(select 1 from public.photos f where f.id=p and f.status='ready')))
    then raise exception 'Invalid photo reference'; end if;
  return new;
end;
$$;
create function public.unlink_diary_photo() returns trigger language plpgsql security definer set search_path='' as $$
begin
  update public.diaries set photos=array_remove(photos,old.id)
    where photos @> array[old.id];
  return old;
end;
$$;
revoke all on function public.unlink_diary_photo() from public, anon, authenticated;
create trigger unlink_diary_photo after delete on public.photos for each row execute function public.unlink_diary_photo();
commit;
