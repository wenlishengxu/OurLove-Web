begin;

-- Extend the existing preferences and outbox. Previously chosen values are untouched.
alter table public.notification_preferences
  add column diary_enabled boolean not null default false,
  add column album_enabled boolean not null default false,
  add column travel_enabled boolean not null default false,
  add column message_enabled boolean not null default false,
  add column milestone_enabled boolean not null default false,
  add column wish_enabled boolean not null default false;

create table public.notification_events (
  id uuid primary key default gen_random_uuid(),
  from_user_id uuid not null references auth.users(id),
  to_user_id uuid not null references auth.users(id),
  category text not null check(category in ('diary','album','travel','message','milestone','wish')),
  event_type text not null check(event_type in ('diary_published','diary_updated','diary_removed','album_created','album_removed','photos_added','photo_removed','travel_created','travel_updated','travel_removed','message_created','message_removed','milestone_created','milestone_updated','milestone_removed','wish_created','wish_updated','wish_completed','wish_reopened','wish_removed')),
  entity_id uuid not null,
  operation_key text not null unique check(length(operation_key)<=240),
  payload jsonb not null default '{}' check(jsonb_typeof(payload)='object' and octet_length(payload::text)<=4000),
  created_at timestamptz not null default clock_timestamp(),
  check(from_user_id<>to_user_id)
);
create index notification_events_time on public.notification_events(created_at desc,id);
alter table public.notification_events enable row level security;
revoke all on public.notification_events from public,anon,authenticated;
grant all on public.notification_events to service_role;
grant select(id,from_user_id,to_user_id,category,event_type,entity_id,payload,created_at) on public.notification_events to authenticated;
create policy notification_event_read on public.notification_events for select to authenticated
  using ((select public.is_allowed_user()) and (from_user_id=(select auth.uid()) or to_user_id=(select auth.uid())));

alter table public.garden_notifications add column site_event_id uuid references public.notification_events(id),
  add column category text not null default 'garden';
alter table public.garden_notifications drop constraint garden_notifications_kind_check;
alter table public.garden_notifications drop constraint garden_notifications_check;
alter table public.garden_notifications add constraint notification_kind_check check(kind in ('event','test','record')),
  add constraint notification_event_kind_check check(
    (kind='event' and event_id is not null and site_event_id is null and test_request_id is null) or
    (kind='record' and site_event_id is not null and event_id is null and test_request_id is null) or
    (kind='test' and test_request_id is not null and event_id is null and site_event_id is null)),
  add unique(site_event_id,recipient_user_id);
update public.garden_notifications q set category=case when q.kind='test' then 'test' else e.tree_type end
  from public.garden_events e where q.event_id=e.id;
update public.garden_notifications set category='test' where kind='test';
alter table public.garden_notifications add constraint notification_category_check
  check(category in ('heart','mood','diary','album','travel','message','milestone','wish','test'));
grant select(site_event_id,category) on public.garden_notifications to authenticated;

create function public.notification_category_enabled(p_user uuid,p_category text) returns boolean
language sql stable security definer set search_path='' as $$
  select coalesce((select enabled and case p_category
    when 'heart' then heart_enabled when 'mood' then mood_enabled when 'diary' then diary_enabled
    when 'album' then album_enabled when 'travel' then travel_enabled when 'message' then message_enabled
    when 'milestone' then milestone_enabled when 'wish' then wish_enabled else false end
    from public.notification_preferences where user_id=p_user),false);
$$;
revoke all on function public.notification_category_enabled(uuid,text) from public,anon,authenticated;

create function public.notification_queue_identity() returns trigger
language plpgsql security definer set search_path='' as $$
declare receiver uuid;
begin
  if new.kind='event' then
    select to_user_id,tree_type into receiver,new.category from public.garden_events where id=new.event_id;
  elsif new.kind='record' then
    select to_user_id,category into receiver,new.category from public.notification_events where id=new.site_event_id;
  else new.category:='test';return new;
  end if;
  if receiver is null or receiver<>new.recipient_user_id then raise exception 'Invalid notification recipient' using errcode='22023';end if;
  return new;
end;
$$;
revoke all on function public.notification_queue_identity() from public,anon,authenticated;
create trigger notification_queue_identity before insert on public.garden_notifications for each row execute function public.notification_queue_identity();

create function public.notification_enqueue(p_actor uuid,p_category text,p_type text,p_entity uuid,p_key text,p_payload jsonb default '{}') returns uuid
language plpgsql security definer set search_path='' as $$
declare receiver uuid; event_uuid uuid;
begin
  if p_actor is null or not exists(select 1 from public.allowed_users where user_id=p_actor)
    or (select count(*) from public.allowed_users)<>2 then return null;end if;
  select user_id into receiver from public.allowed_users where user_id<>p_actor;
  insert into public.notification_preferences(user_id) values(receiver) on conflict do nothing;
  insert into public.notification_events(from_user_id,to_user_id,category,event_type,entity_id,operation_key,payload)
    values(p_actor,receiver,p_category,p_type,p_entity,p_actor::text||':'||p_key,p_payload)
    on conflict(operation_key) do nothing returning id into event_uuid;
  if event_uuid is null then select id into event_uuid from public.notification_events where operation_key=p_actor::text||':'||p_key;return event_uuid;end if;
  insert into public.garden_notifications(kind,site_event_id,recipient_user_id,status)
    values('record',event_uuid,receiver,case when public.notification_category_enabled(receiver,p_category) then 'pending' else 'skipped' end);
  return event_uuid;
end;
$$;
revoke all on function public.notification_enqueue(uuid,text,text,uuid,text,jsonb) from public,anon,authenticated;

create function public.notification_record_change() returns trigger
language plpgsql security definer set search_path='' as $$
declare previous jsonb; current_row jsonb; actor uuid:=auth.uid(); category_name text; type_name text; data jsonb:='{}'; entity uuid; key_text text;
begin
  if tg_op<>'INSERT' then previous:=to_jsonb(old);end if;
  if tg_op<>'DELETE' then current_row:=to_jsonb(new);end if;
  entity:=coalesce((current_row->>'id')::uuid,(previous->>'id')::uuid);
  -- All these tables use the existing authenticated writer, never a client-supplied sender.
  if actor is null or not public.is_allowed_user() then return null;end if;
  if tg_table_name='diaries' then
    category_name:='diary';
    if tg_op='INSERT' and current_row->>'status'='published' then type_name:='diary_published';
    elsif tg_op='UPDATE' and previous->>'status'<>'published' and current_row->>'status'='published' then type_name:='diary_published';
    elsif tg_op='DELETE' and previous->>'status'='published' then type_name:='diary_removed';
    elsif tg_op='UPDATE' and previous->>'status'='published' and current_row->>'status'<>'published' then type_name:='diary_removed';
    elsif tg_op='UPDATE' and current_row->>'status'='published' and (previous-'updated_at') is distinct from (current_row-'updated_at') then type_name:='diary_updated';end if;
    -- No diary title, body, attachments or reason is copied into the third-party event.
  elsif tg_table_name='albums' then
    category_name:='album';if tg_op='INSERT' then type_name:='album_created';elsif tg_op='DELETE' then type_name:='album_removed';end if;
  elsif tg_table_name='travels' then
    category_name:='travel';
    if tg_op='INSERT' then type_name:='travel_created';elsif tg_op='DELETE' then type_name:='travel_removed';
    elsif (previous-array['updated_at','album_id','diary_id']) is distinct from (current_row-array['updated_at','album_id','diary_id']) then type_name:='travel_updated';end if;
    data:=jsonb_build_object('title',coalesce(current_row,previous)->>'title','place',coalesce(current_row,previous)->>'place','event_date',coalesce(current_row,previous)->>'event_date');
  elsif tg_table_name='messages' then
    category_name:='message';if tg_op='INSERT' then type_name:='message_created';elsif tg_op='DELETE' then type_name:='message_removed';end if;
  elsif tg_table_name in ('anniversaries','memories') then
    category_name:='milestone';data:=jsonb_build_object('kind',case when tg_table_name='anniversaries' then 'anniversary' else 'memory' end);
    if tg_op='INSERT' then type_name:='milestone_created';elsif tg_op='DELETE' then type_name:='milestone_removed';
    elsif (previous-array['updated_at','album_id','diary_id']) is distinct from (current_row-array['updated_at','album_id','diary_id']) then type_name:='milestone_updated';end if;
  elsif tg_table_name='wishes' then
    category_name:='wish';
    if tg_op='INSERT' then type_name:='wish_created';elsif tg_op='DELETE' then type_name:='wish_removed';
    elsif previous->>'completed_at' is null and current_row->>'completed_at' is not null then type_name:='wish_completed';
    elsif previous->>'completed_at' is not null and current_row->>'completed_at' is null then type_name:='wish_reopened';
    elsif (previous-array['updated_at','photo_id']) is distinct from (current_row-array['updated_at','photo_id']) then type_name:='wish_updated';end if;
  end if;
  if type_name is not null then
    key_text:=tg_table_name||':'||entity::text||':'||tg_op||':'||txid_current()::text||':'||md5(coalesce(current_row,previous)::text);
    perform public.notification_enqueue(actor,category_name,type_name,entity,key_text,data);
  end if;
  return null;
end;
$$;
revoke all on function public.notification_record_change() from public,anon,authenticated;
do $$ declare t text;begin
  foreach t in array array['diaries','albums','travels','messages','anniversaries','memories','wishes'] loop
    execute format('create trigger notification_record_change after insert or update or delete on public.%I for each row execute function public.notification_record_change()',t);
    -- Stable client-generated creation IDs make a lost-response retry conflict, not insert twice.
    execute format('grant insert(id) on public.%I to authenticated',t);
  end loop;
end $$;

create table public.notification_upload_batches (
  id uuid primary key,actor_user_id uuid not null references auth.users(id),
  photo_ids uuid[] not null check(cardinality(photo_ids) between 1 and 100),
  closed_at timestamptz,expires_at timestamptz not null default clock_timestamp()+interval '5 minutes',
  event_id uuid references public.notification_events(id),created_at timestamptz not null default clock_timestamp()
);
create table public.notification_photo_publications (
  photo_id uuid primary key, actor_user_id uuid not null references auth.users(id),
  batch_id uuid references public.notification_upload_batches(id),ready_at timestamptz not null default clock_timestamp()
);
-- A permanent success receipt survives deletion and prevents ready->error->ready duplicates.
insert into public.notification_photo_publications(photo_id,actor_user_id)
  select id,user_id from public.photos where status='ready';
alter table public.photos add column notification_batch_id uuid references public.notification_upload_batches(id);
alter table public.notification_upload_batches enable row level security;
alter table public.notification_photo_publications enable row level security;
revoke all on public.notification_upload_batches,public.notification_photo_publications from public,anon,authenticated;
grant all on public.notification_upload_batches,public.notification_photo_publications to service_role;

create function public.notification_begin_photo_batch(p_actor uuid,p_batch uuid,p_photos uuid[]) returns void
language plpgsql security definer set search_path='' as $$
declare existing public.notification_upload_batches;
begin
  if not exists(select 1 from public.allowed_users where user_id=p_actor) then raise exception 'Member access required' using errcode='42501';end if;
  if p_batch is null or p_photos is null or cardinality(p_photos) not between 1 and 100 or array_position(p_photos,null) is not null
    or (select count(distinct x) from unnest(p_photos) x)<>cardinality(p_photos) then raise exception 'Invalid photo batch' using errcode='22023';end if;
  if exists(select 1 from public.photos where id=any(p_photos) and user_id<>p_actor) then raise exception 'Invalid photo owner' using errcode='42501';end if;
  if not exists(select 1 from public.notification_upload_batches where id=p_batch)
    and not public.garden_take_budget(p_actor,'photo-batches',20,60) then raise exception 'Photo batch rate limit reached';end if;
  insert into public.notification_upload_batches(id,actor_user_id,photo_ids) values(p_batch,p_actor,p_photos) on conflict do nothing;
  select * into strict existing from public.notification_upload_batches where id=p_batch for update;
  if existing.actor_user_id<>p_actor or existing.photo_ids<>p_photos then raise exception 'Batch ID reused' using errcode='22023';end if;
  -- Repeating declaration is safe; attaching another file to a closed batch is not.
end;
$$;
create function public.notification_start_photo_upload(p_actor uuid,p_batch uuid,p_photo uuid) returns void
language plpgsql security definer set search_path='' as $$
declare batch public.notification_upload_batches;
begin
  select * into strict batch from public.notification_upload_batches where id=p_batch for update;
  if batch.actor_user_id<>p_actor or not (p_photo=any(batch.photo_ids)) or batch.closed_at is not null then
    raise exception 'Photo batch is closed or invalid' using errcode='22023';end if;
  update public.notification_upload_batches set expires_at=clock_timestamp()+interval '5 minutes' where id=p_batch;
  update public.garden_notifications set next_attempt_at=clock_timestamp()+interval '5 minutes' where site_event_id=batch.event_id and status='pending';
end;
$$;
create function public.notification_photo_ready() returns trigger
language plpgsql security definer set search_path='' as $$
declare batch public.notification_upload_batches; fresh uuid; event_uuid uuid;
begin
  if new.status<>'ready' then return new;end if;
  if exists(select 1 from public.notification_photo_publications where photo_id=new.id) then return new;end if;
  -- Imported files and old clients remain silent, but later manual deletion can identify a shared photo.
  if new.source<>'web' or new.notification_batch_id is null then
    insert into public.notification_photo_publications(photo_id,actor_user_id) values(new.id,new.user_id) on conflict do nothing;
    return new;
  end if;
  select * into strict batch from public.notification_upload_batches where id=new.notification_batch_id for update;
  if batch.actor_user_id<>new.user_id or not(new.id=any(batch.photo_ids)) or batch.closed_at is not null then
    raise exception 'Photo batch is closed or invalid' using errcode='22023';end if;
  insert into public.notification_photo_publications(photo_id,actor_user_id,batch_id) values(new.id,new.user_id,batch.id)
    on conflict do nothing returning photo_id into fresh;
  if fresh is null then return new;end if;
  event_uuid:=public.notification_enqueue(new.user_id,'album','photos_added',batch.id,'photo-batch:'||batch.id::text,'{}');
  update public.notification_upload_batches set event_id=event_uuid,expires_at=clock_timestamp()+interval '5 minutes' where id=batch.id;
  update public.garden_notifications set next_attempt_at=clock_timestamp()+interval '5 minutes' where site_event_id=event_uuid and status='pending';
  return new;
end;
$$;
create trigger notification_photo_ready before insert or update on public.photos for each row execute function public.notification_photo_ready();

create function public.notification_finish_photo_batch(p_actor uuid,p_batch uuid) returns void
language plpgsql security definer set search_path='' as $$
declare batch public.notification_upload_batches; total integer; destination uuid;
begin
  select * into strict batch from public.notification_upload_batches where id=p_batch for update;
  if batch.actor_user_id<>p_actor then raise exception 'Invalid batch owner' using errcode='42501';end if;
  if batch.closed_at is not null then return;end if;
  select count(*)::int into total from public.notification_photo_publications where batch_id=p_batch;
  select case when count(distinct p.album_id)=1 and count(*)=count(p.album_id) then (array_agg(p.album_id))[1] else null end into destination
    from public.photos p join public.notification_photo_publications r on r.photo_id=p.id where r.batch_id=p_batch;
  update public.notification_upload_batches set closed_at=clock_timestamp() where id=p_batch;
  update public.notification_events set payload=jsonb_build_object('count',total,'album_id',destination) where id=batch.event_id;
  update public.garden_notifications set next_attempt_at=clock_timestamp() where site_event_id=batch.event_id and status='pending';
end;
$$;
create function public.notification_close_expired_batches() returns void
language plpgsql security definer set search_path='' as $$
declare batch record;
begin
  -- Lock order is batch -> event -> outbox everywhere. Open batches are never claimed.
  for batch in select id,actor_user_id from public.notification_upload_batches where closed_at is null and expires_at<=clock_timestamp() for update skip locked limit 40 loop
    perform public.notification_finish_photo_batch(batch.actor_user_id,batch.id);
  end loop;
end;
$$;
create function public.notification_delete_photo(p_actor uuid,p_photo uuid) returns boolean
language plpgsql security definer set search_path='' as $$
declare photo public.photos; was_shared boolean;
begin
  select * into photo from public.photos where id=p_photo for update;
  if not found then return true;end if;
  if photo.user_id<>p_actor or not exists(select 1 from public.allowed_users where user_id=p_actor) then raise exception 'Invalid photo owner' using errcode='42501';end if;
  if photo.status<>'deleting' then raise exception 'Photo deletion was not prepared' using errcode='22023';end if;
  was_shared:=exists(select 1 from public.notification_photo_publications where photo_id=p_photo);
  delete from public.photos where id=p_photo;
  if was_shared then perform public.notification_enqueue(p_actor,'album','photo_removed',p_photo,'photo-removed:'||p_photo::text,'{}');end if;
  return true;
end;
$$;
revoke all on function public.notification_begin_photo_batch(uuid,uuid,uuid[]),public.notification_start_photo_upload(uuid,uuid,uuid),
  public.notification_photo_ready(),public.notification_finish_photo_batch(uuid,uuid),public.notification_close_expired_batches(),public.notification_delete_photo(uuid,uuid)
  from public,anon,authenticated;
grant execute on function public.notification_begin_photo_batch(uuid,uuid,uuid[]),public.notification_start_photo_upload(uuid,uuid,uuid),
  public.notification_finish_photo_batch(uuid,uuid),public.notification_delete_photo(uuid,uuid) to service_role;

create function public.notification_save_preferences(p_enabled boolean,p_heart boolean,p_mood boolean,p_diary boolean,p_album boolean,p_travel boolean,p_message boolean,p_milestone boolean,p_wish boolean,p_quiet_start time default null,p_quiet_end time default null)
returns public.notification_preferences language plpgsql security definer set search_path='' as $$
declare saved public.notification_preferences;
begin
  if not public.is_allowed_user() then raise exception 'Member access required' using errcode='42501';end if;
  if array_position(array[p_enabled,p_heart,p_mood,p_diary,p_album,p_travel,p_message,p_milestone,p_wish],null) is not null
    or ((p_quiet_start is null)<>(p_quiet_end is null)) or p_quiet_start=p_quiet_end then raise exception 'Invalid notification preferences' using errcode='22023';end if;
  if not public.garden_take_budget(auth.uid(),'preferences',10,60) then raise exception 'Garden rate limit reached';end if;
  insert into public.notification_preferences(user_id,enabled,heart_enabled,mood_enabled,diary_enabled,album_enabled,travel_enabled,message_enabled,milestone_enabled,wish_enabled,quiet_hours_start,quiet_hours_end)
    values(auth.uid(),p_enabled,p_heart,p_mood,p_diary,p_album,p_travel,p_message,p_milestone,p_wish,p_quiet_start,p_quiet_end)
  on conflict(user_id) do update set enabled=excluded.enabled,heart_enabled=excluded.heart_enabled,mood_enabled=excluded.mood_enabled,
    diary_enabled=excluded.diary_enabled,album_enabled=excluded.album_enabled,travel_enabled=excluded.travel_enabled,message_enabled=excluded.message_enabled,
    milestone_enabled=excluded.milestone_enabled,wish_enabled=excluded.wish_enabled,quiet_hours_start=excluded.quiet_hours_start,quiet_hours_end=excluded.quiet_hours_end,updated_at=clock_timestamp()
  returning * into saved;return saved;
end;
$$;
revoke all on function public.notification_save_preferences(boolean,boolean,boolean,boolean,boolean,boolean,boolean,boolean,boolean,time,time) from public,anon;
grant execute on function public.notification_save_preferences(boolean,boolean,boolean,boolean,boolean,boolean,boolean,boolean,boolean,time,time) to authenticated;

-- The extended queue claim is appended below; delivery, HMAC receipts and quotas remain 007.

create or replace function public.garden_claim_notifications(p_actor uuid default null,p_limit integer default 4) returns jsonb
language plpgsql security definer set search_path='' as $$
declare n record; pref public.notification_preferences; local_now timestamp; local_end timestamp;
  local_time time; quiet boolean; claimed jsonb:='[]'; ticket uuid; count_claimed integer:=0; budget_at timestamptz;
begin
  if p_actor is not null and not public.garden_take_budget(p_actor,'dispatch-minute',10,60) then return '[]'::jsonb; end if;
  perform public.notification_close_expired_batches();
  update public.garden_notifications set status='unknown',error_message='发送结果未确认，请核对服务记录；未自动重发。',updated_at=clock_timestamp()
    where status='sending' and lease_expires_at<clock_timestamp();
  for n in select q.*,coalesce(e.from_user_id,s.from_user_id) as from_user_id,coalesce(e.to_user_id,s.to_user_id) as to_user_id,e.tree_type,e.action,e.score_before,e.score_after,coalesce(e.created_at,s.created_at) as event_time,s.event_type,s.entity_id,s.payload
    from public.garden_notifications q left join public.garden_events e on e.id=q.event_id
    left join public.notification_events s on s.id=q.site_event_id
    left join public.notification_upload_batches b on b.id=s.entity_id and s.event_type='photos_added'
    where q.status='pending' and q.next_attempt_at<=clock_timestamp() and q.retry_count<3
      and (s.event_type is distinct from 'photos_added' or b.closed_at is not null)
      and (p_actor is null or coalesce(e.from_user_id,s.from_user_id)=p_actor or (q.kind='test' and q.recipient_user_id=p_actor))
    order by q.created_at,q.id for update of q skip locked limit 40
  loop
    if count_claimed>=least(greatest(p_limit,1),4) then exit; end if;
    if not exists(select 1 from public.allowed_users where user_id=n.recipient_user_id)
      or (n.kind<>'test' and not exists(select 1 from public.allowed_users where user_id=n.from_user_id)) then
      update public.garden_notifications set status='skipped',error_message='成员已不在白名单中。',updated_at=clock_timestamp() where id=n.id;
      continue;
    end if;
    select * into pref from public.notification_preferences where user_id=n.recipient_user_id;
    if n.kind<>'test' and not public.notification_category_enabled(n.recipient_user_id,n.category) then
      update public.garden_notifications set status='skipped',error_message='已按接收方的通知设置跳过。',updated_at=clock_timestamp() where id=n.id;
      continue;
    end if;
    if n.category='diary' and n.event_type in ('diary_published','diary_updated')
      and not exists(select 1 from public.diaries where id=n.entity_id and status='published') then
      update public.garden_notifications set status='skipped',error_message='日记已取消共享或删除。',updated_at=clock_timestamp() where id=n.id;
      continue;
    end if;
    local_now:=clock_timestamp() at time zone 'Asia/Shanghai'; local_time:=local_now::time;
    quiet:=pref.quiet_hours_start is not null and pref.quiet_hours_end is not null and
      case when pref.quiet_hours_start<pref.quiet_hours_end then local_time>=pref.quiet_hours_start and local_time<pref.quiet_hours_end
      else local_time>=pref.quiet_hours_start or local_time<pref.quiet_hours_end end;
    -- A deliberately requested test bypasses DND; ordinary events wait until its end.
    if n.kind<>'test' and quiet then
      local_end:=local_now::date+pref.quiet_hours_end;
      if local_end<=local_now then local_end:=local_end+interval '1 day'; end if;
      update public.garden_notifications set next_attempt_at=local_end at time zone 'Asia/Shanghai',updated_at=clock_timestamp() where id=n.id;
      continue;
    end if;
    budget_at:=public.garden_reserve_push(n.recipient_user_id);
    if budget_at is not null then
      update public.garden_notifications set next_attempt_at=budget_at,updated_at=clock_timestamp() where id=n.id;
      continue;
    end if;
    ticket:=gen_random_uuid();
    update public.garden_notifications set status='sending',retry_count=retry_count+1,lease_token=ticket,
      lease_expires_at=clock_timestamp()+interval '90 seconds',updated_at=clock_timestamp() where id=n.id;
    -- No evaluation reason, profile, diary, or token is placed in dispatch payloads.
    claimed:=claimed||jsonb_build_array(jsonb_build_object('id',n.id,'lease_token',ticket,'recipient_user_id',n.recipient_user_id,
      'kind',n.kind,'tree_type',n.tree_type,'action',n.action,'score_before',n.score_before,'score_after',n.score_after,
      'event_time',coalesce(n.event_time,n.created_at),'retry_count',n.retry_count+1,
      'category',n.category,'event_type',n.event_type,'entity_id',n.entity_id,'payload',n.payload));
    count_claimed:=count_claimed+1;
  end loop;
  return claimed;
end;
$$;


commit;
