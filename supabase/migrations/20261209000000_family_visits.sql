-- The owner's key for the family, and the little ones that visit each other.
-- As before: no table can be reached directly, everything goes through functions that check who is asking.

alter table public.iris_people add column family boolean not null default false;
alter table public.iris_people add column called text not null default '' check (char_length(called) <= 30);
alter table public.iris_people add column friend_code text unique;

/* One key, set by the owner in the panel. Only the server's own role ever reads it. */
create table public.iris_family (
  one boolean primary key default true check (one),
  provider text not null check (provider in ('nvidia', 'gemini', 'openai', 'anthropic', 'xai')),
  model text not null check (char_length(model) between 2 and 120),
  key text not null check (char_length(key) between 10 and 400),
  made timestamptz not null default now()
);

/* Two people who know each other; the one with the smaller id is a. */
create table public.iris_friends (
  a uuid not null references auth.users (id) on delete cascade,
  b uuid not null references auth.users (id) on delete cascade,
  asked_by uuid not null,
  ok boolean not null default false,
  at timestamptz not null default now(),
  primary key (a, b),
  check (a < b)
);
create index iris_friends_b on public.iris_friends (b);

create table public.iris_visits (
  id bigint generated always as identity primary key,
  from_id uuid not null references auth.users (id) on delete cascade,
  to_id uuid not null references auth.users (id) on delete cascade,
  note text not null check (char_length(note) <= 300),
  wear text not null default '' check (char_length(wear) <= 20),
  reply text not null default '' check (char_length(reply) <= 300),
  state text not null default 'going' check (state in ('going', 'there', 'back', 'done')),
  at timestamptz not null default now()
);
create index iris_visits_to on public.iris_visits (to_id, state);
create index iris_visits_from on public.iris_visits (from_id, state);

do $$
declare t text;
begin
  foreach t in array array['iris_family', 'iris_friends', 'iris_visits'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
  end loop;
end $$;

-- ------------------------------------------------------------------ the family's key

/* What someone of the family thinks with, so that they never have to know what a key is. */
create function public.iris_mine() returns jsonb
language sql stable security definer set search_path = '' as $$
  select (select jsonb_build_object('provider', f.provider, 'model', f.model) from public.iris_family f, public.iris_people p where p.user_id = auth.uid() and p.family and public.iris_allowed());
$$;

create or replace function public.iris_use(p_kind text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := public.iris_must(); c public.iris_config; top integer; n integer; kin boolean := false;
begin
  select * into c from public.iris_config;
  if p_kind = 'ai' then
    kin := public.iris_mine() is not null;
    if kin then
      select coalesce(daily, 2000) into top from public.iris_people where user_id = me;
    else
      if not c.shared then return jsonb_build_object('ok', false, 'why', 'no-key'); end if;
      select coalesce(daily, c.daily) into top from public.iris_people where user_id = me;
      if (select coalesce(sum(u.n), 0) from public.iris_usage u where u.day = (now() at time zone 'utc')::date and u.kind = 'ai') >= c.daily_all then return jsonb_build_object('ok', false, 'why', 'all-used'); end if;
    end if;
  else
    top := case p_kind when 'own' then 3000 when 'search' then 300 when 'read' then 600 when 'image' then 40 end;
  end if;
  if top is null then raise exception 'unknown kind'; end if;
  n := public.iris_count(p_kind);
  return jsonb_build_object('ok', n <= top, 'why', case when n > top then 'used-up' end, 'left', greatest(top - n, 0), 'family', kin);
end $$;

/* The owner's panel. The key goes in and never comes out again. */
create function public.iris_family_admin(p_what text, p jsonb default '{}') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r jsonb;
begin
  if not public.iris_is_admin() then raise exception 'not-admin' using errcode = '42501'; end if;
  if p_what = 'get' then
    return jsonb_build_object(
      'key', (select jsonb_build_object('provider', provider, 'model', model, 'end', right(key, 4), 'made', made) from public.iris_family),
      'people', coalesce((select jsonb_agg(jsonb_build_object('id', h.user_id, 'email', u.email, 'family', h.family) order by h.family desc, u.email) from public.iris_people h join auth.users u on u.id = h.user_id where h.state = 'in' or h.family), '[]'));
  elsif p_what = 'key' then
    if coalesce(p ->> 'key', '') = '' then
      -- Another model with the same key.
      update public.iris_family set model = p ->> 'model' where provider = p ->> 'provider';
      if not found then raise exception 'a key is needed'; end if;
    else
      insert into public.iris_family (provider, model, key) values (p ->> 'provider', trim(p ->> 'model'), trim(p ->> 'key'))
        on conflict (one) do update set provider = excluded.provider, model = excluded.model, key = excluded.key, made = now();
    end if;
    r := jsonb_build_object('provider', p ->> 'provider', 'model', p ->> 'model');
  elsif p_what = 'unkey' then
    delete from public.iris_family where one;
    r := '{}';
  elsif p_what = 'member' then
    update public.iris_people set family = (p ->> 'on')::boolean where user_id = (p ->> 'id')::uuid;
    r := jsonb_build_object('person', (select email from auth.users where id = (p ->> 'id')::uuid), 'on', (p ->> 'on')::boolean);
  else
    raise exception 'unknown';
  end if;
  insert into public.iris_log (actor, what, detail) values (auth.uid(), 'family-' || p_what, r);
  return r;
end $$;

-- ------------------------------------------------------------------ visits

create function public.iris_are_friends(x uuid, y uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.iris_friends f where f.a = least(x, y) and f.b = greatest(x, y) and f.ok);
$$;

/* Everything about friends and visits, asked for again and again. */
create function public.iris_meet() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := public.iris_must(); k text;
begin
  -- Nobody opened for a day: it comes home without an answer. What was said is not kept for ever.
  update public.iris_visits set state = 'back' where from_id = me and state in ('going', 'there') and at < now() - interval '24 hours';
  delete from public.iris_visits where (from_id = me or to_id = me) and (state = 'done' or at < now() - interval '7 days');
  select friend_code into k from public.iris_people where user_id = me;
  if k is null then
    select string_agg(substr('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', 1 + get_byte(x.b, g) % 32, 1), '') into k from (select decode(replace(gen_random_uuid()::text, '-', ''), 'hex') b) x, unnest(array[0, 1, 2, 3, 4, 10, 11, 12]) g;
    update public.iris_people set friend_code = k where user_id = me;
  end if;
  return jsonb_build_object('code', k, 'called', (select called from public.iris_people where user_id = me),
    'friends', coalesce((select jsonb_agg(jsonb_build_object('id', h.user_id, 'name', coalesce(nullif(h.called, ''), 'Arkadaş'), 'here', h.seen > now() - interval '40 minutes') order by h.called)
      from public.iris_friends f join public.iris_people h on h.user_id = case when f.a = me then f.b else f.a end where (f.a = me or f.b = me) and f.ok), '[]'),
    'asks', coalesce((select jsonb_agg(jsonb_build_object('id', h.user_id, 'name', coalesce(nullif(h.called, ''), 'Birisi')))
      from public.iris_friends f join public.iris_people h on h.user_id = f.asked_by where (f.a = me or f.b = me) and not f.ok and f.asked_by <> me), '[]'),
    'guests', coalesce((select jsonb_agg(jsonb_build_object('id', v.id, 'name', coalesce(nullif(h.called, ''), 'Arkadaş'), 'note', v.note, 'wear', v.wear) order by v.id)
      from public.iris_visits v join public.iris_people h on h.user_id = v.from_id where v.to_id = me and v.state in ('going', 'there')), '[]'),
    'away', coalesce((select jsonb_agg(jsonb_build_object('id', v.id, 'name', coalesce(nullif(h.called, ''), 'Arkadaş'), 'state', v.state, 'reply', v.reply) order by v.id)
      from public.iris_visits v join public.iris_people h on h.user_id = v.to_id where v.from_id = me and v.state <> 'done'), '[]'));
end $$;

create function public.iris_befriend(p_code text, p_called text) returns text
language plpgsql security definer set search_path = '' as $$
declare me uuid := public.iris_must(); other uuid; f public.iris_friends;
begin
  if public.iris_count('befriend') > 30 then raise exception 'too-many-tries'; end if;
  if trim(coalesce(p_called, '')) <> '' then update public.iris_people set called = left(trim(p_called), 30) where user_id = me; end if;
  select user_id into other from public.iris_people where friend_code = upper(regexp_replace(coalesce(p_code, ''), '[^a-zA-Z0-9]', '', 'g')) and state <> 'blocked';
  if other is null or other = me then return 'unknown'; end if;
  if (select count(*) from public.iris_friends x where x.a = me or x.b = me) >= 60 then raise exception 'too-many-tries'; end if;
  insert into public.iris_friends (a, b, asked_by) values (least(me, other), greatest(me, other), me) on conflict (a, b) do nothing;
  select * into f from public.iris_friends where a = least(me, other) and b = greatest(me, other);
  -- They had asked already: then both want it.
  if not f.ok and f.asked_by = other then update public.iris_friends set ok = true where a = f.a and b = f.b; return 'friends'; end if;
  return case when f.ok then 'friends' else 'asked' end;
end $$;

/* Yes or no to someone who asked; no also ends a friendship. */
create function public.iris_friend(p_id uuid, p_yes boolean, p_called text default '') returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := public.iris_must();
begin
  if trim(coalesce(p_called, '')) <> '' then update public.iris_people set called = left(trim(p_called), 30) where user_id = me; end if;
  if p_yes then
    update public.iris_friends set ok = true where a = least(me, p_id) and b = greatest(me, p_id) and asked_by = p_id;
  else
    delete from public.iris_friends where a = least(me, p_id) and b = greatest(me, p_id);
    delete from public.iris_visits where (from_id = me and to_id = p_id) or (from_id = p_id and to_id = me);
  end if;
end $$;

create function public.iris_visit(p_to uuid, p_note text, p_wear text default '') returns text
language plpgsql security definer set search_path = '' as $$
declare me uuid := public.iris_must();
begin
  if not public.iris_are_friends(me, p_to) then return 'no-friend'; end if;
  perform pg_advisory_xact_lock(hashtextextended(me::text, 8));
  -- There is only one of it.
  if exists (select 1 from public.iris_visits where from_id = me and state <> 'done') then return 'away'; end if;
  if public.iris_count('visit') > 40 then return 'tired'; end if;
  insert into public.iris_visits (from_id, to_id, note, wear) values (me, p_to, left(trim(coalesce(p_note, '')), 300), left(coalesce(p_wear, ''), 20));
  return 'ok';
end $$;

/* The host: it has come (no answer yet), or it goes home with one. */
create function public.iris_host(p_id bigint, p_reply text default null) returns void
language sql security definer set search_path = '' as $$
  update public.iris_visits set state = case when p_reply is null then 'there' else 'back' end, reply = coalesce(left(p_reply, 300), '')
  where id = p_id and to_id = public.iris_must() and state in ('going', 'there');
$$;

/* The sender: called back, or home and heard. */
create function public.iris_home(p_id bigint) returns void
language sql security definer set search_path = '' as $$
  delete from public.iris_visits where id = p_id and from_id = public.iris_must();
$$;

do $$
declare f text;
begin
  foreach f in array array['iris_mine()', 'iris_use(text)', 'iris_family_admin(text, jsonb)', 'iris_are_friends(uuid, uuid)', 'iris_meet()', 'iris_befriend(text, text)', 'iris_friend(uuid, boolean, text)', 'iris_visit(uuid, text, text)', 'iris_host(bigint, text)', 'iris_home(bigint)'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
  end loop;
  foreach f in array array['iris_mine()', 'iris_use(text)', 'iris_family_admin(text, jsonb)', 'iris_meet()', 'iris_befriend(text, text)', 'iris_friend(uuid, boolean, text)', 'iris_visit(uuid, text, text)', 'iris_host(bigint, text)', 'iris_home(bigint)'] loop
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
