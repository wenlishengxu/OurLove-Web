begin;

-- Hide draft content and prevent links to a diary while it is a draft.
create function public.require_published_diary_link() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if new.diary_id is not null then
    if not exists(select 1 from public.diaries where id = new.diary_id and status = 'published') then
      raise exception 'A linked diary must be published';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public.require_published_diary_link() from public, anon, authenticated;
create trigger require_published_diary before insert or update of diary_id on public.memories
  for each row execute function public.require_published_diary_link();
create trigger require_published_diary before insert or update of diary_id on public.travels
  for each row execute function public.require_published_diary_link();

create function public.detach_private_diary() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.memories set diary_id = null where diary_id = new.id;
  update public.travels set diary_id = null where diary_id = new.id;
  return new;
end;
$$;
revoke all on function public.detach_private_diary() from public, anon, authenticated;
create trigger detach_private_diary after update of status on public.diaries
  for each row when (old.status = 'published' and new.status = 'draft')
  execute function public.detach_private_diary();

create index memories_diary_idx on public.memories(diary_id) where diary_id is not null;
create index travels_diary_idx on public.travels(diary_id) where diary_id is not null;
commit;
