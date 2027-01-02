-- Turniere, Etappe 2 bis 5: Spielbetrieb (Auslosung, Ergebnisse, Rangliste, KO), Beamer, Helfer-Link,
-- Zeitblöcke mit Finale, Vorlagen, Statistik.
-- Tournaments, stages 2 to 5: running the matches, projector, helper link, final block, templates, statistics.
--
-- Who does what:
--   * The DRAW and the RANKING are calculated in the browser (turnier/engine.js, tested without a database).
--     The database stores the result, checks it and makes sure two people can't start the same round twice.
--   * Once a KO bracket or a match list exists, the database runs it alone: it moves winners on and gives
--     free courts the next match (tour_finish_match, tour_assign). No organiser device has to be open.
--   * Guests: tour_live reads everything public (names as "Mika S."). Players report and confirm their own result.
--   * Organisers: staff through the app login, external helpers through a link + PIN. Both use the same
--     functions; tour_lead_ok() decides. A helper's key is only good for one event.
-- Same access rules as in 20261228170000_tournaments.sql. Only adds things; safe to run twice.

-- ===================================================================== 1. Tabellen
alter table public.tour_events
  add column if not exists live_v    bigint not null default 1,       -- steigt bei jeder Änderung; Handys fragen nur danach
  add column if not exists logo      text check (logo is null or (logo like 'data:image/%' and length(logo) <= 400000)),
  add column if not exists logo_dark boolean not null default false,  -- helles Logo: braucht eine dunkle Fläche
  add column if not exists say       text check (say is null or length(say) <= 200),
  add column if not exists say_at    timestamptz;
alter table public.tour_tournaments
  add column if not exists partner   text not null default 'wechselnd' check (partner in ('wechselnd', 'fest')),
  add column if not exists final     boolean not null default false,  -- Finalblock: Teilnehmer kommen aus den anderen Turnieren
  add column if not exists pool      integer[],                       -- Finalblock: Startnummern der Teilnehmer
  add column if not exists play      text not null default 'bereit' check (play in ('bereit', 'laeuft', 'fertig')),
  add column if not exists court_ids uuid[] not null default '{}',
  add column if not exists clock_end timestamptz,
  add column if not exists clock_left integer;                        -- angehaltene Uhr: Sekunden
alter table public.tour_entries
  add column if not exists team_no integer,                           -- feste Partner haben dieselbe Teamnummer
  add column if not exists away    boolean not null default false,    -- „Ich muss los“
  add column if not exists extra   integer not null default 0;        -- Nachzügler: so viele Spiele gelten für die Pausen als gespielt

create table if not exists public.tour_phases (
  id            uuid primary key default gen_random_uuid(),
  event_id      uuid not null references public.tour_events(id) on delete cascade,
  tournament_id uuid not null references public.tour_tournaments(id) on delete cascade,
  no            integer not null,
  mode          text not null check (mode in ('americano', 'mexicano', 'king', 'gruppen_ko', 'ko', 'champions', 'jeder')),
  settings      jsonb not null default '{}'::jsonb,    -- score {type, points|minutes|sets, games}, rounds, fixed, size, adv, opponents, third, consolation, seed_by
  teams         jsonb not null default '[]'::jsonb,    -- [[Startnr., Startnr.], …], Teamnummer = Position ab 1
  seed          integer not null default 1,
  created_at    timestamptz not null default now(),
  unique (tournament_id, no)
);
create table if not exists public.tour_matches (
  id            uuid primary key default gen_random_uuid(),
  event_id      uuid not null references public.tour_events(id) on delete cascade,
  tournament_id uuid not null references public.tour_tournaments(id) on delete cascade,
  phase_id      uuid not null references public.tour_phases(id) on delete cascade,
  key           text not null,                         -- eindeutig in der Phase, auch Ziel von w_to / la_to / lb_to
  kind          text not null check (kind in ('runde', 'gruppe', 'liga', 'ko', 'trost', 'platz3')),
  round_no      integer,
  grp           integer,
  ko_round      integer,
  pos           integer not null default 0,
  a             integer[], b integer[],                -- Startnummern
  ta            integer,   tb integer,                 -- Teamnummern
  a_void        boolean not null default false, b_void boolean not null default false,   -- hier kommt niemand
  w_to          text, w_side  text check (w_side in ('a', 'b')),    -- Sieger geht nach …
  la_to         text, la_side text check (la_side in ('a', 'b')),   -- Seite A geht bei einer Niederlage nach …
  lb_to         text, lb_side text check (lb_side in ('a', 'b')),
  court_id      uuid references public.tour_courts(id) on delete set null,
  court         text,
  status        text not null default 'wartet' check (status in ('wartet', 'laeuft', 'gemeldet', 'strittig', 'fertig', 'abgebrochen', 'frei')),
  sa            integer, sb integer, sets jsonb,
  by_no         integer, by_side text, reported_at timestamptz,
  started_at    timestamptz, finished_at timestamptz,
  unique (phase_id, key)
);
create index if not exists tour_matches_event_idx on public.tour_matches (event_id, status);
create index if not exists tour_matches_tournament_idx on public.tour_matches (tournament_id);

create table if not exists public.tour_helpers (
  id       uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.tour_events(id) on delete cascade,
  name     text not null check (length(btrim(name)) between 1 and 60),
  token    uuid not null unique default gen_random_uuid(),   -- im Helfer-Link
  pin      text not null default lpad((('x' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 7))::bit(28)::int % 10000)::text, 4, '0'),
  key      uuid not null unique default gen_random_uuid(),   -- gibt es erst nach der richtigen PIN
  tries    integer not null default 0,
  active   boolean not null default true,
  created_at timestamptz not null default now()
);
create table if not exists public.tour_log (
  id            bigint generated always as identity primary key,
  event_id      uuid not null references public.tour_events(id) on delete cascade,
  tournament_id uuid references public.tour_tournaments(id) on delete cascade,
  at            timestamptz not null default now(),
  who           text not null,
  what          text not null
);
create index if not exists tour_log_event_idx on public.tour_log (event_id, id desc);
-- Endstand, wird beim Beenden gespeichert (für „Vergangene“ und die Statistik)
create table if not exists public.tour_results (
  tournament_id uuid not null references public.tour_tournaments(id) on delete cascade,
  event_id      uuid not null references public.tour_events(id) on delete cascade,
  start_no      integer not null,
  rank          integer,
  games         integer not null default 0,
  wins          integer not null default 0,
  pts           numeric not null default 0,
  primary key (tournament_id, start_no)
);
create table if not exists public.tour_templates (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (length(btrim(name)) between 1 and 80),
  data       jsonb not null,
  created_at timestamptz not null default now()
);

do $$
declare t text;
begin
  foreach t in array array['tour_phases', 'tour_matches', 'tour_helpers', 'tour_log', 'tour_results', 'tour_templates'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('grant all on public.%I to service_role', t);
    execute format('drop policy if exists "tour_read" on public.%I', t);
    execute format('create policy "tour_read" on public.%I for select to authenticated using (public.is_staff())', t);
  end loop;
end $$;

-- ===================================================================== 2. Hilfsfunktionen (intern)
create or replace function public.tour_touch(p_event uuid) returns void
language sql security definer set search_path = public as $$ update public.tour_events set live_v = live_v + 1 where id = p_event $$;

create or replace function public.tour_say_log(p_event uuid, p_t uuid, p_who text, p_what text) returns void
language sql security definer set search_path = public as $$
  insert into public.tour_log (event_id, tournament_id, who, what) values (p_event, p_t, coalesce(p_who, '–'), left(p_what, 300)) $$;

-- Darf diese Person das Event leiten? Mitarbeiter immer, Helfer mit Schlüssel bis einen Tag nach dem Event. Liefert den Namen fürs Protokoll.
create or replace function public.tour_lead_ok(p_event uuid, p_key uuid) returns text
language plpgsql stable security definer set search_path = public as $$
declare h record;
begin
  if public.is_staff() then return coalesce((select name from public.players where id = public.me()), 'Team'); end if;
  select x.name, ev.starts_at, ev.ends_at into h from public.tour_helpers x join public.tour_events ev on ev.id = x.event_id
  where x.event_id = p_event and x.key = p_key and x.active;
  if h.name is null or coalesce(h.ends_at, h.starts_at) < now() - interval '1 day' then
    raise exception 'Kein Zugriff. Bitte öffne den Helfer-Link noch einmal.';
  end if;
  return h.name || ' (Helfer)';
end $$;

create or replace function public.tour_round_mode(p_mode text) returns boolean language sql immutable set search_path = public as $$ select p_mode in ('americano', 'mexicano', 'king') $$;

create or replace function public.tour_phase_now(p_t uuid) returns public.tour_phases
language sql stable security definer set search_path = public as $$ select * from public.tour_phases where tournament_id = p_t order by no desc limit 1 $$;

-- Gültiges Ergebnis? Gleiche Regeln wie checkScore in turnier/engine.js. Liefert {sa, sb} oder eine verständliche Meldung.
create or replace function public.tour_check_score(p_set jsonb, p_sa integer, p_sb integer, p_sets jsonb, p_nodraw boolean) returns integer[]
language plpgsql immutable set search_path = public as $$
declare v_type text := coalesce(p_set ->> 'type', 'sum'); n int := coalesce((p_set ->> 'points')::int, 21); g int; need int; a int := 0; b int := 0; q jsonb; i int := 0; x int; y int; hi int; lo int;
begin
  if v_type = 'sets' then
    g := coalesce((p_set ->> 'games')::int, 6); need := (coalesce((p_set ->> 'sets')::int, 1) + 1) / 2;
    if jsonb_typeof(p_sets) is distinct from 'array' or jsonb_array_length(p_sets) not between 1 and 3 then raise exception 'Bitte die Sätze eintragen.'; end if;
    for q in select * from jsonb_array_elements(p_sets) loop
      i := i + 1; x := (q ->> 0)::int; y := (q ->> 1)::int; hi := greatest(x, y); lo := least(x, y);
      if x is null or y is null or lo < 0 or a = need or b = need then raise exception 'Diese Sätze passen nicht zusammen.'; end if;
      if (p_set ->> 'sets')::int = 3 and i = 3 and coalesce((p_set ->> 'superTb')::boolean, true) then
        if not (hi >= 10 and (case when hi = 10 then lo <= 8 else hi - lo = 2 end)) then raise exception 'Der dritte Satz ist ein Tiebreak bis 10 mit 2 Punkten Abstand.'; end if;
      elsif not ((hi = g and lo <= g - 2) or (hi = g + 1 and lo >= g - 1)) then raise exception 'Satz % ist nicht möglich.', i; end if;
      if x > y then a := a + 1; else b := b + 1; end if;
    end loop;
    if a <> need and b <> need then raise exception 'Es fehlt noch ein Satz.'; end if;
    return array[a, b];
  end if;
  if p_sa is null or p_sb is null or p_sa < 0 or p_sb < 0 or p_sa > 99 or p_sb > 99 then raise exception 'Bitte beide Ergebnisse eintragen.'; end if;
  if p_nodraw and p_sa = p_sb then raise exception 'Unentschieden geht hier nicht. Spielt einen Entscheidungspunkt.'; end if;
  if v_type = 'sum' and p_sa + p_sb <> n and not (p_nodraw and n % 2 = 0 and p_sa + p_sb = n + 1 and abs(p_sa - p_sb) = 1) then raise exception 'Zusammen müssen es % Punkte sein.', n; end if;
  if v_type = 'race' and (greatest(p_sa, p_sb) <> n or p_sa = p_sb) then raise exception 'Gespielt wird, bis ein Team % Punkte hat.', n; end if;
  return array[p_sa, p_sb];
end $$;

-- Nachzügler und Rückkehrer: gelten für die Pausen so, als hätten sie bisher durchschnittlich mitgespielt
create or replace function public.tour_catchup(p_t uuid, p_no integer) returns integer
language plpgsql stable security definer set search_path = public as $$
declare ph public.tour_phases; v_avg numeric; v_own int;
begin
  ph := public.tour_phase_now(p_t);
  if ph.id is null or not public.tour_round_mode(ph.mode) then return 0; end if;
  select avg(g) into v_avg from (select e.extra + (select count(*) from public.tour_matches m where m.phase_id = ph.id and m.status <> 'abgebrochen' and (e.start_no = any (m.a) or e.start_no = any (m.b))) as g
    from public.tour_entries e where e.tournament_id = p_t and e.status = 'angemeldet' and e.checked_in_at is not null and not e.away and e.start_no <> p_no) x;
  select count(*) into v_own from public.tour_matches m where m.phase_id = ph.id and m.status <> 'abgebrochen' and (p_no = any (m.a) or p_no = any (m.b));
  return greatest(0, floor(coalesce(v_avg, 0))::int - v_own);
end $$;

create or replace function public.tour_entry_before() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'abgemeldet' then new.team_no := null; new.away := false; end if;     -- der Partner bleibt und sucht jemand Neues
  if new.tournament_id <> old.tournament_id then new.team_no := null; new.extra := 0; end if;
  if new.status = 'angemeldet' and new.checked_in_at is not null and not new.away
     and (old.checked_in_at is null or old.away or old.status <> 'angemeldet' or new.tournament_id <> old.tournament_id)
     and exists (select 1 from public.tour_tournaments where id = new.tournament_id and play = 'laeuft') then
    new.extra := greatest(new.extra, public.tour_catchup(new.tournament_id, new.start_no));
  end if;
  return new;
end $$;
drop trigger if exists tour_entry_before on public.tour_entries;
create trigger tour_entry_before before update on public.tour_entries for each row execute function public.tour_entry_before();

create or replace function public.tour_entry_after() returns trigger
language plpgsql security definer set search_path = public as $$
begin perform public.tour_touch(coalesce(new.event_id, old.event_id)); return null; end $$;
drop trigger if exists tour_entry_after on public.tour_entries;
create trigger tour_entry_after after insert or update or delete on public.tour_entries for each row execute function public.tour_entry_after();

-- ---------- Ablauf: freie Felder füllen, Sieger weitersetzen
create or replace function public.tour_assign(p_t uuid) returns void
language plpgsql security definer set search_path = public as $$
declare t public.tour_tournaments; ph public.tour_phases; c record; v_m uuid;
begin
  select * into t from public.tour_tournaments where id = p_t;
  ph := public.tour_phase_now(p_t);
  if t.play <> 'laeuft' or ph.id is null or public.tour_round_mode(ph.mode) then return; end if;
  for c in select x.id, x.name from unnest(t.court_ids) with ordinality u(id, o) join public.tour_courts x on x.id = u.id and x.active
           where not exists (select 1 from public.tour_matches m where m.court_id = x.id and m.status = 'laeuft' and m.event_id = t.event_id) order by u.o loop
    select m.id into v_m from public.tour_matches m
    where m.phase_id = ph.id and m.status = 'wartet' and m.a is not null and m.b is not null
      and not exists (select 1 from public.tour_matches r where r.event_id = t.event_id and r.status = 'laeuft' and ((r.a || r.b) && (m.a || m.b)))
    order by m.pos limit 1;
    exit when v_m is null;
    update public.tour_matches set status = 'laeuft', court_id = c.id, court = c.name, started_at = now() where id = v_m;
    v_m := null;
  end loop;
end $$;

-- Ein Team (oder „niemand“) auf eine Seite eines Spiels setzen. Ist die andere Seite leer, geht es kampflos weiter.
create or replace function public.tour_place(p_phase uuid, p_key text, p_side text, p_team integer, p_nos integer[]) returns void
language plpgsql security definer set search_path = public as $$
declare m public.tour_matches;
begin
  if p_side = 'a' then update public.tour_matches set ta = p_team, a = p_nos, a_void = p_nos is null where phase_id = p_phase and key = p_key returning * into m;
  else update public.tour_matches set tb = p_team, b = p_nos, b_void = p_nos is null where phase_id = p_phase and key = p_key returning * into m; end if;
  if m.id is null then return; end if;
  if (m.a_void and (m.b_void or m.b is not null)) or (m.b_void and m.a is not null) then
    update public.tour_matches set status = 'frei', finished_at = now() where id = m.id;
    if m.w_to is not null then perform public.tour_place(p_phase, m.w_to, m.w_side, coalesce(m.ta, m.tb), coalesce(m.a, m.b)); end if;
  end if;
end $$;

create or replace function public.tour_finish_match(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare m public.tour_matches; w_a boolean;
begin
  update public.tour_matches set status = 'fertig', finished_at = coalesce(finished_at, now()) where id = p_id returning * into m;
  w_a := m.sa > m.sb;
  if m.w_to is not null then perform public.tour_place(m.phase_id, m.w_to, m.w_side, case when w_a then m.ta else m.tb end, case when w_a then m.a else m.b end); end if;
  if w_a then
    if m.lb_to is not null then perform public.tour_place(m.phase_id, m.lb_to, m.lb_side, m.tb, m.b); end if;
    if m.la_to is not null and (m.la_to, m.la_side) is distinct from (m.lb_to, m.lb_side) then perform public.tour_place(m.phase_id, m.la_to, m.la_side, null, null); end if;
  else
    if m.la_to is not null then perform public.tour_place(m.phase_id, m.la_to, m.la_side, m.ta, m.a); end if;
    if m.lb_to is not null and (m.la_to, m.la_side) is distinct from (m.lb_to, m.lb_side) then perform public.tour_place(m.phase_id, m.lb_to, m.lb_side, null, null); end if;
  end if;
end $$;

-- Gemeldete Ergebnisse zählen nach 2 Minuten ohne Widerspruch
create or replace function public.tour_settle(p_event uuid, p_all_of uuid default null) returns void
language plpgsql security definer set search_path = public as $$
declare r record; v_t uuid[] := '{}';
begin
  if not exists (select 1 from public.tour_matches where event_id = p_event and status = 'gemeldet' and (reported_at < now() - interval '2 minutes' or tournament_id = p_all_of)) then return; end if;
  perform 1 from public.tour_events where id = p_event for update;
  for r in select id, tournament_id from public.tour_matches where event_id = p_event and status = 'gemeldet'
           and (reported_at < now() - interval '2 minutes' or tournament_id = p_all_of) order by pos loop
    perform public.tour_finish_match(r.id); v_t := v_t || r.tournament_id;
  end loop;
  perform public.tour_assign(x) from (select distinct unnest(v_t) x) y;
  perform public.tour_touch(p_event);
end $$;

-- ===================================================================== 3. Was Handys, Beamer und Turnierleitung sehen
create or replace function public.tour_state(p_event uuid, p_lead boolean) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('v', ev.live_v, 'now', now(),
    'event', jsonb_build_object('id', case when p_lead then ev.id end, 'slug', ev.slug, 'title', ev.title, 'starts_at', ev.starts_at, 'ends_at', ev.ends_at, 'status', ev.status,
      'say', case when ev.say_at > now() - interval '15 minutes' then ev.say end, 'say_at', ev.say_at, 'has_logo', ev.logo is not null, 'logo_dark', ev.logo_dark,
      'open', ev.status = 'geplant' and ev.signup_open and (ev.signup_until is null or ev.signup_until > now())),
    'tournaments', coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', t.id, 'category', t.category, 'level_min', t.level_min, 'level_max', t.level_max, 'mode', t.mode, 'partner', t.partner,
        'final', t.final, 'play', t.play, 'starts_at', t.starts_at, 'max_players', t.max_players, 'sort', t.sort, 'pool', t.pool, 'clock_end', t.clock_end, 'clock_left', t.clock_left,
        'signed', (select count(*) from public.tour_entries e where e.tournament_id = t.id and e.status = 'angemeldet'),
        'courts', (select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name) order by u.o) from unnest(t.court_ids) with ordinality u(id, o) join public.tour_courts c on c.id = u.id),
        'planned', case when p_lead then t.courts end,
        'phases', (select jsonb_agg(jsonb_build_object('no', p.no, 'id', case when p_lead then p.id end, 'mode', p.mode, 'set', p.settings, 'teams', p.teams, 'seed', p.seed) order by p.no) from public.tour_phases p where p.tournament_id = t.id)))
        order by t.sort, t.starts_at) from public.tour_tournaments t where t.event_id = ev.id), '[]'::jsonb),
    'players', coalesce((select jsonb_agg(jsonb_strip_nulls(case when p_lead
        then jsonb_build_object('no', e.start_no, 't', e.tournament_id, 'first_name', e.first_name, 'last_name', e.last_name, 'level', e.level, 'gender', e.gender, 'status', e.status, 'in', e.checked_in_at is not null,
          'paid', e.paid, 'away', e.away, 'extra', e.extra, 'team', e.team_no)
        else jsonb_build_object('no', e.start_no, 't', e.tournament_id, 'first_name', e.first_name, 'last_name', left(regexp_replace(e.last_name, '^((von|van|vom|zu|zum|zur|de|del|di|da|dos|el|al|la|le|der|den)\s+)+', '', 'i'), 1),
          'status', e.status, 'in', e.checked_in_at is not null, 'away', e.away, 'extra', e.extra) end) order by e.start_no)
        from public.tour_entries e join public.tour_tournaments t on t.id = e.tournament_id
        where e.event_id = ev.id and (p_lead or ((t.play <> 'bereit' or exists (select 1 from public.tour_tournaments f where f.event_id = ev.id and e.start_no = any (f.pool))) and e.status = 'angemeldet'))), '[]'::jsonb),
    'matches', coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', m.id, 't', m.tournament_id, 'ph', p.no, 'k', m.key, 'kd', m.kind, 'rn', m.round_no, 'g', m.grp, 'kr', m.ko_round, 'p', m.pos,
        'a', m.a, 'b', m.b, 'ta', m.ta, 'tb', m.tb, 'av', nullif(m.a_void, false), 'bv', nullif(m.b_void, false), 'w', case when m.w_to is not null then jsonb_build_array(m.w_to, m.w_side) end,
        'c', m.court, 'cid', case when p_lead then m.court_id end, 's', m.status, 'x', m.sa, 'y', m.sb, 'st', m.sets, 'by', m.by_no, 'bs', m.by_side, 'rt', m.reported_at, 'at', m.started_at)) order by p.no, m.round_no nulls last, m.pos)
        from public.tour_matches m join public.tour_phases p on p.id = m.phase_id where m.event_id = ev.id), '[]'::jsonb),
    'courts', case when p_lead then (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'kind', c.kind, 'active', c.active) order by c.sort), '[]'::jsonb) from public.tour_courts c) end,
    'log', case when p_lead then (select coalesce(jsonb_agg(jsonb_build_object('at', x.at, 'who', x.who, 'what', x.what, 't', x.tournament_id) order by x.id desc), '[]'::jsonb) from (select * from public.tour_log where event_id = ev.id order by id desc limit 100) x) end)
  from public.tour_events ev where ev.id = p_event
$$;

-- Handy und Beamer: p_v ist der Stand, den die Seite schon hat. Hat sich nichts geändert, kommt nur die Uhrzeit zurück.
create or replace function public.tour_live(p_slug text, p_v bigint default 0) returns jsonb
language plpgsql security definer set search_path = public as $$
declare ev record;
begin
  select id, live_v, starts_at, ends_at into ev from public.tour_events where slug = p_slug;
  if ev.id is null then return null; end if;
  if coalesce(ev.ends_at, ev.starts_at) < now() - interval '30 days' then return jsonb_build_object('gone', true); end if;   -- Datenschutz
  if exists (select 1 from public.tour_matches where event_id = ev.id and status = 'gemeldet' and reported_at < now() - interval '2 minutes') then
    perform public.tour_settle(ev.id); select live_v into ev.live_v from public.tour_events where id = ev.id;
  end if;
  if ev.live_v = p_v then return jsonb_build_object('v', ev.live_v, 'now', now()); end if;
  return public.tour_state(ev.id, false);
end $$;

create or replace function public.tour_logo(p_slug text) returns text
language sql stable security definer set search_path = public as $$ select logo from public.tour_events where slug = p_slug $$;

create or replace function public.tour_lead(p_event uuid, p_key uuid default null, p_v bigint default 0) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v bigint;
begin
  perform public.tour_lead_ok(p_event, p_key);
  perform public.tour_settle(p_event);
  select live_v into v from public.tour_events where id = p_event;
  if v = p_v then return jsonb_build_object('v', v, 'now', now()); end if;
  return public.tour_state(p_event, true);
end $$;

-- ===================================================================== 4. Spieler: Ergebnis melden, bestätigen, gehen
create or replace function public.tour_my_match(p_token uuid, p_match uuid, out o_event uuid, out o_no integer, out o_side text, out o_m public.tour_matches)
language plpgsql security definer set search_path = public as $$
begin
  select e.event_id, e.start_no into o_event, o_no from public.tour_entries e where e.token = p_token;
  if o_event is null then raise exception 'Diese Anmeldung gibt es nicht mehr.'; end if;
  perform 1 from public.tour_events where id = o_event for update;
  select * into o_m from public.tour_matches where id = p_match and event_id = o_event;
  o_side := case when o_no = any (o_m.a) then 'a' when o_no = any (o_m.b) then 'b' end;
  if o_m.id is null or o_side is null then raise exception 'Das ist nicht dein Spiel.'; end if;
end $$;

create or replace function public.tour_report(p_token uuid, p_match uuid, p_sa integer, p_sb integer, p_sets jsonb default null) returns void
language plpgsql security definer set search_path = public as $$
declare x record; m public.tour_matches; ph public.tour_phases; v integer[]; v_nodraw boolean;
begin
  select * into x from public.tour_my_match(p_token, p_match);
  m := x.o_m;
  if m.status in ('fertig', 'frei', 'abgebrochen', 'wartet') then raise exception 'Dieses Ergebnis steht schon fest. Bitte sprich die Turnierleitung an.'; end if;
  select * into ph from public.tour_phases where id = m.phase_id;
  v_nodraw := ph.mode = 'king' or m.kind in ('ko', 'trost', 'platz3');
  v := public.tour_check_score(ph.settings -> 'score', p_sa, p_sb, p_sets, v_nodraw);
  -- Das andere Team hat dasselbe gemeldet: zählt sofort. Etwas anderes: strittig, die Turnierleitung entscheidet.
  if m.status = 'gemeldet' and m.by_side <> x.o_side and m.sa = v[1] and m.sb = v[2] and m.sets is not distinct from p_sets then
    perform public.tour_finish_match(m.id); perform public.tour_assign(m.tournament_id);
  else
    update public.tour_matches set sa = v[1], sb = v[2], sets = case when ph.settings -> 'score' ->> 'type' = 'sets' then p_sets end, by_no = x.o_no, by_side = x.o_side, reported_at = now(),
      status = case when m.status = 'strittig' or (m.status = 'gemeldet' and m.by_side <> x.o_side) then 'strittig' else 'gemeldet' end where id = m.id;
    perform public.tour_assign(m.tournament_id);          -- das Feld ist frei, das nächste Spiel kann beginnen
  end if;
  perform public.tour_say_log(x.o_event, m.tournament_id, 'Startnummer ' || x.o_no, coalesce(m.court || ': ', '') || v[1] || ':' || v[2] || ' gemeldet');
  perform public.tour_touch(x.o_event);
end $$;

create or replace function public.tour_confirm(p_token uuid, p_match uuid, p_ok boolean) returns void
language plpgsql security definer set search_path = public as $$
declare x record; m public.tour_matches;
begin
  select * into x from public.tour_my_match(p_token, p_match);
  m := x.o_m;
  if m.status = 'fertig' then return; end if;
  if m.status <> 'gemeldet' then raise exception 'Hier gibt es gerade nichts zu bestätigen.'; end if;
  if m.by_side = x.o_side then raise exception 'Das andere Team muss das Ergebnis bestätigen.'; end if;
  if p_ok then perform public.tour_finish_match(m.id); perform public.tour_assign(m.tournament_id);
  else update public.tour_matches set status = 'strittig' where id = m.id; end if;
  perform public.tour_say_log(x.o_event, m.tournament_id, 'Startnummer ' || x.o_no, coalesce(m.court || ': ', '') || m.sa || ':' || m.sb || case when p_ok then ' bestätigt' else ' widersprochen' end);
  perform public.tour_touch(x.o_event);
end $$;

-- „Ich muss los“ und „Ich bin wieder da“
create or replace function public.tour_away(p_token uuid, p_away boolean) returns void
language plpgsql security definer set search_path = public as $$
declare e public.tour_entries;
begin
  select * into e from public.tour_entries where token = p_token and status = 'angemeldet';
  if e.id is null then raise exception 'Diese Anmeldung gibt es nicht mehr.'; end if;
  perform 1 from public.tour_events where id = e.event_id for update;
  update public.tour_entries set away = p_away where id = e.id and away <> p_away;
  if found then perform public.tour_say_log(e.event_id, e.tournament_id, 'Startnummer ' || e.start_no, e.first_name || ' ' || e.last_name || case when p_away then ' muss los' else ' ist wieder da' end); end if;
end $$;

create or replace function public.tour_helper_login(p_token uuid, p_pin text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare h public.tour_helpers;
begin
  select * into h from public.tour_helpers where token = p_token and active for update;
  if h.id is null then return jsonb_build_object('ok', false, 'gone', true); end if;
  if h.tries >= 5 then return jsonb_build_object('ok', false, 'locked', true); end if;
  if h.pin <> btrim(coalesce(p_pin, '')) then
    update public.tour_helpers set tries = tries + 1 where id = h.id;
    return jsonb_build_object('ok', false, 'locked', h.tries + 1 >= 5);
  end if;
  update public.tour_helpers set tries = 0 where id = h.id;
  return jsonb_build_object('ok', true, 'key', h.key, 'event', h.event_id, 'name', h.name);
end $$;

-- ===================================================================== 5. Turnierleitung (App oder Helfer-Link)
create or replace function public.tour_put_matches(p_ph public.tour_phases, p_matches jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare v_round boolean := public.tour_round_mode(p_ph.mode); r record;
begin
  if jsonb_typeof(p_matches) is distinct from 'array' or jsonb_array_length(p_matches) not between 1 and 5000 then raise exception 'Es gibt keine Spiele. Sind genug Spieler eingecheckt?'; end if;
  insert into public.tour_matches (event_id, tournament_id, phase_id, key, kind, round_no, grp, ko_round, pos, a, b, ta, tb, a_void, b_void, w_to, w_side, la_to, la_side, lb_to, lb_side, court_id, court, status, started_at)
  select p_ph.event_id, p_ph.tournament_id, p_ph.id, x ->> 'k', x ->> 'kd', (x ->> 'rn')::int, (x ->> 'g')::int, (x ->> 'kr')::int, coalesce((x ->> 'p')::int, 0),
    case when jsonb_typeof(x -> 'a') = 'array' then array(select v::int from jsonb_array_elements_text(x -> 'a') v) end, case when jsonb_typeof(x -> 'b') = 'array' then array(select v::int from jsonb_array_elements_text(x -> 'b') v) end,
    (x ->> 'ta')::int, (x ->> 'tb')::int, coalesce((x ->> 'av')::boolean, false), coalesce((x ->> 'bv')::boolean, false),
    x -> 'w' ->> 0, x -> 'w' ->> 1, x -> 'la' ->> 0, x -> 'la' ->> 1, x -> 'lb' ->> 0, x -> 'lb' ->> 1,
    c.id, c.name, case when v_round then 'laeuft' else 'wartet' end, case when v_round then now() end
  from jsonb_array_elements(p_matches) x left join public.tour_courts c on c.id = nullif(x ->> 'court', '')::uuid;
  if exists (select 1 from public.tour_matches m cross join lateral unnest(coalesce(m.a, '{}') || coalesce(m.b, '{}')) n where m.phase_id = p_ph.id and m.status in ('wartet', 'laeuft')
             and not exists (select 1 from public.tour_entries e where e.event_id = p_ph.event_id and e.start_no = n)) then raise exception 'Unbekannte Startnummer in der Auslosung.'; end if;
  if v_round and exists (select 1 from public.tour_matches m cross join lateral unnest(m.a || m.b) n where m.phase_id = p_ph.id and m.status = 'laeuft' group by n having count(*) > 1) then raise exception 'Ein Spieler ist doppelt eingeteilt.'; end if;
  for r in select * from public.tour_matches where phase_id = p_ph.id and status = 'wartet' and ((a_void and b_void) or (a_void and b is not null) or (b_void and a is not null)) loop
    perform public.tour_place(p_ph.id, r.key, 'a', r.ta, r.a);
  end loop;
end $$;

-- Phase starten (Turnierstart, KO-Runde nach den Gruppen, Finalrunde). p_no schützt davor, dass zwei gleichzeitig starten.
create or replace function public.tour_start(p_t uuid, p_key uuid, p_no integer, p_mode text, p_settings jsonb, p_teams jsonb, p_seed integer, p_courts uuid[], p_matches jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare t public.tour_tournaments; ph public.tour_phases; v_who text; v_other text;
begin
  select * into t from public.tour_tournaments where id = p_t;
  v_who := public.tour_lead_ok(t.event_id, p_key);
  perform 1 from public.tour_events where id = t.event_id for update;
  perform public.tour_settle(t.event_id, p_t);
  if p_no <> coalesce((select max(no) from public.tour_phases where tournament_id = p_t), 0) + 1 then raise exception 'Das hat gerade schon jemand anderes gestartet.'; end if;
  if exists (select 1 from public.tour_matches where tournament_id = p_t and status in ('laeuft', 'strittig')) then raise exception 'Es fehlen noch Ergebnisse.'; end if;
  if coalesce(cardinality(p_courts), 0) < 1 then raise exception 'Bitte mindestens ein Feld auswählen.'; end if;
  select string_agg(distinct c.name, ', ') into v_other from public.tour_tournaments o cross join lateral unnest(o.court_ids) x join public.tour_courts c on c.id = x
    where o.id <> p_t and o.play = 'laeuft' and x = any (p_courts) and o.event_id = t.event_id;
  if v_other is not null then raise exception 'Schon in einem anderen Turnier im Einsatz: %.', v_other; end if;
  insert into public.tour_phases (event_id, tournament_id, no, mode, settings, teams, seed) values (t.event_id, p_t, p_no, p_mode, coalesce(p_settings, '{}'), coalesce(p_teams, '[]'), coalesce(p_seed, 1)) returning * into ph;
  update public.tour_tournaments set play = 'laeuft', court_ids = p_courts, clock_end = null, clock_left = null where id = p_t;
  perform public.tour_put_matches(ph, p_matches);
  perform public.tour_assign(p_t);
  perform public.tour_say_log(t.event_id, p_t, v_who, case when p_no = 1 then 'Turnier gestartet' else 'Nächste Phase gestartet' end);
  perform public.tour_touch(t.event_id);
end $$;

-- KO-Baum an die laufende Phase anhängen (nach Gruppen oder Ligaphase)
create or replace function public.tour_add_ko(p_t uuid, p_key uuid, p_matches jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare t public.tour_tournaments; ph public.tour_phases; v_who text;
begin
  select * into t from public.tour_tournaments where id = p_t; v_who := public.tour_lead_ok(t.event_id, p_key);
  perform 1 from public.tour_events where id = t.event_id for update;
  perform public.tour_settle(t.event_id, p_t);
  ph := public.tour_phase_now(p_t);
  if exists (select 1 from public.tour_matches where phase_id = ph.id and kind in ('ko', 'trost')) then raise exception 'Das hat gerade schon jemand anderes gestartet.'; end if;
  if exists (select 1 from public.tour_matches where phase_id = ph.id and status in ('laeuft', 'strittig', 'wartet')) then raise exception 'Es fehlen noch Ergebnisse.'; end if;
  perform public.tour_put_matches(ph, p_matches);
  perform public.tour_assign(p_t);
  perform public.tour_say_log(t.event_id, p_t, v_who, 'KO-Runde ausgelost');
  perform public.tour_touch(t.event_id);
end $$;

create or replace function public.tour_next_round(p_t uuid, p_key uuid, p_round integer, p_matches jsonb, p_force boolean default false) returns void
language plpgsql security definer set search_path = public as $$
declare t public.tour_tournaments; ph public.tour_phases; v_who text; v_last int;
begin
  select * into t from public.tour_tournaments where id = p_t; v_who := public.tour_lead_ok(t.event_id, p_key);
  perform 1 from public.tour_events where id = t.event_id for update;
  ph := public.tour_phase_now(p_t);
  select coalesce(max(round_no), 0) into v_last from public.tour_matches where phase_id = ph.id;
  if ph.id is null or t.play <> 'laeuft' or not public.tour_round_mode(ph.mode) or p_round <> v_last + 1 then raise exception 'Die Runde hat gerade schon jemand anderes gestartet.'; end if;
  perform public.tour_settle(t.event_id, p_t);
  if exists (select 1 from public.tour_matches where phase_id = ph.id and status in ('laeuft', 'strittig')) then
    if not p_force then raise exception 'Es fehlen noch Ergebnisse.'; end if;
    update public.tour_matches set status = 'abgebrochen', finished_at = now() where phase_id = ph.id and status in ('laeuft', 'strittig');
  end if;
  update public.tour_tournaments set clock_end = null, clock_left = null where id = p_t;
  perform public.tour_put_matches(ph, p_matches);
  perform public.tour_say_log(t.event_id, p_t, v_who, 'Runde ' || p_round || ' gestartet');
  perform public.tour_touch(t.event_id);
end $$;

-- Letzte Runde (oder ganze letzte Phase bzw. KO-Baum) zurücknehmen
create or replace function public.tour_undo(p_t uuid, p_key uuid) returns void
language plpgsql security definer set search_path = public as $$
declare t public.tour_tournaments; ph public.tour_phases; v_who text; v_last int; v_what text;
begin
  select * into t from public.tour_tournaments where id = p_t; v_who := public.tour_lead_ok(t.event_id, p_key);
  perform 1 from public.tour_events where id = t.event_id for update;
  ph := public.tour_phase_now(p_t);
  if ph.id is null then return; end if;
  select max(round_no) into v_last from public.tour_matches where phase_id = ph.id;
  if v_last > 1 then delete from public.tour_matches where phase_id = ph.id and round_no = v_last; v_what := 'Runde ' || v_last || ' zurückgenommen';
  elsif ph.mode in ('gruppen_ko', 'champions') and exists (select 1 from public.tour_matches where phase_id = ph.id and kind = 'ko') then
    delete from public.tour_matches where phase_id = ph.id and kind in ('ko', 'trost', 'platz3'); v_what := 'KO-Runde zurückgenommen';
  else delete from public.tour_phases where id = ph.id; v_what := case when ph.no = 1 then 'Turnierstart zurückgenommen' else 'Phase zurückgenommen' end; end if;
  delete from public.tour_results where tournament_id = p_t;
  update public.tour_tournaments set clock_end = null, clock_left = null, play = case when exists (select 1 from public.tour_phases where tournament_id = p_t) then 'laeuft' else 'bereit' end where id = p_t;
  perform public.tour_say_log(t.event_id, p_t, v_who, v_what);
  perform public.tour_touch(t.event_id);
end $$;

-- Ergebnis eintragen oder korrigieren. Im KO nur, bis im nächsten Spiel ein Ergebnis steht.
create or replace function public.tour_set_score(p_match uuid, p_key uuid, p_sa integer, p_sb integer, p_sets jsonb default null) returns void
language plpgsql security definer set search_path = public as $$
declare m public.tour_matches; ph public.tour_phases; v integer[]; v_who text; v_old text; n record;
begin
  select * into m from public.tour_matches where id = p_match;
  if m.id is null then raise exception 'Dieses Spiel gibt es nicht mehr.'; end if;
  v_who := public.tour_lead_ok(m.event_id, p_key);
  perform 1 from public.tour_events where id = m.event_id for update;
  select * into m from public.tour_matches where id = p_match;
  if m.a is null or m.b is null or m.status = 'frei' then raise exception 'In diesem Spiel fehlt noch ein Team.'; end if;
  select * into ph from public.tour_phases where id = m.phase_id;
  v := public.tour_check_score(ph.settings -> 'score', p_sa, p_sb, p_sets, ph.mode = 'king' or m.kind in ('ko', 'trost', 'platz3'));
  if m.kind in ('gruppe', 'liga') and exists (select 1 from public.tour_matches where phase_id = ph.id and kind = 'ko') then raise exception 'Die KO-Runde ist schon ausgelost. Nimm sie zuerst zurück.'; end if;
  if m.status = 'fertig' then
    v_old := m.sa || ':' || m.sb;
    for n in select * from public.tour_matches where phase_id = m.phase_id and key in (m.w_to, m.la_to, m.lb_to) loop
      if n.status not in ('wartet', 'laeuft') then raise exception 'Das nächste Spiel hat schon ein Ergebnis. Dieses hier lässt sich nicht mehr ändern.'; end if;
      update public.tour_matches set status = 'wartet', court_id = null, court = null, started_at = null,
        a = case when (n.key, 'a') in ((m.w_to, m.w_side), (m.la_to, m.la_side), (m.lb_to, m.lb_side)) then null else a end, ta = case when (n.key, 'a') in ((m.w_to, m.w_side), (m.la_to, m.la_side), (m.lb_to, m.lb_side)) then null else ta end,
        a_void = case when (n.key, 'a') in ((m.w_to, m.w_side), (m.la_to, m.la_side), (m.lb_to, m.lb_side)) then false else a_void end,
        b = case when (n.key, 'b') in ((m.w_to, m.w_side), (m.la_to, m.la_side), (m.lb_to, m.lb_side)) then null else b end, tb = case when (n.key, 'b') in ((m.w_to, m.w_side), (m.la_to, m.la_side), (m.lb_to, m.lb_side)) then null else tb end,
        b_void = case when (n.key, 'b') in ((m.w_to, m.w_side), (m.la_to, m.la_side), (m.lb_to, m.lb_side)) then false else b_void end
      where id = n.id;
    end loop;
  end if;
  update public.tour_matches set sa = v[1], sb = v[2], sets = case when ph.settings -> 'score' ->> 'type' = 'sets' then p_sets end, by_no = null, by_side = null where id = m.id;
  perform public.tour_finish_match(m.id);
  perform public.tour_assign(m.tournament_id);
  perform public.tour_say_log(m.event_id, m.tournament_id, v_who, coalesce(m.court || ': ', '') || v[1] || ':' || v[2] || case when v_old is not null then ' (vorher ' || v_old || ')' else '' end);
  perform public.tour_touch(m.event_id);
end $$;

-- Zwei Spieler tauschen (oder einen Ersatz einwechseln): gilt für alle noch nicht gespielten Spiele der aktuellen Phase
create or replace function public.tour_swap(p_t uuid, p_key uuid, p_x integer, p_y integer) returns void
language plpgsql security definer set search_path = public as $$
declare t public.tour_tournaments; ph public.tour_phases; v_who text;
begin
  select * into t from public.tour_tournaments where id = p_t; v_who := public.tour_lead_ok(t.event_id, p_key);
  perform 1 from public.tour_events where id = t.event_id for update;
  ph := public.tour_phase_now(p_t);
  if p_x = p_y or (select count(*) from public.tour_entries where event_id = t.event_id and start_no in (p_x, p_y)) <> 2 then raise exception 'Bitte zwei verschiedene Spieler auswählen.'; end if;
  update public.tour_matches m set
    a = (select array_agg(case v when p_x then p_y when p_y then p_x else v end order by o) from unnest(m.a) with ordinality u(v, o)),
    b = (select array_agg(case v when p_x then p_y when p_y then p_x else v end order by o) from unnest(m.b) with ordinality u(v, o))
  where m.phase_id = ph.id and m.status in ('wartet', 'laeuft', 'strittig') and (p_x = any (m.a || m.b) or p_y = any (m.a || m.b) or p_x = any (m.a) or p_y = any (m.a) or p_x = any (m.b) or p_y = any (m.b));
  update public.tour_phases set teams = (select coalesce(jsonb_agg((select jsonb_agg(case v::int when p_x then p_y when p_y then p_x else v::int end order by o) from jsonb_array_elements_text(tm) with ordinality u(v, o)) order by i), '[]'::jsonb)
    from jsonb_array_elements(teams) with ordinality z(tm, i)) where id = ph.id;
  perform public.tour_say_log(t.event_id, p_t, v_who, 'Getauscht: ' || (select string_agg(first_name || ' ' || last_name, ' und ' order by start_no) from public.tour_entries where event_id = t.event_id and start_no in (p_x, p_y)));
  perform public.tour_touch(t.event_id);
end $$;

-- Ein Spiel auf ein anderes Feld legen oder abbrechen
create or replace function public.tour_move_match(p_match uuid, p_key uuid, p_court uuid, p_cancel boolean default false) returns void
language plpgsql security definer set search_path = public as $$
declare m public.tour_matches; v_who text; v_name text;
begin
  select * into m from public.tour_matches where id = p_match; v_who := public.tour_lead_ok(m.event_id, p_key);
  perform 1 from public.tour_events where id = m.event_id for update;
  if m.status not in ('laeuft', 'wartet', 'strittig') then raise exception 'Dieses Spiel ist schon vorbei.'; end if;
  if p_cancel then
    if m.kind not in ('runde', 'gruppe', 'liga') then raise exception 'Ein KO-Spiel braucht ein Ergebnis.'; end if;
    update public.tour_matches set status = 'abgebrochen', finished_at = now() where id = m.id;
    perform public.tour_say_log(m.event_id, m.tournament_id, v_who, coalesce(m.court || ': ', '') || 'Spiel ohne Wertung beendet');
  else
    select name into v_name from public.tour_courts where id = p_court;
    if v_name is null then raise exception 'Dieses Feld gibt es nicht.'; end if;
    update public.tour_matches set court_id = m.court_id, court = m.court where event_id = m.event_id and court_id = p_court and status = 'laeuft' and id <> m.id;   -- Feldtausch
    update public.tour_matches set court_id = p_court, court = v_name, status = 'laeuft', started_at = coalesce(started_at, now()) where id = m.id;
    perform public.tour_say_log(m.event_id, m.tournament_id, v_who, coalesce(m.court, 'Spiel') || ' → ' || v_name);
  end if;
  perform public.tour_assign(m.tournament_id);
  perform public.tour_touch(m.event_id);
end $$;

create or replace function public.tour_set_courts(p_t uuid, p_key uuid, p_courts uuid[]) returns void
language plpgsql security definer set search_path = public as $$
declare t public.tour_tournaments; v_other text; v_who text;
begin
  select * into t from public.tour_tournaments where id = p_t; v_who := public.tour_lead_ok(t.event_id, p_key);
  perform 1 from public.tour_events where id = t.event_id for update;
  if coalesce(cardinality(p_courts), 0) < 1 then raise exception 'Bitte mindestens ein Feld auswählen.'; end if;
  select string_agg(distinct c.name, ', ') into v_other from public.tour_tournaments o cross join lateral unnest(o.court_ids) x join public.tour_courts c on c.id = x
    where o.id <> p_t and o.play = 'laeuft' and x = any (p_courts) and o.event_id = t.event_id;
  if v_other is not null then raise exception 'Schon in einem anderen Turnier im Einsatz: %.', v_other; end if;
  update public.tour_tournaments set court_ids = p_courts where id = p_t;
  perform public.tour_assign(p_t);
  perform public.tour_say_log(t.event_id, p_t, v_who, 'Felder geändert: ' || (select string_agg(name, ', ' order by sort) from public.tour_courts where id = any (p_courts)));
  perform public.tour_touch(t.event_id);
end $$;

create or replace function public.tour_clock(p_t uuid, p_key uuid, p_action text, p_minutes numeric default null) returns void
language plpgsql security definer set search_path = public as $$
declare t public.tour_tournaments;
begin
  select * into t from public.tour_tournaments where id = p_t; perform public.tour_lead_ok(t.event_id, p_key);
  if p_action = 'start' and p_minutes between 0.1 and 240 then update public.tour_tournaments set clock_end = now() + p_minutes * interval '1 minute', clock_left = null where id = p_t;
  elsif p_action = 'pause' and t.clock_end > now() then update public.tour_tournaments set clock_left = ceil(extract(epoch from t.clock_end - now())), clock_end = null where id = p_t;
  elsif p_action = 'weiter' and t.clock_left is not null then update public.tour_tournaments set clock_end = now() + t.clock_left * interval '1 second', clock_left = null where id = p_t;
  elsif p_action = 'aus' then update public.tour_tournaments set clock_end = null, clock_left = null where id = p_t; end if;
  perform public.tour_touch(t.event_id);
end $$;

create or replace function public.tour_announce(p_event uuid, p_key uuid, p_text text) returns void
language plpgsql security definer set search_path = public as $$
declare v_who text := public.tour_lead_ok(p_event, p_key); v text := nullif(btrim(left(coalesce(p_text, ''), 200)), '');
begin
  update public.tour_events set say = v, say_at = case when v is not null then now() end, live_v = live_v + 1 where id = p_event;
  if v is not null then perform public.tour_say_log(p_event, null, v_who, 'Durchsage: ' || v); end if;
end $$;

-- Beenden speichert den Endstand: p_results = [{no, rank, games, wins, pts}, …]
create or replace function public.tour_finish(p_t uuid, p_key uuid, p_results jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare t public.tour_tournaments; v_who text;
begin
  select * into t from public.tour_tournaments where id = p_t; v_who := public.tour_lead_ok(t.event_id, p_key);
  perform 1 from public.tour_events where id = t.event_id for update;
  perform public.tour_settle(t.event_id, p_t);
  update public.tour_matches set status = 'abgebrochen', finished_at = now() where tournament_id = p_t and status in ('laeuft', 'strittig', 'wartet');
  delete from public.tour_results where tournament_id = p_t;
  insert into public.tour_results (tournament_id, event_id, start_no, rank, games, wins, pts)
  select p_t, t.event_id, (x ->> 'no')::int, (x ->> 'rank')::int, coalesce((x ->> 'games')::int, 0), coalesce((x ->> 'wins')::int, 0), coalesce((x ->> 'pts')::numeric, 0)
  from jsonb_array_elements(coalesce(p_results, '[]')) x where exists (select 1 from public.tour_entries e where e.event_id = t.event_id and e.start_no = (x ->> 'no')::int) on conflict do nothing;
  update public.tour_tournaments set play = 'fertig', clock_end = null, clock_left = null where id = p_t;
  perform public.tour_say_log(t.event_id, p_t, v_who, 'Turnier beendet');
  perform public.tour_touch(t.event_id);
end $$;

create or replace function public.tour_reopen(p_t uuid, p_key uuid) returns void
language plpgsql security definer set search_path = public as $$
declare t public.tour_tournaments; v_who text;
begin
  select * into t from public.tour_tournaments where id = p_t; v_who := public.tour_lead_ok(t.event_id, p_key);
  update public.tour_tournaments set play = 'laeuft' where id = p_t and play = 'fertig' and exists (select 1 from public.tour_phases where tournament_id = p_t);
  delete from public.tour_results where tournament_id = p_t;
  perform public.tour_say_log(t.event_id, p_t, v_who, 'Turnier wieder geöffnet');
  perform public.tour_touch(t.event_id);
end $$;

-- Teilnehmer während des Turniers (auch für Helfer; Kontakt und Code bekommen sie nicht zu sehen)
create or replace function public.tour_lead_entry(p_event uuid, p_key uuid, p_no integer, p_patch jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare e public.tour_entries; v_who text := public.tour_lead_ok(p_event, p_key); v_old text;
begin
  perform 1 from public.tour_events where id = p_event for update;
  select * into e from public.tour_entries where event_id = p_event and start_no = p_no;
  if e.id is null then raise exception 'Diesen Eintrag gibt es nicht mehr.'; end if;
  v_old := e.status;
  if p_patch ? 'status' then e.status := p_patch ->> 'status'; end if;
  if p_patch ? 'in' then
    if (p_patch ->> 'in')::boolean and e.status <> 'angemeldet' then raise exception 'Bitte zuerst nachrücken lassen.'; end if;
    e.checked_in_at := case when (p_patch ->> 'in')::boolean then coalesce(e.checked_in_at, now()) end;
  end if;
  if e.status <> 'angemeldet' then e.checked_in_at := null; end if;
  if p_patch ? 'paid' then e.paid := (p_patch ->> 'paid')::boolean; end if;
  if p_patch ? 'away' then e.away := (p_patch ->> 'away')::boolean; end if;
  update public.tour_entries set status = e.status, checked_in_at = e.checked_in_at, paid = e.paid, away = e.away where id = e.id;
  if v_old = 'angemeldet' and e.status <> 'angemeldet' then perform public.tour_fill(e.tournament_id); end if;
  if p_patch ?| array['status', 'away'] then perform public.tour_say_log(p_event, e.tournament_id, v_who, e.first_name || ' ' || e.last_name || ': ' || case when p_patch ? 'status' then e.status when e.away then 'muss los' else 'ist wieder da' end); end if;
end $$;

create or replace function public.tour_checkin_all(p_t uuid, p_key uuid) returns void
language plpgsql security definer set search_path = public as $$
declare t public.tour_tournaments; v_who text;
begin
  select * into t from public.tour_tournaments where id = p_t; v_who := public.tour_lead_ok(t.event_id, p_key);
  perform 1 from public.tour_events where id = t.event_id for update;
  update public.tour_entries set checked_in_at = now() where tournament_id = p_t and status = 'angemeldet' and checked_in_at is null;
  perform public.tour_say_log(t.event_id, p_t, v_who, 'Alle Angemeldeten eingecheckt');
end $$;

create or replace function public.tour_lead_add(p_t uuid, p_key uuid, p_people jsonb) returns integer
language plpgsql security definer set search_path = public as $$
declare t public.tour_tournaments; r public.tour_entries; p jsonb; n int := 0; v_who text;
begin
  select * into t from public.tour_tournaments where id = p_t; v_who := public.tour_lead_ok(t.event_id, p_key);
  perform 1 from public.tour_events where id = t.event_id for update;
  if jsonb_typeof(p_people) is distinct from 'array' or jsonb_array_length(p_people) not between 1 and 200 then raise exception 'Bitte 1 bis 200 Personen eintragen.'; end if;
  for p in select * from jsonb_array_elements(p_people) loop
    r := public.tour_add(t.event_id, p_t, p, 'team', null, null, null, false, true); n := n + 1;
    update public.tour_entries set checked_in_at = now() where id = r.id;
    perform public.tour_say_log(t.event_id, p_t, v_who, r.first_name || ' ' || r.last_name || ' eingetragen');
  end loop;
  return n;
end $$;

-- Feste Partner einteilen: p_teams = [[Startnr., Startnr.], …], alle anderen sind danach ohne Partner
create or replace function public.tour_set_teams(p_t uuid, p_key uuid, p_teams jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare t public.tour_tournaments;
begin
  select * into t from public.tour_tournaments where id = p_t; perform public.tour_lead_ok(t.event_id, p_key);
  perform 1 from public.tour_events where id = t.event_id for update;
  update public.tour_entries set team_no = null where tournament_id = p_t and team_no is not null;
  update public.tour_entries e set team_no = x.i from (select tm.i, (v)::int as no from jsonb_array_elements(p_teams) with ordinality tm(j, i), jsonb_array_elements_text(tm.j) v) x where e.tournament_id = p_t and e.start_no = x.no;
end $$;

create or replace function public.tour_set_pool(p_t uuid, p_key uuid, p_pool integer[]) returns void
language plpgsql security definer set search_path = public as $$
declare t public.tour_tournaments;
begin
  select * into t from public.tour_tournaments where id = p_t; perform public.tour_lead_ok(t.event_id, p_key);
  if not t.final then raise exception 'Das ist kein Finalblock.'; end if;
  update public.tour_tournaments set pool = p_pool where id = p_t;
  perform public.tour_touch(t.event_id);
end $$;

-- ===================================================================== 6. Nur App: Helfer, Vorlagen, Statistik, Logo
create or replace function public.tour_save_helper(p_event uuid, p_id uuid, p_name text, p_active boolean default true) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid := p_id;
begin
  perform public.tour_need_manager();
  if length(btrim(coalesce(p_name, ''))) < 1 then raise exception 'Bitte einen Namen eingeben.'; end if;
  if v_id is null then insert into public.tour_helpers (event_id, name) values (p_event, btrim(p_name)) returning id into v_id;
  else update public.tour_helpers set name = btrim(p_name), active = p_active, tries = 0, key = case when p_active then key else gen_random_uuid() end where id = v_id; end if;
  return v_id;
end $$;

create or replace function public.tour_save_template(p_name text, p_data jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin perform public.tour_need_manager(); delete from public.tour_templates where lower(name) = lower(btrim(p_name)); insert into public.tour_templates (name, data) values (btrim(p_name), p_data); end $$;
create or replace function public.tour_delete_template(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$ begin perform public.tour_need_manager(); delete from public.tour_templates where id = p_id; end $$;

create or replace function public.tour_save_logo(p_event uuid, p_logo text, p_dark boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.tour_need_manager();
  if p_logo is not null and (p_logo !~ '^data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$' or length(p_logo) > 400000) then raise exception 'Bitte ein kleineres Bild als PNG oder JPG verwenden.'; end if;
  update public.tour_events set logo = p_logo, logo_dark = coalesce(p_dark, false), live_v = live_v + 1 where id = p_event;
end $$;

-- Statistik über mehrere Abende. Gleiche Vor- und Nachnamen zählen als eine Person.
create or replace function public.tour_stats(p_days integer default 365) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform public.tour_need_staff();
  return (select coalesce(jsonb_agg(to_jsonb(x) order by x.wins desc, x.podium desc, x.games desc, x.name), '[]'::jsonb) from (
    select min(e.first_name || ' ' || e.last_name) as name, count(distinct r.event_id) as events, sum(r.games) as games, sum(r.wins) as won, sum(r.pts) as pts,
      count(*) filter (where r.rank = 1) as wins, count(*) filter (where r.rank <= 3) as podium
    from public.tour_results r join public.tour_entries e on e.event_id = r.event_id and e.start_no = r.start_no join public.tour_events ev on ev.id = r.event_id
    where ev.cleaned_at is null and ev.starts_at > now() - make_interval(days => p_days)
    group by lower(e.first_name), lower(e.last_name) order by 6 desc, 7 desc, 3 desc limit 300) x);
end $$;

-- ===================================================================== 7. Angepasste Funktionen aus Etappe 1
create or replace function public.tour_tournament_json(t public.tour_tournaments) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', t.id, 'category', t.category, 'level_min', t.level_min, 'level_max', t.level_max, 'mode', t.mode, 'partner', t.partner, 'play', t.play, 'max_players', t.max_players, 'starts_at', t.starts_at)
$$;

create or replace function public.tour_public(p_slug text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('slug', ev.slug, 'title', ev.title, 'description', ev.description, 'starts_at', ev.starts_at, 'ends_at', ev.ends_at,
    'status', ev.status, 'signup_until', ev.signup_until, 'signup_open', ev.signup_open, 'has_logo', ev.logo is not null, 'logo_dark', ev.logo_dark,
    'playing', exists (select 1 from public.tour_tournaments t where t.event_id = ev.id and t.play <> 'bereit'),
    'open', ev.status = 'geplant' and ev.signup_open and (ev.signup_until is null or ev.signup_until > now())
            and coalesce(ev.ends_at, ev.starts_at + interval '8 hours') > now(),
    'tournaments', coalesce((select jsonb_agg(public.tour_tournament_json(t) || jsonb_build_object(
        'free', public.tour_free(t.id), 'free_w', case when t.category = 'mixed' then public.tour_free(t.id, 'w') end,
        'free_m', case when t.category = 'mixed' then public.tour_free(t.id, 'm') end,
        'joinable', t.starts_at >= now() - interval '2 hours'         -- dieselbe Grenze wie in tour_add
          and (t.play = 'bereit' or (t.play = 'laeuft' and public.tour_round_mode((public.tour_phase_now(t.id)).mode) and t.partner = 'wechselnd')),
        'waiting', (select count(*) from public.tour_entries w where w.tournament_id = t.id and w.status = 'warteliste')) order by t.sort, t.starts_at)
      from public.tour_tournaments t where t.event_id = ev.id and not t.final), '[]'::jsonb))
  from public.tour_events ev where ev.slug = p_slug
$$;

create or replace function public.tour_card(p_id uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('token', e.token, 'start_no', e.start_no, 'code', e.code, 'first_name', e.first_name, 'last_name', e.last_name,
    'level', e.level, 'gender', e.gender, 'contact', e.contact, 'status', e.status, 'checked_in', e.checked_in_at is not null, 'away', e.away,
    'partner', (select p.first_name || ' ' || p.last_name from public.tour_entries p where p.tournament_id = e.tournament_id and p.team_no = e.team_no and p.id <> e.id limit 1),
    'wait_pos', case when e.status = 'warteliste' then (select count(*) from public.tour_entries w
       where w.tournament_id = e.tournament_id and w.status = 'warteliste' and (t.category <> 'mixed' or w.gender = e.gender)
         and (w.created_at, w.start_no) <= (e.created_at, e.start_no)) end,
    'tournament', public.tour_tournament_json(t),
    'event', jsonb_build_object('slug', ev.slug, 'title', ev.title, 'starts_at', ev.starts_at, 'ends_at', ev.ends_at, 'status', ev.status))
  from public.tour_entries e join public.tour_tournaments t on t.id = e.tournament_id join public.tour_events ev on ev.id = e.event_id
  where e.id = p_id
$$;

-- Warteliste: feste Teams rücken nur zusammen nach
create or replace function public.tour_fill(p_t uuid) returns integer
language plpgsql security definer set search_path = public as $$
declare r record; n int := 0; v_mixed boolean;
begin
  if not exists (select 1 from public.tour_tournaments t join public.tour_events e on e.id = t.event_id
                 where t.id = p_t and e.status = 'geplant' and t.starts_at > now() and t.play = 'bereit') then return 0; end if;
  select category = 'mixed' into v_mixed from public.tour_tournaments where id = p_t;
  for r in select array_agg(id) as ids, count(*) as c, count(*) filter (where gender = 'w') as w, count(*) filter (where gender = 'm') as m
           from public.tour_entries where tournament_id = p_t and status = 'warteliste' group by coalesce('t' || team_no, id::text) order by min(created_at), min(start_no) loop
    if (case when v_mixed then (r.w = 0 or public.tour_free(p_t, 'w') >= r.w) and (r.m = 0 or public.tour_free(p_t, 'm') >= r.m) else public.tour_free(p_t) >= r.c end) then
      update public.tour_entries set status = 'angemeldet' where id = any (r.ids); n := n + r.c;
    end if;
  end loop;
  return n;
end $$;

-- Teams aus einer Anmeldung bilden: Personen mit demselben "team" gehören zusammen. Passt nur einer noch rein, warten beide.
create or replace function public.tour_join(p_t uuid, p_ids uuid[], p_keys text[]) returns void
language plpgsql security definer set search_path = public as $$
declare k text; v uuid[]; v_no int;
begin
  if not exists (select 1 from public.tour_tournaments where id = p_t and partner = 'fest') then return; end if;
  for k in select distinct x from unnest(p_keys) x where nullif(x, '') is not null loop
    select array_agg(i.id) into v from unnest(p_ids, p_keys) i(id, key) join public.tour_entries e on e.id = i.id and e.tournament_id = p_t where i.key = k;
    if coalesce(cardinality(v), 0) <> 2 then continue; end if;
    select coalesce(max(team_no), 0) + 1 into v_no from public.tour_entries where tournament_id = p_t;
    update public.tour_entries set team_no = v_no, status = case when exists (select 1 from public.tour_entries where id = any (v) and status = 'warteliste') then 'warteliste' else status end where id = any (v);
  end loop;
end $$;

create or replace function public.tour_signup(p_slug text, p_people jsonb, p_contact text default null, p_consent boolean default false, p_checkin text default null)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare ev public.tour_events; t public.tour_tournaments; r public.tour_entries; p jsonb; v_group uuid := gen_random_uuid(); v_here boolean; v_ids uuid[] := '{}'; v_keys text[] := '{}';
begin
  select * into ev from public.tour_events where slug = p_slug for update;
  if ev.id is null then raise exception 'Dieses Turnier gibt es nicht.'; end if;
  v_here := coalesce(p_checkin, '') = ev.checkin_code;      -- über den QR-Code vor Ort
  if ev.status <> 'geplant' or not ev.signup_open or coalesce(ev.ends_at, ev.starts_at + interval '8 hours') <= now()
     or (ev.signup_until is not null and ev.signup_until <= now() and not v_here) then
    raise exception 'Die Anmeldung ist geschlossen.';
  end if;
  if not coalesce(p_consent, false) then raise exception 'Bitte stimme zu, dass der Name beim Turnier angezeigt wird.'; end if;
  if jsonb_typeof(p_people) is distinct from 'array' or jsonb_array_length(p_people) not between 1 and 8 then
    raise exception 'Bitte 1 bis 8 Personen eintragen.';
  end if;
  -- Schutz vor automatischen Massen-Anmeldungen. Bewusst pro Event und nicht pro Gerät: Vor Ort teilen sich alle ein WLAN.
  if (select count(*) from public.tour_entries where event_id = ev.id and source = 'link' and created_at > now() - interval '1 minute') >= 60 then
    raise exception 'Gerade melden sich sehr viele an. Bitte versuch es in einer Minute nochmal.';
  end if;
  for p in select * from jsonb_array_elements(p_people) loop
    select * into t from public.tour_tournaments where id = nullif(p ->> 'tournament_id', '')::uuid and event_id = ev.id;
    if t.final or t.play = 'fertig' or (t.play = 'laeuft' and (t.partner = 'fest' or not public.tour_round_mode((public.tour_phase_now(t.id)).mode))) then
      raise exception 'Dieses Turnier läuft schon. Bitte sprich die Turnierleitung an.';
    end if;
    r := public.tour_add(ev.id, t.id, p, 'link', null, v_group, p_contact, true);
    v_ids := v_ids || r.id; v_keys := v_keys || coalesce(p ->> 'team', '');
  end loop;
  perform public.tour_join(x, v_ids, v_keys) from (select distinct tournament_id x from public.tour_entries where id = any (v_ids)) y;
  if v_here and (now() at time zone 'Europe/Berlin')::date >= (ev.starts_at at time zone 'Europe/Berlin')::date then
    update public.tour_entries set checked_in_at = now() where id = any (v_ids) and status = 'angemeldet';
  end if;
  return (select jsonb_agg(public.tour_card(id) order by start_no) from public.tour_entries where id = any (v_ids));
end $$;

create or replace function public.tour_staff_add(p_tournament uuid, p_people jsonb, p_force boolean default false) returns integer
language plpgsql security definer set search_path = public as $$
declare v_event uuid; p jsonb; r public.tour_entries; v_ids uuid[] := '{}'; v_keys text[] := '{}';
begin
  perform public.tour_need_staff();
  select event_id into v_event from public.tour_tournaments where id = p_tournament;
  perform 1 from public.tour_events where id = v_event for update;
  if jsonb_typeof(p_people) is distinct from 'array' or jsonb_array_length(p_people) not between 1 and 200 then raise exception 'Bitte 1 bis 200 Personen eintragen.'; end if;
  for p in select * from jsonb_array_elements(p_people) loop
    r := public.tour_add(v_event, p_tournament, p, 'team', null, null, p ->> 'contact', false, p_force);
    v_ids := v_ids || r.id; v_keys := v_keys || coalesce(p ->> 'team', '');
  end loop;
  perform public.tour_join(p_tournament, v_ids, v_keys);
  return cardinality(v_ids);
end $$;

-- Namensliste bei festen Partnern: Zeile 1 und 2 sind ein Team, 3 und 4 das nächste …
create or replace function public.tour_list_teams(p_token uuid) returns void
language plpgsql security definer set search_path = public as $$
declare l public.tour_lists; r record; v_base int;
begin
  select * into l from public.tour_lists where token = p_token;
  if not exists (select 1 from public.tour_tournaments where id = l.tournament_id and partner = 'fest' and play = 'bereit') then return; end if;
  update public.tour_entries set team_no = null where list_id = l.id;
  select coalesce(max(team_no), 0) into v_base from public.tour_entries where tournament_id = l.tournament_id;
  update public.tour_entries e set team_no = v_base + x.t from (select id, (row_number() over (order by start_no) + 1) / 2 as t, count(*) over () as c, row_number() over (order by start_no) as n from public.tour_entries where list_id = l.id and status = 'angemeldet') x
  where e.id = x.id and not (x.c % 2 = 1 and x.n = x.c);
end $$;

create or replace function public.tour_overview() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform public.tour_need_staff();
  return (select coalesce(jsonb_agg((to_jsonb(ev) - 'logo') || jsonb_build_object('has_logo', ev.logo is not null, 'tournaments', coalesce((
      select jsonb_agg(to_jsonb(t) || jsonb_build_object('free', public.tour_free(t.id),
        'signed', (select count(*) from public.tour_entries e where e.tournament_id = t.id and e.status = 'angemeldet'),
        'waiting', (select count(*) from public.tour_entries e where e.tournament_id = t.id and e.status = 'warteliste'),
        'checked_in', (select count(*) from public.tour_entries e where e.tournament_id = t.id and e.status = 'angemeldet' and e.checked_in_at is not null))
        order by t.sort, t.starts_at) from public.tour_tournaments t where t.event_id = ev.id), '[]'::jsonb)) order by ev.starts_at), '[]'::jsonb)
    from public.tour_events ev);
end $$;

create or replace function public.tour_detail(p_event uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform public.tour_need_staff();
  return jsonb_build_object(
    'entries', coalesce((select jsonb_agg(to_jsonb(e) order by e.start_no) from public.tour_entries e where e.event_id = p_event), '[]'::jsonb),
    'lists', coalesce((select jsonb_agg(to_jsonb(l) order by l.created_at) from public.tour_lists l where l.event_id = p_event), '[]'::jsonb),
    'helpers', coalesce((select jsonb_agg(to_jsonb(h) - 'key' order by h.created_at) from public.tour_helpers h where h.event_id = p_event), '[]'::jsonb));
end $$;

create or replace function public.tour_save_event(p_id uuid, p_event jsonb, p_tournaments jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid := p_id; x jsonb; v_t uuid; v_keep uuid[] := '{}'; v_start timestamptz := (p_event ->> 'starts_at')::timestamptz; i int := 0; v_play text;
begin
  perform public.tour_need_manager();
  if v_start is null then raise exception 'Bitte Datum und Beginn angeben.'; end if;
  if jsonb_typeof(p_tournaments) is distinct from 'array' or jsonb_array_length(p_tournaments) not between 1 and 12 then
    raise exception 'Ein Event braucht 1 bis 12 Turniere.';
  end if;
  if exists (select 1 from jsonb_array_elements(p_tournaments) y group by (y ->> 'starts_at')::timestamptz having count(*) > 3) then
    raise exception 'Höchstens 3 Turniere können zur selben Zeit starten.';
  end if;
  if not exists (select 1 from jsonb_array_elements(p_tournaments) y where not coalesce((y ->> 'final')::boolean, false)) then
    raise exception 'Ein Finalblock braucht mindestens ein Turnier davor.';
  end if;
  if v_id is null then
    insert into public.tour_events (title, starts_at, created_by) values (btrim(p_event ->> 'title'), v_start, public.me()) returning id into v_id;
  else
    perform 1 from public.tour_events where id = v_id for update;
    if not found then raise exception 'Dieses Event gibt es nicht mehr.'; end if;
  end if;
  update public.tour_events set title = btrim(p_event ->> 'title'), description = nullif(btrim(coalesce(p_event ->> 'description', '')), ''),
    starts_at = v_start, ends_at = (p_event ->> 'ends_at')::timestamptz, signup_until = (p_event ->> 'signup_until')::timestamptz,
    signup_open = coalesce((p_event ->> 'signup_open')::boolean, true), listed = coalesce((p_event ->> 'listed')::boolean, false),
    event_id = (p_event ->> 'event_id')::uuid, updated_at = now(), live_v = live_v + 1
  where id = v_id;
  for x in select * from jsonb_array_elements(p_tournaments) loop
    i := i + 1; v_t := nullif(x ->> 'id', '')::uuid; v_play := 'bereit';
    if v_t is null then
      insert into public.tour_tournaments (event_id, starts_at) values (v_id, v_start) returning id into v_t;
    else
      select play into v_play from public.tour_tournaments where id = v_t and event_id = v_id;
      if v_play is null then raise exception 'Dieses Turnier gibt es nicht mehr. Bitte lade die Seite neu.'; end if;
    end if;
    -- Läuft das Turnier schon, bleiben Modus, Kategorie und Partner, wie sie sind
    update public.tour_tournaments set category = case when v_play = 'bereit' then x ->> 'category' else category end, level_min = (x ->> 'level_min')::numeric, level_max = (x ->> 'level_max')::numeric,
      mode = case when v_play = 'bereit' then x ->> 'mode' else mode end, partner = case when v_play = 'bereit' then coalesce(x ->> 'partner', 'wechselnd') else partner end,
      final = case when v_play = 'bereit' then coalesce((x ->> 'final')::boolean, false) else final end,
      max_players = (x ->> 'max_players')::int, courts = (x ->> 'courts')::int, starts_at = coalesce((x ->> 'starts_at')::timestamptz, v_start), sort = i where id = v_t;
    v_keep := v_keep || v_t;
  end loop;
  if exists (select 1 from public.tour_tournaments t join public.tour_entries e on e.tournament_id = t.id
             where t.event_id = v_id and t.id <> all (v_keep) and e.status <> 'abgemeldet') then
    raise exception 'Ein Turnier mit Anmeldungen kann nicht entfernt werden. Verschiebe die Spieler zuerst.';
  end if;
  delete from public.tour_tournaments where event_id = v_id and id <> all (v_keep);
  perform public.tour_fill(t) from unnest(v_keep) t;       -- mehr Plätze → Warteliste rückt nach
  return v_id;
end $$;

-- Aufräumen: nach 30 Tagen auch das Protokoll und die Helfer-Zugänge
create or replace function public.tour_cleanup() returns void
language plpgsql security definer set search_path = public as $$
begin
  update public.tour_entries e set contact = null from public.tour_events ev
  where ev.id = e.event_id and e.contact is not null and coalesce(ev.ends_at, ev.starts_at) < now() - interval '30 days';
  delete from public.tour_log l using public.tour_events ev where ev.id = l.event_id and coalesce(ev.ends_at, ev.starts_at) < now() - interval '30 days';
  delete from public.tour_helpers h using public.tour_events ev where ev.id = h.event_id and coalesce(ev.ends_at, ev.starts_at) < now() - interval '30 days';
  update public.tour_entries e set first_name = 'Spieler', last_name = e.start_no::text, contact = null from public.tour_events ev
  where ev.id = e.event_id and ev.cleaned_at is null and coalesce(ev.ends_at, ev.starts_at) < now() - interval '2 years';
  update public.tour_events set cleaned_at = now()
  where cleaned_at is null and coalesce(ends_at, starts_at) < now() - interval '2 years';
end $$;

-- ===================================================================== 8. Wer darf welche Funktion aufrufen
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname like 'tour\_%' loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;

-- Gäste: Anmeldung (wie in Etappe 1)
grant execute on function
  public.tour_public(text), public.tour_upcoming(), public.tour_signup(text, jsonb, text, boolean, text), public.tour_me(uuid[]),
  public.tour_edit(uuid, text, text, text, text), public.tour_cancel(uuid), public.tour_checkin(uuid, text), public.tour_login(text, integer, text),
  public.tour_list_get(uuid), public.tour_list_save(uuid, integer, jsonb, boolean), public.tour_list_teams(uuid)
to anon, authenticated;
-- Gäste: Spielbetrieb. Schreiben geht nur mit dem eigenen Token und nur im eigenen Spiel.
grant execute on function
  public.tour_live(text, bigint), public.tour_logo(text), public.tour_report(uuid, uuid, integer, integer, jsonb), public.tour_confirm(uuid, uuid, boolean),
  public.tour_away(uuid, boolean), public.tour_helper_login(uuid, text)
to anon, authenticated;
-- Turnierleitung: Helfer haben kein Login, deshalb auch anon. Jede Funktion prüft zuerst tour_lead_ok().
grant execute on function
  public.tour_lead(uuid, uuid, bigint), public.tour_start(uuid, uuid, integer, text, jsonb, jsonb, integer, uuid[], jsonb), public.tour_add_ko(uuid, uuid, jsonb),
  public.tour_next_round(uuid, uuid, integer, jsonb, boolean), public.tour_undo(uuid, uuid), public.tour_set_score(uuid, uuid, integer, integer, jsonb),
  public.tour_swap(uuid, uuid, integer, integer), public.tour_move_match(uuid, uuid, uuid, boolean), public.tour_set_courts(uuid, uuid, uuid[]),
  public.tour_clock(uuid, uuid, text, numeric), public.tour_announce(uuid, uuid, text), public.tour_finish(uuid, uuid, jsonb), public.tour_reopen(uuid, uuid),
  public.tour_lead_entry(uuid, uuid, integer, jsonb), public.tour_checkin_all(uuid, uuid), public.tour_lead_add(uuid, uuid, jsonb),
  public.tour_set_teams(uuid, uuid, jsonb), public.tour_set_pool(uuid, uuid, integer[])
to anon, authenticated;
-- Nur App: jede Funktion prüft Mitarbeiter bzw. Manager
grant execute on function
  public.tour_overview(), public.tour_detail(uuid), public.tour_save_event(uuid, jsonb, jsonb), public.tour_set_status(uuid, text),
  public.tour_delete_event(uuid), public.tour_staff_add(uuid, jsonb, boolean), public.tour_update_entry(uuid, jsonb),
  public.tour_save_list(uuid, uuid, text, integer, boolean), public.tour_save_court(uuid, text, text, boolean), public.tour_delete_court(uuid),
  public.tour_save_helper(uuid, uuid, text, boolean), public.tour_save_template(text, jsonb), public.tour_delete_template(uuid),
  public.tour_save_logo(uuid, text, boolean), public.tour_stats(integer)
to authenticated;
