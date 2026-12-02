begin;

-- New feature only: the first six migrations have no garden tables or legacy scores.
-- Do not overwrite an unexpected deployment's similarly named tables.
create table public.garden_trees (
  id uuid primary key default gen_random_uuid(),
  from_user_id uuid not null references auth.users(id),
  to_user_id uuid not null references auth.users(id),
  tree_type text not null check (tree_type in ('heart','mood')),
  score integer not null default 0 check (score between 0 and 100),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(from_user_id,to_user_id,tree_type),
  check (from_user_id <> to_user_id)
);
create table public.garden_events (
  id uuid primary key default gen_random_uuid(),
  sequence bigint generated always as identity unique,
  request_id uuid not null,
  from_user_id uuid not null references auth.users(id),
  to_user_id uuid not null references auth.users(id),
  tree_type text not null check (tree_type in ('heart','mood')),
  action text not null,
  delta integer not null check (delta in (-1,1)),
  score_before integer not null check (score_before between 0 and 100),
  score_after integer not null check (score_after between 0 and 100),
  reason text not null default '' check (length(reason) <= 500),
  created_at timestamptz not null default clock_timestamp(),
  unique(from_user_id,request_id),
  check (from_user_id <> to_user_id),
  check (score_after=score_before+delta),
  check ((tree_type='heart' and action='water' and delta=1)
      or (tree_type='heart' and action='leaf' and delta=-1)
      or (tree_type='mood' and action='rain' and delta=1)
      or (tree_type='mood' and action='sun' and delta=-1))
);
create index garden_events_time on public.garden_events(created_at desc,sequence desc);
create index garden_events_filter on public.garden_events(from_user_id,tree_type,created_at desc);
create index garden_events_latest on public.garden_events(from_user_id,to_user_id,tree_type,sequence desc);

create table public.notification_preferences (
  user_id uuid primary key references auth.users(id),
  enabled boolean not null default false,
  heart_enabled boolean not null default true,
  mood_enabled boolean not null default true,
  quiet_hours_start time,
  quiet_hours_end time,
  updated_at timestamptz not null default now(),
  check ((quiet_hours_start is null and quiet_hours_end is null)
    or (quiet_hours_start is not null and quiet_hours_end is not null and quiet_hours_start<>quiet_hours_end))
);
create table public.garden_notifications (
  id uuid primary key default gen_random_uuid(),
  event_id uuid references public.garden_events(id),
  recipient_user_id uuid not null references auth.users(id),
  kind text not null default 'event' check (kind in ('event','test')),
  test_request_id uuid,
  status text not null default 'pending' check (status in ('pending','sending','accepted','delivered','failed','unknown','unconfigured','skipped')),
  retry_count integer not null default 0 check (retry_count between 0 and 3),
  provider_message_id text,
  error_message text,
  next_attempt_at timestamptz not null default now(),
  lease_token uuid,
  lease_expires_at timestamptz,
  callback_message_id text,
  callback_status text check (callback_status in ('delivered','failed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(event_id,recipient_user_id),
  unique(test_request_id,recipient_user_id),
  check ((kind='event' and event_id is not null and test_request_id is null)
      or (kind='test' and event_id is null and test_request_id is not null))
);
create index garden_notifications_queue on public.garden_notifications(status,next_attempt_at);
create index garden_notifications_recipient on public.garden_notifications(recipient_user_id,created_at desc);

-- Store even a boundary result, so retrying the same intent can never become a later action.
create table public.garden_requests (
  user_id uuid not null references auth.users(id), request_id uuid not null,
  tree_type text not null, action text not null, reason text not null,
  result jsonb not null, created_at timestamptz not null default now(),
  primary key(user_id,request_id)
);
create table public.garden_rate_limits (
  user_id uuid not null references auth.users(id), scope text not null,
  window_start timestamptz not null, hits integer not null,
  primary key(user_id,scope)
);
create table public.garden_push_budgets (
  user_id uuid primary key references auth.users(id),
  attempts timestamptz[] not null default '{}',
  paused_until timestamptz
);

do $$ declare t text; begin
  foreach t in array array['garden_trees','garden_events','notification_preferences','garden_notifications','garden_requests','garden_rate_limits','garden_push_budgets'] loop
    execute format('alter table public.%I enable row level security',t);
    execute format('revoke all on public.%I from public,anon,authenticated',t);
    execute format('grant all on public.%I to service_role',t);
  end loop;
end $$;
grant select on public.garden_trees,public.garden_events,public.notification_preferences to authenticated;
grant select(id,event_id,recipient_user_id,kind,status,retry_count,provider_message_id,error_message,next_attempt_at,created_at,updated_at)
  on public.garden_notifications to authenticated;
create policy garden_tree_read on public.garden_trees for select to authenticated
  using ((select public.is_allowed_user()) and (from_user_id=(select auth.uid()) or to_user_id=(select auth.uid())));
create policy garden_event_read on public.garden_events for select to authenticated
  using ((select public.is_allowed_user()) and (from_user_id=(select auth.uid()) or to_user_id=(select auth.uid())));
create policy garden_preferences_read on public.notification_preferences for select to authenticated
  using ((select public.is_allowed_user()) and user_id=(select auth.uid()));
create policy garden_notification_read on public.garden_notifications for select to authenticated
  using ((select public.is_allowed_user()) and recipient_user_id=(select auth.uid()));

create function public.garden_take_budget(p_user uuid,p_scope text,p_max integer,p_seconds integer) returns boolean
language plpgsql security definer set search_path='' as $$
declare start_at timestamptz; taken boolean;
begin
  -- These are local application budgets, not the provider's usage counters.
  start_at := to_timestamp(floor((extract(epoch from clock_timestamp())+28800)/p_seconds)*p_seconds-28800);
  insert into public.garden_rate_limits(user_id,scope,window_start,hits) values(p_user,p_scope,start_at,1)
  on conflict(user_id,scope) do update set window_start=excluded.window_start,
    hits=case when public.garden_rate_limits.window_start=excluded.window_start then public.garden_rate_limits.hits+1 else 1 end
    where public.garden_rate_limits.window_start<>excluded.window_start or public.garden_rate_limits.hits<p_max
  returning true into taken;
  return coalesce(taken,false);
end;
$$;
revoke all on function public.garden_take_budget(uuid,text,integer,integer) from public,anon,authenticated;

create function public.garden_reserve_push(p_user uuid) returns timestamptz
language plpgsql security definer set search_path='' as $$
declare history timestamptz[]; recent timestamptz[]; instant timestamptz:=clock_timestamp(); paused timestamptz;
begin
  insert into public.garden_push_budgets(user_id) values(p_user) on conflict do nothing;
  select attempts,paused_until into history,paused from public.garden_push_budgets where user_id=p_user for update;
  if paused>instant then return paused; end if;
  select coalesce(array_agg(t order by t),'{}') into history from unnest(history) t where t>instant-interval '24 hours';
  select coalesce(array_agg(t order by t),'{}') into recent from unnest(history) t where t>instant-interval '60 seconds';
  if cardinality(history)>=180 then return history[1]+interval '24 hours 1 second'; end if;
  if cardinality(recent)>=4 then return recent[1]+interval '61 seconds'; end if;
  update public.garden_push_budgets set attempts=array_append(history,instant) where user_id=p_user;
  return null;
end;
$$;
revoke all on function public.garden_reserve_push(uuid) from public,anon,authenticated;

create function public.garden_pause_push(p_user uuid) returns void
language sql security definer set search_path='' as $$
  insert into public.garden_push_budgets(user_id,paused_until) values(p_user,clock_timestamp()+interval '24 hours')
  on conflict(user_id) do update set paused_until=greatest(public.garden_push_budgets.paused_until,excluded.paused_until);
$$;
revoke all on function public.garden_pause_push(uuid) from public,anon,authenticated;
grant execute on function public.garden_pause_push(uuid) to service_role;

create function public.garden_initialize() returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid();
begin
  if not public.is_allowed_user() then raise exception 'Member access required' using errcode='42501'; end if;
  if (select count(*) from public.allowed_users)<>2 then
    raise exception 'Garden requires exactly two allowed members' using errcode='22023';
  end if;
  insert into public.garden_trees(from_user_id,to_user_id,tree_type)
    select a.user_id,b.user_id,t.kind from public.allowed_users a cross join public.allowed_users b
      cross join (values('heart'),('mood')) t(kind) where a.user_id<>b.user_id
    on conflict(from_user_id,to_user_id,tree_type) do nothing;
  insert into public.notification_preferences(user_id) select user_id from public.allowed_users on conflict do nothing;
  return (select coalesce(jsonb_agg(to_jsonb(t) order by t.from_user_id,t.tree_type),'[]'::jsonb)
    from public.garden_trees t where t.from_user_id=actor or t.to_user_id=actor);
end;
$$;

create function public.garden_act(p_request_id uuid,p_tree_type text,p_action text,p_reason text default '') returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); partner uuid; change integer; tree public.garden_trees;
  old public.garden_requests; event public.garden_events; result jsonb; notification uuid;
  reason_text text:=btrim(coalesce(p_reason,'')); before_score integer;
begin
  if not public.is_allowed_user() then raise exception 'Member access required' using errcode='42501'; end if;
  if p_request_id is null or p_tree_type is null or p_action is null or length(reason_text)>500 then
    raise exception 'Invalid garden operation' using errcode='22023';
  end if;
  change:=case when p_tree_type='heart' and p_action='water' then 1
    when p_tree_type='heart' and p_action='leaf' then -1
    when p_tree_type='mood' and p_action='rain' then 1
    when p_tree_type='mood' and p_action='sun' then -1 else null end;
  if change is null then raise exception 'Only a single step is allowed' using errcode='22023'; end if;
  -- Serialize all of one evaluator's intents before looking up their idempotency key.
  perform pg_advisory_xact_lock(hashtextextended('garden:'||actor::text,0));
  select * into old from public.garden_requests where user_id=actor and request_id=p_request_id;
  if found then
    if old.tree_type<>p_tree_type or old.action<>p_action or old.reason<>reason_text then
      raise exception 'Request ID reused with a different operation' using errcode='22023';
    end if;
    return old.result||jsonb_build_object('replayed',true);
  end if;
  perform public.garden_initialize();
  select user_id into strict partner from public.allowed_users where user_id<>actor;
  if not public.garden_take_budget(actor,'act-minute',30,60)
    or not public.garden_take_budget(actor,'act-day',500,86400) then
    raise exception 'Garden rate limit reached' using errcode='P0001';
  end if;
  select * into strict tree from public.garden_trees
    where from_user_id=actor and to_user_id=partner and tree_type=p_tree_type for update;
  before_score:=tree.score;
  if tree.score+change not between 0 and 100 then
    result:=jsonb_build_object('changed',false,'tree',to_jsonb(tree),'replayed',false);
  else
    update public.garden_trees set score=score+change,updated_at=clock_timestamp() where id=tree.id returning * into tree;
    insert into public.garden_events(request_id,from_user_id,to_user_id,tree_type,action,delta,score_before,score_after,reason)
      values(p_request_id,actor,partner,p_tree_type,p_action,change,before_score,tree.score,reason_text) returning * into event;
    insert into public.garden_notifications(event_id,recipient_user_id,status)
      select event.id,partner,case when p.enabled and (case when p_tree_type='heart' then p.heart_enabled else p.mood_enabled end)
        then 'pending' else 'skipped' end from public.notification_preferences p where p.user_id=partner
      returning id into notification;
    result:=jsonb_build_object('changed',true,'tree',to_jsonb(tree),'event',to_jsonb(event),'notification_id',notification,'replayed',false);
  end if;
  insert into public.garden_requests(user_id,request_id,tree_type,action,reason,result)
    values(actor,p_request_id,p_tree_type,p_action,reason_text,result);
  return result;
end;
$$;

create function public.garden_save_preferences(p_enabled boolean,p_heart boolean,p_mood boolean,p_quiet_start time default null,p_quiet_end time default null)
returns public.notification_preferences language plpgsql security definer set search_path='' as $$
declare saved public.notification_preferences;
begin
  if not public.is_allowed_user() then raise exception 'Member access required' using errcode='42501'; end if;
  if p_enabled is null or p_heart is null or p_mood is null
    or ((p_quiet_start is null)<>(p_quiet_end is null)) or p_quiet_start=p_quiet_end then
    raise exception 'Invalid notification preferences' using errcode='22023';
  end if;
  if not public.garden_take_budget(auth.uid(),'preferences',10,60) then raise exception 'Garden rate limit reached'; end if;
  insert into public.notification_preferences(user_id,enabled,heart_enabled,mood_enabled,quiet_hours_start,quiet_hours_end)
    values(auth.uid(),p_enabled,p_heart,p_mood,p_quiet_start,p_quiet_end)
  on conflict(user_id) do update set enabled=excluded.enabled,heart_enabled=excluded.heart_enabled,mood_enabled=excluded.mood_enabled,
    quiet_hours_start=excluded.quiet_hours_start,quiet_hours_end=excluded.quiet_hours_end,updated_at=clock_timestamp()
  returning * into saved;
  return saved;
end;
$$;

create function public.garden_test_notification(p_request_id uuid) returns uuid
language plpgsql security definer set search_path='' as $$
declare result uuid;
begin
  if not public.is_allowed_user() then raise exception 'Member access required' using errcode='42501'; end if;
  if p_request_id is null then raise exception 'Request ID required' using errcode='22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended('garden-test:'||auth.uid()::text,0));
  select id into result from public.garden_notifications where test_request_id=p_request_id and recipient_user_id=auth.uid();
  if found then return result; end if;
  if not public.garden_take_budget(auth.uid(),'test-hour',3,3600) then raise exception 'Garden rate limit reached'; end if;
  -- An explicit test only targets its authenticated requester; it cannot notify a partner.
  insert into public.garden_notifications(kind,test_request_id,recipient_user_id) values('test',p_request_id,auth.uid()) returning id into result;
  return result;
end;
$$;

-- Service-only outbox claims. Stale ambiguous sends are never retried automatically.
create function public.garden_claim_notifications(p_actor uuid default null,p_limit integer default 4) returns jsonb
language plpgsql security definer set search_path='' as $$
declare n record; pref public.notification_preferences; local_now timestamp; local_end timestamp;
  local_time time; quiet boolean; claimed jsonb:='[]'; ticket uuid; count_claimed integer:=0; budget_at timestamptz;
begin
  if p_actor is not null and not public.garden_take_budget(p_actor,'dispatch-minute',10,60) then return '[]'::jsonb; end if;
  update public.garden_notifications set status='unknown',error_message='发送结果未确认，请核对服务记录；未自动重发。',updated_at=clock_timestamp()
    where status='sending' and lease_expires_at<clock_timestamp();
  for n in select q.*,e.from_user_id,e.to_user_id,e.tree_type,e.action,e.score_before,e.score_after,e.created_at as event_time
    from public.garden_notifications q left join public.garden_events e on e.id=q.event_id
    where q.status='pending' and q.next_attempt_at<=clock_timestamp() and q.retry_count<3
      and (p_actor is null or e.from_user_id=p_actor or (q.kind='test' and q.recipient_user_id=p_actor))
    order by q.created_at,q.id for update of q skip locked limit 40
  loop
    if count_claimed>=least(greatest(p_limit,1),4) then exit; end if;
    if not exists(select 1 from public.allowed_users where user_id=n.recipient_user_id)
      or (n.kind='event' and not exists(select 1 from public.allowed_users where user_id=n.from_user_id)) then
      update public.garden_notifications set status='skipped',error_message='成员已不在白名单中。',updated_at=clock_timestamp() where id=n.id;
      continue;
    end if;
    select * into pref from public.notification_preferences where user_id=n.recipient_user_id;
    if n.kind='event' and (not found or not pref.enabled or (n.tree_type='heart' and not pref.heart_enabled) or (n.tree_type='mood' and not pref.mood_enabled)) then
      update public.garden_notifications set status='skipped',error_message='已按接收方的通知设置跳过。',updated_at=clock_timestamp() where id=n.id;
      continue;
    end if;
    local_now:=clock_timestamp() at time zone 'Asia/Shanghai'; local_time:=local_now::time;
    quiet:=pref.quiet_hours_start is not null and pref.quiet_hours_end is not null and
      case when pref.quiet_hours_start<pref.quiet_hours_end then local_time>=pref.quiet_hours_start and local_time<pref.quiet_hours_end
      else local_time>=pref.quiet_hours_start or local_time<pref.quiet_hours_end end;
    -- A deliberately requested test bypasses DND; ordinary events wait until its end.
    if n.kind='event' and quiet then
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
      'event_time',coalesce(n.event_time,n.created_at),'retry_count',n.retry_count+1));
    count_claimed:=count_claimed+1;
  end loop;
  return claimed;
end;
$$;

create function public.garden_finish_notification(p_id uuid,p_lease uuid,p_status text,p_message_id text default null,p_error text default null,p_retry boolean default false)
returns boolean language plpgsql security definer set search_path='' as $$
declare updated boolean;
begin
  if p_status not in ('accepted','failed','unknown','unconfigured','deferred') or length(coalesce(p_message_id,''))>200 or length(coalesce(p_error,''))>300 then
    raise exception 'Invalid notification result' using errcode='22023';
  end if;
  update public.garden_notifications set
    status=case when p_status='deferred' then 'pending'
      when p_status='accepted' and callback_message_id=p_message_id and callback_status is not null then callback_status
      when p_status='failed' and p_retry and retry_count<3 then 'pending' else p_status end,
    provider_message_id=p_message_id,error_message=p_error,
    next_attempt_at=case when p_status='deferred' then clock_timestamp()+interval '24 hours' else clock_timestamp()+make_interval(secs=>60*greatest(retry_count,1)) end,
    retry_count=case when p_status='deferred' then greatest(retry_count-1,0) else retry_count end,
    lease_token=null,lease_expires_at=null,updated_at=clock_timestamp()
    where id=p_id and status='sending' and lease_token=p_lease returning true into updated;
  return coalesce(updated,false);
end;
$$;
create function public.garden_record_delivery(p_id uuid,p_message_id text,p_status text) returns boolean
language plpgsql security definer set search_path='' as $$
declare updated boolean;
begin
  if p_status not in ('delivered','failed') then raise exception 'Invalid delivery status' using errcode='22023'; end if;
  update public.garden_notifications set status=p_status,
    error_message=case when p_status='failed' then '推送服务回执为发送失败。' else null end,updated_at=clock_timestamp()
    where id=p_id and status='accepted' and provider_message_id=p_message_id returning true into updated;
  if not coalesce(updated,false) then
    -- The callback can arrive before /send returns. Only finish_notification, which
    -- knows /send's actual shortCode, may turn this provisional receipt into a result.
    update public.garden_notifications set callback_message_id=p_message_id,callback_status=p_status,updated_at=clock_timestamp()
      where id=p_id and status='sending' and provider_message_id is null returning true into updated;
  end if;
  return coalesce(updated,false);
end;
$$;

revoke all on function public.garden_initialize(),public.garden_act(uuid,text,text,text),
  public.garden_save_preferences(boolean,boolean,boolean,time,time),public.garden_test_notification(uuid)
  from public,anon;
grant execute on function public.garden_initialize(),public.garden_act(uuid,text,text,text),
  public.garden_save_preferences(boolean,boolean,boolean,time,time),public.garden_test_notification(uuid)
  to authenticated;
revoke all on function public.garden_claim_notifications(uuid,integer),public.garden_finish_notification(uuid,uuid,text,text,text,boolean),
  public.garden_record_delivery(uuid,text,text) from public,anon,authenticated;
grant execute on function public.garden_claim_notifications(uuid,integer),public.garden_finish_notification(uuid,uuid,text,text,text,boolean),
  public.garden_record_delivery(uuid,text,text) to service_role;

-- Only initialize the current, unambiguous pair. Future initialization is idempotent.
insert into public.garden_trees(from_user_id,to_user_id,tree_type)
  select a.user_id,b.user_id,t.kind from public.allowed_users a cross join public.allowed_users b
    cross join (values('heart'),('mood')) t(kind) where a.user_id<>b.user_id and (select count(*) from public.allowed_users)=2
  on conflict do nothing;
insert into public.notification_preferences(user_id) select user_id from public.allowed_users on conflict do nothing;
commit;
