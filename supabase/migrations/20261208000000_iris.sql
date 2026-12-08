-- Iris: who may use it, what is kept in step between their devices, and the owner's panel.
-- No table can be reached directly: row level security is on, there are no policies and no grants.
-- Everything goes through the functions below, which check who is asking. Nobody but the person
-- themself can read what they keep; the owner sees only sizes and dates.

create table public.iris_admins (user_id uuid primary key references auth.users (id) on delete cascade);

create table public.iris_config (
  one boolean primary key default true check (one),
  mode text not null default 'locked' check (mode in ('locked', 'open', 'closed')),
  message text not null default '' check (char_length(message) <= 500),
  web boolean not null default true,
  app boolean not null default true,
  shared boolean not null default true,
  daily integer not null default 150 check (daily between 0 and 100000),
  daily_all integer not null default 5000 check (daily_all between 0 and 10000000),
  min_version text not null default '' check (min_version ~ '^(\d+\.\d+\.\d+)?$')
);
insert into public.iris_config default values;

create table public.iris_people (
  user_id uuid primary key references auth.users (id) on delete cascade,
  state text not null default 'waiting' check (state in ('waiting', 'in', 'blocked')),
  wish text not null default '' check (char_length(wish) <= 500),
  note text not null default '' check (char_length(note) <= 2000),
  daily integer check (daily between 0 and 100000),
  code text,
  tries integer not null default 0,
  tried_at timestamptz,
  joined timestamptz not null default now(),
  let_in timestamptz,
  seen timestamptz not null default now()
);

create table public.iris_devices (
  user_id uuid not null references auth.users (id) on delete cascade,
  id uuid not null,
  kind text not null check (kind in ('app', 'web', 'phone')),
  label text not null default '' check (char_length(label) <= 80),
  version text not null default '' check (char_length(version) <= 20),
  seen timestamptz not null default now(),
  primary key (user_id, id)
);

create table public.iris_codes (
  code text primary key,
  note text not null default '' check (char_length(note) <= 200),
  left_over integer not null check (left_over >= 0),
  used integer not null default 0,
  ends timestamptz,
  made timestamptz not null default now()
);

create sequence public.iris_rev;
create table public.iris_data (
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null check (name ~ '^[a-zA-Z0-9-]{1,80}$'),
  rev bigint not null,
  body text,
  at timestamptz not null default now(),
  primary key (user_id, name)
);
create index iris_data_rev on public.iris_data (user_id, rev);

create table public.iris_usage (
  user_id uuid not null references auth.users (id) on delete cascade,
  day date not null default (now() at time zone 'utc')::date,
  kind text not null,
  n integer not null default 0,
  primary key (user_id, day, kind)
);
create index iris_usage_day on public.iris_usage (day, kind);

create table public.iris_news (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 1 and 120),
  body text not null default '' check (char_length(body) <= 2000),
  active boolean not null default true,
  ends timestamptz,
  at timestamptz not null default now()
);

create table public.iris_inbox (
  id bigint generated always as identity primary key,
  user_id uuid references auth.users (id) on delete cascade,
  kind text not null check (kind in ('bug', 'idea', 'love', 'error')),
  body text not null check (char_length(body) between 1 and 4000),
  version text not null default '' check (char_length(version) <= 40),
  state text not null default 'new' check (state in ('new', 'done')),
  answer text not null default '' check (char_length(answer) <= 2000),
  times integer not null default 1,
  at timestamptz not null default now()
);

create table public.iris_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  actor uuid not null,
  what text not null,
  detail jsonb not null default '{}'::jsonb
);

do $$
declare t text;
begin
  foreach t in array array['iris_admins', 'iris_config', 'iris_people', 'iris_devices', 'iris_codes', 'iris_data', 'iris_usage', 'iris_news', 'iris_inbox', 'iris_log'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
  end loop;
end $$;
revoke all on sequence public.iris_rev from public, anon, authenticated;

-- ------------------------------------------------------------------ who is asking

create function public.iris_is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.iris_admins where user_id = auth.uid());
$$;

create function public.iris_allowed() returns boolean
language sql stable security definer set search_path = '' as $$
  select public.iris_is_admin() or coalesce((
    select case c.mode when 'closed' then false when 'open' then p.state <> 'blocked' else p.state = 'in' end
    from public.iris_people p, public.iris_config c where p.user_id = auth.uid()), false);
$$;

create function public.iris_must() returns uuid
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'signed-out' using errcode = '28000'; end if;
  if not public.iris_allowed() then raise exception 'locked' using errcode = '42501'; end if;
  return auth.uid();
end $$;

create function public.iris_count(p_kind text) returns integer
language sql security definer set search_path = '' as $$
  insert into public.iris_usage as u (user_id, kind, n) values (auth.uid(), p_kind, 1)
  on conflict (user_id, day, kind) do update set n = u.n + 1 returning n;
$$;

-- ------------------------------------------------------------------ the person's side

/* Said at every start: makes the person known, and tells them whether they may come in. */
create function public.iris_hello(p_device uuid, p_kind text, p_label text default '', p_version text default '') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); p public.iris_people; c public.iris_config; admin boolean := public.iris_is_admin(); used integer;
begin
  if me is null then raise exception 'signed-out' using errcode = '28000'; end if;
  insert into public.iris_people (user_id) values (me) on conflict (user_id) do update set seen = now();
  select * into p from public.iris_people where user_id = me;
  select * into c from public.iris_config;
  insert into public.iris_devices (user_id, id, kind, label, version) values (me, p_device, p_kind, left(p_label, 80), left(p_version, 20))
    on conflict (user_id, id) do update set seen = now(), label = excluded.label, version = excluded.version, kind = excluded.kind;
  delete from public.iris_devices where user_id = me and id in (select id from public.iris_devices where user_id = me order by seen desc offset 20);
  perform public.iris_count('seen-' || p_kind);
  select coalesce(sum(n), 0) into used from public.iris_usage where user_id = me and day = (now() at time zone 'utc')::date and kind = 'ai';
  return jsonb_build_object(
    'state', case when public.iris_allowed() and (admin or case when p_kind = 'app' then c.app else c.web end) then 'in'
                  when p.state = 'blocked' then 'blocked'
                  when c.mode = 'closed' or not (case when p_kind = 'app' then c.app else c.web end) then 'closed' else 'waiting' end,
    'admin', admin, 'message', c.message, 'wish', p.wish, 'shared', c.shared, 'daily', coalesce(p.daily, c.daily), 'used', used, 'minVersion', c.min_version,
    'pc', exists (select 1 from public.iris_devices d where d.user_id = me and d.kind = 'app' and d.seen > now() - interval '14 days'),
    'devices', (select jsonb_agg(jsonb_build_object('id', d.id, 'kind', d.kind, 'label', d.label, 'seen', d.seen) order by d.seen desc) from public.iris_devices d where d.user_id = me),
    'news', case when public.iris_allowed() then coalesce((select jsonb_agg(jsonb_build_object('id', n.id, 'title', n.title, 'body', n.body) order by n.at desc) from public.iris_news n where n.active and (n.ends is null or n.ends > now())), '[]') else '[]'::jsonb end,
    'answers', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'body', left(i.body, 120), 'answer', i.answer) order by i.id desc) from public.iris_inbox i where i.user_id = me and i.answer <> '' and i.at > now() - interval '60 days'), '[]'));
end $$;

create function public.iris_enter(p_code text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); p public.iris_people; k text := upper(regexp_replace(coalesce(p_code, ''), '[^a-zA-Z0-9]', '', 'g'));
begin
  if me is null then raise exception 'signed-out' using errcode = '28000'; end if;
  select * into p from public.iris_people where user_id = me for update;
  if not found or p.state = 'blocked' then return false; end if;
  if p.state = 'in' then return true; end if;
  if p.tries >= 8 and p.tried_at > now() - interval '1 hour' then raise exception 'too-many-tries'; end if;
  update public.iris_people set tries = case when tried_at > now() - interval '1 hour' then tries + 1 else 1 end, tried_at = now() where user_id = me;
  update public.iris_codes set left_over = left_over - 1, used = used + 1 where code = k and left_over > 0 and (ends is null or ends > now());
  if not found then return false; end if;
  update public.iris_people set state = 'in', let_in = now(), code = k where user_id = me;
  return true;
end $$;

create function public.iris_wish(p_text text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.iris_people set wish = left(coalesce(p_text, ''), 500) where user_id = auth.uid() and state = 'waiting';
end $$;

/* What changed since then. Pictures and small apps come only when they are asked for. */
create function public.iris_pull(p_since bigint) returns table (name text, rev bigint, body text)
language plpgsql stable security definer set search_path = '' as $$
declare me uuid := public.iris_must();
begin
  return query select d.name, d.rev, d.body from public.iris_data d
    where d.user_id = me and d.rev > p_since and d.name !~ '^(image|app|state)-' order by d.rev limit 60;
end $$;

create function public.iris_get(p_name text) returns text
language sql stable security definer set search_path = '' as $$
  select body from public.iris_data where user_id = public.iris_must() and name = p_name;
$$;

/* Keeps something if nobody was quicker; otherwise gives back what is there now. */
create function public.iris_push(p_name text, p_body text, p_base bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := public.iris_must(); cur public.iris_data; r bigint;
begin
  if octet_length(p_body) > 1500000 then raise exception 'too-big'; end if;
  -- One at a time per person, so that a lower rev can never appear after a higher one was pulled.
  perform pg_advisory_xact_lock(hashtextextended(me::text, 7));
  select * into cur from public.iris_data where user_id = me and name = p_name;
  if found and cur.rev <> p_base then return jsonb_build_object('rev', cur.rev, 'body', cur.body, 'late', true); end if;
  if p_body is not null and (select count(*) > 4000 or coalesce(sum(octet_length(body)), 0) + octet_length(p_body) > 30000000 from public.iris_data where user_id = me and name <> p_name) then raise exception 'full'; end if;
  r := nextval('public.iris_rev');
  insert into public.iris_data (user_id, name, rev, body) values (me, p_name, r, p_body)
    on conflict (user_id, name) do update set rev = excluded.rev, body = excluded.body, at = now();
  return jsonb_build_object('rev', r);
end $$;

/* Before the server does something for them: may they, and how often still? */
create function public.iris_use(p_kind text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := public.iris_must(); c public.iris_config; top integer; n integer;
begin
  select * into c from public.iris_config;
  if p_kind = 'ai' then
    if not c.shared then return jsonb_build_object('ok', false, 'why', 'no-key'); end if;
    select coalesce(daily, c.daily) into top from public.iris_people where user_id = me;
    if (select coalesce(sum(u.n), 0) from public.iris_usage u where u.day = (now() at time zone 'utc')::date and u.kind = 'ai') >= c.daily_all then return jsonb_build_object('ok', false, 'why', 'all-used'); end if;
  else
    top := case p_kind when 'own' then 3000 when 'search' then 300 when 'read' then 600 when 'image' then 40 end;
  end if;
  if top is null then raise exception 'unknown kind'; end if;
  n := public.iris_count(p_kind);
  return jsonb_build_object('ok', n <= top, 'why', case when n > top then 'used-up' end, 'left', greatest(top - n, 0));
end $$;

create function public.iris_say(p_kind text, p_body text, p_version text default '') returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'signed-out' using errcode = '28000'; end if;
  if p_kind = 'error' then
    update public.iris_inbox set times = times + 1, at = now() where user_id = me and kind = 'error' and state = 'new' and body = left(p_body, 4000);
    if found then return; end if;
  end if;
  if public.iris_count('say') > 30 then raise exception 'used-up'; end if;
  insert into public.iris_inbox (user_id, kind, body, version) values (me, p_kind, left(p_body, 4000), left(p_version, 40));
end $$;

create function public.iris_wipe() returns void
language sql security definer set search_path = '' as $$
  delete from public.iris_data where user_id = auth.uid();
$$;

-- ------------------------------------------------------------------ the owner's side

/* One door for the panel: checked once, and every change is written down. */
create function public.iris_admin(p_what text, p jsonb default '{}') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  ids uuid[]; who uuid; today date := (now() at time zone 'utc')::date; days integer; k text; made text[] := '{}'; q text; r jsonb;
begin
  if not public.iris_is_admin() then raise exception 'not-admin' using errcode = '42501'; end if;
  -- reading
  if p_what = 'home' then
    days := least(greatest(coalesce((p ->> 'days')::integer, 30), 7), 180);
    return jsonb_build_object(
      'config', (select to_jsonb(c) - 'one' from public.iris_config c),
      'people', (select count(*) from public.iris_people), 'in', (select count(*) from public.iris_people where state = 'in'),
      'waiting', (select count(*) from public.iris_people where state = 'waiting'), 'blocked', (select count(*) from public.iris_people where state = 'blocked'),
      'now', (select count(*) from public.iris_people where seen > now() - interval '15 minutes'), 'today', (select count(*) from public.iris_people where seen > now() - interval '1 day'), 'week', (select count(*) from public.iris_people where seen > now() - interval '7 days'),
      'inbox', (select count(*) from public.iris_inbox where state = 'new' and kind <> 'error'), 'errors', (select count(*) from public.iris_inbox where state = 'new' and kind = 'error'),
      'bytes', (select coalesce(sum(octet_length(body)), 0) from public.iris_data), 'items', (select count(*) from public.iris_data where body is not null),
      'aiToday', (select coalesce(sum(n), 0) from public.iris_usage where day = today and kind = 'ai'),
      'devices', coalesce((select jsonb_object_agg(x.kind, x.n) from (select kind, count(distinct user_id) n from public.iris_devices where seen > now() - interval '30 days' group by kind) x), '{}'),
      'versions', coalesce((select jsonb_agg(jsonb_build_object('version', x.version, 'n', x.n) order by x.n desc) from (select version, count(*) n from public.iris_devices where kind = 'app' and seen > now() - interval '30 days' group by version) x), '[]'),
      'series', (select jsonb_agg(jsonb_build_object('day', d::date,
          'active', (select count(distinct u.user_id) from public.iris_usage u where u.day = d::date and u.kind like 'seen-%'),
          'ai', (select coalesce(sum(u.n), 0) from public.iris_usage u where u.day = d::date and u.kind in ('ai', 'own')),
          'joined', (select count(*) from public.iris_people h where (h.joined at time zone 'utc')::date = d::date)) order by d)
        from generate_series(today - (days - 1), today, interval '1 day') d),
      'top', coalesce((select jsonb_agg(x) from (select u.user_id id, a.email, sum(u.n) n from public.iris_usage u join auth.users a on a.id = u.user_id where u.day > today - 30 and u.kind in ('ai', 'own') group by 1, 2 order by 3 desc limit 8) x), '[]'));
  elsif p_what = 'people' then
    q := '%' || replace(replace(replace(coalesce(p ->> 'q', ''), '\', '\\'), '%', '\%'), '_', '\_') || '%';
    return jsonb_build_object(
      'total', (select count(*) from public.iris_people h join auth.users a on a.id = h.user_id where (a.email ilike q or h.note ilike q or h.wish ilike q) and (coalesce(p ->> 'state', '') = '' or h.state = p ->> 'state')),
      'rows', coalesce((select jsonb_agg(x) from (
        select h.user_id id, a.email, h.state, h.wish, h.note, h.joined, h.seen, h.daily, h.code, ad.user_id is not null admin,
          coalesce((select sum(u.n) from public.iris_usage u where u.user_id = h.user_id and u.day > today - 30 and u.kind in ('ai', 'own')), 0) used,
          coalesce((select jsonb_agg(distinct d.kind) from public.iris_devices d where d.user_id = h.user_id), '[]') kinds
        from public.iris_people h join auth.users a on a.id = h.user_id left join public.iris_admins ad on ad.user_id = h.user_id
        where (a.email ilike q or h.note ilike q or h.wish ilike q) and (coalesce(p ->> 'state', '') = '' or h.state = p ->> 'state')
        order by case when p ->> 'sort' = 'joined' then h.joined end desc nulls last, case when p ->> 'sort' = 'email' then a.email end, h.seen desc
        limit 50 offset greatest(coalesce((p ->> 'from')::integer, 0), 0)) x), '[]'));
  elsif p_what = 'person' then
    who := (p ->> 'id')::uuid;
    return (select to_jsonb(h) - 'tries' - 'tried_at' || jsonb_build_object('id', h.user_id, 'email', a.email, 'confirmed', a.email_confirmed_at is not null, 'created', a.created_at, 'admin', exists (select 1 from public.iris_admins x where x.user_id = who),
      'devices', coalesce((select jsonb_agg(to_jsonb(d) - 'user_id' order by d.seen desc) from public.iris_devices d where d.user_id = who), '[]'),
      'usage', coalesce((select jsonb_agg(jsonb_build_object('day', u.day, 'kind', u.kind, 'n', u.n) order by u.day) from public.iris_usage u where u.user_id = who and u.day > today - 30), '[]'),
      'inbox', coalesce((select jsonb_agg(to_jsonb(i) - 'user_id' order by i.id desc) from (select * from public.iris_inbox where user_id = who order by id desc limit 20) i), '[]'),
      'bytes', (select coalesce(sum(octet_length(d.body)), 0) from public.iris_data d where d.user_id = who), 'items', (select count(*) from public.iris_data d where d.user_id = who and d.body is not null))
      from public.iris_people h join auth.users a on a.id = h.user_id where h.user_id = who);
  elsif p_what = 'codes' then
    return coalesce((select jsonb_agg(to_jsonb(c) order by c.made desc) from public.iris_codes c), '[]');
  elsif p_what = 'news' then
    return coalesce((select jsonb_agg(to_jsonb(n) order by n.at desc) from public.iris_news n), '[]');
  elsif p_what = 'inbox' then
    return coalesce((select jsonb_agg(to_jsonb(x)) from (select i.*, a.email from public.iris_inbox i left join auth.users a on a.id = i.user_id
      where (i.kind = 'error') = coalesce((p ->> 'errors')::boolean, false) and (coalesce(p ->> 'state', '') = '' or i.state = p ->> 'state') order by i.at desc limit 100) x), '[]');
  elsif p_what = 'log' then
    return coalesce((select jsonb_agg(to_jsonb(x)) from (select l.*, a.email from public.iris_log l left join auth.users a on a.id = l.actor order by l.id desc limit 200) x), '[]');
  end if;

  -- changing
  if p_what = 'set' then
    ids := array(select jsonb_array_elements_text(p -> 'ids'))::uuid[];
    if coalesce(p ->> 'state', '') = 'blocked' and exists (select 1 from public.iris_admins where user_id = any (ids)) then raise exception 'an admin cannot be blocked'; end if;
    update public.iris_people set
      state = coalesce(p ->> 'state', state), let_in = case when p ->> 'state' = 'in' and state <> 'in' then now() else let_in end,
      note = coalesce(p ->> 'note', note), daily = case when p ? 'daily' then (p ->> 'daily')::integer else daily end
      where user_id = any (ids);
    r := jsonb_build_object('people', (select jsonb_agg(email) from auth.users where id = any (ids))) || (p - 'ids');
  elsif p_what = 'wipe' then
    who := (p ->> 'id')::uuid;
    delete from public.iris_data where user_id = who;
    r := jsonb_build_object('person', (select email from auth.users where id = who));
  elsif p_what = 'code' then
    for days in 1..least(greatest(coalesce((p ->> 'count')::integer, 1), 1), 50) loop
      -- 32 letters, so every byte falls on each of them equally often.
      select string_agg(substr('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', 1 + get_byte(x.b, g) % 32, 1), '') into k from (select decode(replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), 'hex') b) x, unnest(array[0, 1, 2, 3, 4, 16, 17, 18, 19, 20]) g;
      insert into public.iris_codes (code, note, left_over, ends) values (k, left(coalesce(p ->> 'note', ''), 200), least(greatest(coalesce((p ->> 'uses')::integer, 1), 1), 1000), case when (p ->> 'days')::integer > 0 then now() + make_interval(days => (p ->> 'days')::integer) end);
      made := made || k;
    end loop;
    r := jsonb_build_object('codes', to_jsonb(made));
  elsif p_what = 'uncode' then
    delete from public.iris_codes where code = p ->> 'code';
    r := p;
  elsif p_what = 'config' then
    update public.iris_config set mode = coalesce(p ->> 'mode', mode), message = coalesce(p ->> 'message', message), web = coalesce((p ->> 'web')::boolean, web), app = coalesce((p ->> 'app')::boolean, app),
      shared = coalesce((p ->> 'shared')::boolean, shared), daily = coalesce((p ->> 'daily')::integer, daily), daily_all = coalesce((p ->> 'daily_all')::integer, daily_all), min_version = coalesce(p ->> 'min_version', min_version);
    r := p;
  elsif p_what = 'tell' then
    insert into public.iris_news (id, title, body, active, ends) values (coalesce((p ->> 'id')::uuid, gen_random_uuid()), p ->> 'title', coalesce(p ->> 'body', ''), coalesce((p ->> 'active')::boolean, true), (p ->> 'ends')::timestamptz)
      on conflict (id) do update set title = excluded.title, body = excluded.body, active = excluded.active, ends = excluded.ends;
    r := p - 'body';
  elsif p_what = 'untell' then
    delete from public.iris_news where id = (p ->> 'id')::uuid;
    r := p;
  elsif p_what = 'answer' then
    update public.iris_inbox set answer = coalesce(p ->> 'answer', answer), state = coalesce(p ->> 'state', state), at = case when p ? 'answer' then now() else at end where id = (p ->> 'id')::bigint;
    r := p;
  elsif p_what = 'errors-done' then
    update public.iris_inbox set state = 'done' where kind = 'error' and state = 'new';
    r := '{}';
  else
    raise exception 'unknown';
  end if;
  insert into public.iris_log (actor, what, detail) values (auth.uid(), p_what, coalesce(r, '{}'));
  return coalesce(r, '{}');
end $$;

-- ------------------------------------------------------------------ who may call what

do $$
declare f text;
begin
  for f in select p.oid::regprocedure::text from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname like 'iris\_%' loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
  foreach f in array array['iris_hello(uuid, text, text, text)', 'iris_enter(text)', 'iris_wish(text)', 'iris_pull(bigint)', 'iris_get(text)', 'iris_push(text, text, bigint)', 'iris_use(text)', 'iris_say(text, text, text)', 'iris_wipe()', 'iris_admin(text, jsonb)'] loop
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
