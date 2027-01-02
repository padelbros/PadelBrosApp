-- Turniere, Etappe 1: Anlegen, Anmeldung per Link/QR-Code, Warteliste, Check-in.
-- Tournaments, stage 1: create, sign-up by link/QR code, waiting list, check-in.
--
-- How access works (please keep it that way):
--   * Tournament guests are NOT players of the app. They live in tour_entries and never in "players".
--   * Guests have no login. They call a handful of functions with the anon key (section 5). They have
--     no rights on any table. What identifies them is a random token on their phone.
--   * Staff may READ the tour_ tables (RLS: is_staff). All WRITES go through functions (section 6),
--     which check the role: managers/admins create and edit, staff run the check-in.
--   * New functions are callable by everybody by default in this project. Section 7 takes that away from
--     every tour_ function and then hands out exactly what is needed. A new tour_ function in a later
--     migration needs the same treatment.
-- Only adds things; safe to run twice.

-- ===================================================================== 1. Tabellen
create table if not exists public.tour_courts (
  id     uuid primary key default gen_random_uuid(),
  name   text not null check (length(btrim(name)) between 1 and 40),
  kind   text not null default 'double' check (kind in ('double', 'single')),
  active boolean not null default true,
  sort   integer not null default 0
);

create table if not exists public.tour_events (
  id           uuid primary key default gen_random_uuid(),
  slug         text not null unique default substr(replace(gen_random_uuid()::text, '-', ''), 1, 10),   -- im Anmelde-Link
  checkin_code text not null default substr(replace(gen_random_uuid()::text, '-', ''), 1, 10),          -- nur im QR-Code vor Ort
  title        text not null check (length(btrim(title)) between 1 and 120),
  description  text check (description is null or length(description) <= 2000),
  starts_at    timestamptz not null,
  ends_at      timestamptz,
  status       text not null default 'geplant' check (status in ('geplant', 'beendet', 'abgesagt')),
  signup_open  boolean not null default true,
  signup_until timestamptz,
  listed       boolean not null default false,                 -- auf der Startseite der Gästeseite zeigen
  event_id     uuid references public.events(id) on delete set null,   -- optional: Event mit Aufgabenboard
  created_by   uuid references public.players(id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  cleaned_at   timestamptz,                                    -- Namen gelöscht am (siehe tour_cleanup)
  check (ends_at is null or ends_at > starts_at)
);
create index if not exists tour_events_start_idx on public.tour_events (starts_at);

create table if not exists public.tour_tournaments (
  id          uuid primary key default gen_random_uuid(),
  event_id    uuid not null references public.tour_events(id) on delete cascade,
  category    text not null default 'offen' check (category in ('damen', 'herren', 'mixed', 'offen')),
  level_min   numeric(4,2) check (level_min between 0 and 7),   -- Playtomic-Level, einschließlich
  level_max   numeric(4,2) check (level_max between 0 and 7),   -- ausschließlich
  mode        text not null default 'americano'
              check (mode in ('americano', 'mexicano', 'king', 'gruppen_ko', 'ko', 'champions', 'jeder')),
  max_players integer not null default 24 check (max_players between 4 and 200),
  courts      integer check (courts between 1 and 40),          -- Doppelfelder, für die Zeit-Prognose
  starts_at   timestamptz not null,
  sort        integer not null default 0,
  check (level_min is null or level_max is null or level_min < level_max),
  check (category <> 'mixed' or max_players % 2 = 0)
);
create index if not exists tour_tournaments_event_idx on public.tour_tournaments (event_id);

-- Listen-Link: eine Firma/Gruppe füllt ihre Namensliste selbst aus. Die Plätze sind für sie reserviert.
create table if not exists public.tour_lists (
  id            uuid primary key default gen_random_uuid(),
  event_id      uuid not null references public.tour_events(id) on delete cascade,
  tournament_id uuid not null references public.tour_tournaments(id) on delete cascade,
  name          text not null check (length(btrim(name)) between 1 and 80),
  token         uuid not null unique default gen_random_uuid(),
  places        integer not null check (places between 1 and 200),
  locked        boolean not null default false,                  -- geschlossen: freie Plätze gehen zurück
  version       integer not null default 0,
  created_at    timestamptz not null default now()
);
create index if not exists tour_lists_event_idx on public.tour_lists (event_id);

create table if not exists public.tour_entries (
  id            uuid primary key default gen_random_uuid(),
  event_id      uuid not null references public.tour_events(id) on delete cascade,
  tournament_id uuid not null references public.tour_tournaments(id) on delete cascade,
  start_no      integer not null,
  first_name    text not null check (length(first_name) between 1 and 40),
  last_name     text not null check (length(last_name) between 1 and 40),
  level         numeric(4,2) check (level between 0 and 7),
  gender        text check (gender in ('w', 'm')),
  contact       text check (contact is null or length(contact) <= 120),   -- freiwillig, nach 30 Tagen gelöscht
  status        text not null default 'angemeldet' check (status in ('angemeldet', 'warteliste', 'abgemeldet')),
  source        text not null default 'link' check (source in ('link', 'liste', 'team')),
  list_id       uuid references public.tour_lists(id) on delete set null,
  group_id      uuid,                                            -- gemeinsam angemeldet
  token         uuid not null unique default gen_random_uuid(),  -- persönlicher Link
  code          text not null default lpad((('x' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 7))::bit(28)::int % 10000)::text, 4, '0'),
  code_tries    integer not null default 0,
  checked_in_at timestamptz,
  paid          boolean not null default false,
  consent_at    timestamptz,
  created_at    timestamptz not null default clock_timestamp(),
  unique (event_id, start_no)
);
create index if not exists tour_entries_tournament_idx on public.tour_entries (tournament_id, status);
create index if not exists tour_entries_list_idx on public.tour_entries (list_id);

-- Felder: Stand Dezember 2026. Neue Felder trägt ein Admin in der App ein.
insert into public.tour_courts (name, kind, sort)
select * from (values ('Feld 1', 'double', 1), ('Feld 2', 'double', 2), ('Feld 3', 'double', 3), ('Feld 4', 'double', 4),
  ('Feld 5', 'double', 5), ('Feld 6', 'double', 6), ('Einzelfeld 1', 'single', 7), ('Einzelfeld 2', 'single', 8)) v(name, kind, sort)
where not exists (select 1 from public.tour_courts);

-- ===================================================================== 2. Zugriff auf die Tabellen: nur lesen, nur Mitarbeiter
do $$
declare t text;
begin
  foreach t in array array['tour_courts', 'tour_events', 'tour_tournaments', 'tour_lists', 'tour_entries'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('grant all on public.%I to service_role', t);
    execute format('drop policy if exists "tour_read" on public.%I', t);
    execute format('create policy "tour_read" on public.%I for select to authenticated using (public.is_staff())', t);
  end loop;
end $$;

-- ===================================================================== 3. Hilfsfunktionen (intern)
create or replace function public.tour_need_staff() returns void
language plpgsql stable security definer set search_path = public as $$
begin if not public.is_staff() then raise exception 'Nur für Mitarbeiter.'; end if; end $$;

create or replace function public.tour_need_manager() returns void
language plpgsql stable security definer set search_path = public as $$
begin if not public.is_manager() then raise exception 'Nur Manager und Admins dürfen Turniere bearbeiten.'; end if; end $$;

-- Freie Plätze. Bei Mixed zählt jede Hälfte für sich. Offene Listen belegen ihre reservierten Plätze.
create or replace function public.tour_free(p_t uuid, p_gender text default null) returns integer
language plpgsql stable security definer set search_path = public as $$
declare t public.tour_tournaments; v_cap int; v_used int;
begin
  select * into t from public.tour_tournaments where id = p_t;
  if t.id is null then return 0; end if;
  if t.category = 'mixed' and p_gender is null then
    return public.tour_free(p_t, 'w') + public.tour_free(p_t, 'm');
  end if;
  v_cap := case when t.category = 'mixed' then t.max_players / 2 else t.max_players end;
  select count(*) into v_used from public.tour_entries e
    left join public.tour_lists l on l.id = e.list_id and not l.locked
    where e.tournament_id = p_t and e.status = 'angemeldet' and l.id is null
      and (t.category <> 'mixed' or e.gender = p_gender);
  v_used := v_used + coalesce((select sum(case when t.category = 'mixed' then l.places / 2 else l.places end)
    from public.tour_lists l where l.tournament_id = p_t and not l.locked), 0);
  return greatest(0, v_cap - v_used);
end $$;

-- Warteliste nachrücken lassen, solange das Event noch nicht begonnen hat (danach entscheidet die Turnierleitung).
create or replace function public.tour_fill(p_t uuid) returns integer
language plpgsql security definer set search_path = public as $$
declare r record; n int := 0;
begin
  if not exists (select 1 from public.tour_tournaments t join public.tour_events e on e.id = t.event_id
                 where t.id = p_t and e.status = 'geplant' and t.starts_at > now()) then return 0; end if;
  for r in select id, gender from public.tour_entries where tournament_id = p_t and status = 'warteliste' order by created_at, start_no loop
    if public.tour_free(p_t, r.gender) > 0 then
      update public.tour_entries set status = 'angemeldet' where id = r.id; n := n + 1;
    end if;
  end loop;
  return n;
end $$;

create or replace function public.tour_clean_name(p text) returns text
language plpgsql immutable set search_path = public as $$
declare v text := btrim(regexp_replace(coalesce(p, ''), '\s+', ' ', 'g'));
begin
  if length(v) < 1 then raise exception 'Bitte Vor- und Nachnamen angeben.'; end if;
  if length(v) > 40 then raise exception 'Der Name ist zu lang (höchstens 40 Zeichen).'; end if;
  if v ~ '[<>{}@/\\]' or v ~* 'www\.' then raise exception 'Bitte nur den Namen eintragen, ohne Sonderzeichen oder Links.'; end if;
  return v;
end $$;

create or replace function public.tour_clean_level(p text) returns numeric
language plpgsql immutable set search_path = public as $$
declare v text := replace(btrim(coalesce(p, '')), ',', '.');
begin
  if v = '' then return null; end if;
  if v !~ '^\d(\.\d{1,2})?$' or v::numeric > 7 then raise exception 'Das Level muss zwischen 0 und 7 liegen, zum Beispiel 2,4.'; end if;
  return v::numeric;
end $$;

create or replace function public.tour_clean_contact(p text) returns text
language plpgsql immutable set search_path = public as $$
declare v text := btrim(regexp_replace(coalesce(p, ''), '\s+', ' ', 'g'));
begin
  if v = '' then return null; end if;
  if length(v) > 120 then raise exception 'Der Kontakt ist zu lang.'; end if;
  return v;
end $$;

create or replace function public.tour_gender_for(p_category text, p_gender text) returns text
language plpgsql immutable set search_path = public as $$
declare v text := nullif(p_gender, '');
begin
  if v is not null and v not in ('w', 'm') then raise exception 'Unbekannte Angabe.'; end if;
  if p_category = 'damen' then
    if v = 'm' then raise exception 'Dieses Turnier ist nur für Damen.'; end if; return 'w';
  elsif p_category = 'herren' then
    if v = 'w' then raise exception 'Dieses Turnier ist nur für Herren.'; end if; return 'm';
  elsif p_category = 'mixed' and v is null then
    raise exception 'Beim Mixed bitte angeben, ob du als Frau oder als Mann spielst.';
  end if;
  return v;
end $$;

-- Eine Person eintragen. Der Aufrufer hat das Event vorher mit "for update" gesperrt,
-- damit Startnummern und freie Plätze auch bei gleichzeitigen Anmeldungen stimmen.
create or replace function public.tour_add(p_event uuid, p_t uuid, p_person jsonb, p_source text, p_list uuid default null,
  p_group uuid default null, p_contact text default null, p_consent boolean default false, p_force boolean default false)
returns public.tour_entries
language plpgsql security definer set search_path = public as $$
declare t public.tour_tournaments; r public.tour_entries; v_first text; v_last text; v_level numeric; v_gender text; v_status text;
begin
  select * into t from public.tour_tournaments where id = p_t and event_id = p_event;
  if t.id is null then raise exception 'Dieses Turnier gibt es nicht mehr. Bitte lade die Seite neu.'; end if;
  if p_source = 'link' and t.starts_at < now() - interval '2 hours' then raise exception 'Dieses Turnier läuft schon. Bitte sprich die Turnierleitung an.'; end if;
  v_first := public.tour_clean_name(p_person ->> 'first_name');
  v_last := public.tour_clean_name(p_person ->> 'last_name');
  v_level := public.tour_clean_level(p_person ->> 'level');
  if p_source = 'link' and v_level is null and (t.level_min is not null or t.level_max is not null) then
    raise exception 'Bitte das Playtomic-Level angeben.';
  end if;
  v_gender := public.tour_gender_for(t.category, p_person ->> 'gender');
  if exists (select 1 from public.tour_entries where tournament_id = t.id and status <> 'abgemeldet'
             and lower(first_name) = lower(v_first) and lower(last_name) = lower(v_last)) then
    raise exception '% % ist für dieses Turnier schon eingetragen.', v_first, v_last;
  end if;
  if p_force or p_source = 'liste' or public.tour_free(t.id, v_gender) > 0 then v_status := 'angemeldet';
  else
    v_status := 'warteliste';
    if p_source = 'link' and (select count(*) from public.tour_entries where tournament_id = t.id and status = 'warteliste') >= 100 then
      raise exception 'Das Turnier und die Warteliste sind voll.';
    end if;
  end if;
  insert into public.tour_entries (event_id, tournament_id, start_no, first_name, last_name, level, gender, contact, status, source, list_id, group_id, consent_at)
  values (p_event, t.id, coalesce((select max(start_no) from public.tour_entries where event_id = p_event), 0) + 1,
    v_first, v_last, v_level, v_gender, public.tour_clean_contact(p_contact), v_status, p_source, p_list, p_group, case when p_consent then now() end)
  returning * into r;
  return r;
end $$;

create or replace function public.tour_tournament_json(t public.tour_tournaments) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', t.id, 'category', t.category, 'level_min', t.level_min, 'level_max', t.level_max,
    'mode', t.mode, 'max_players', t.max_players, 'starts_at', t.starts_at)
$$;

-- Was ein Gast über seine eigene Anmeldung sieht
create or replace function public.tour_card(p_id uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('token', e.token, 'start_no', e.start_no, 'code', e.code, 'first_name', e.first_name, 'last_name', e.last_name,
    'level', e.level, 'gender', e.gender, 'contact', e.contact, 'status', e.status, 'checked_in', e.checked_in_at is not null,
    'wait_pos', case when e.status = 'warteliste' then (select count(*) from public.tour_entries w
       where w.tournament_id = e.tournament_id and w.status = 'warteliste' and (t.category <> 'mixed' or w.gender = e.gender)
         and (w.created_at, w.start_no) <= (e.created_at, e.start_no)) end,
    'tournament', public.tour_tournament_json(t),
    'event', jsonb_build_object('slug', ev.slug, 'title', ev.title, 'starts_at', ev.starts_at, 'ends_at', ev.ends_at, 'status', ev.status))
  from public.tour_entries e join public.tour_tournaments t on t.id = e.tournament_id join public.tour_events ev on ev.id = e.event_id
  where e.id = p_id
$$;

create or replace function public.tour_list_json(p_id uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('name', l.name, 'places', l.places, 'version', l.version,
    'open', not l.locked and ev.status = 'geplant' and coalesce(ev.signup_until, t.starts_at) > now(),
    'until', coalesce(ev.signup_until, t.starts_at),
    'tournament', public.tour_tournament_json(t),
    'event', jsonb_build_object('title', ev.title, 'description', ev.description, 'starts_at', ev.starts_at, 'status', ev.status),
    'people', coalesce((select jsonb_agg(jsonb_build_object('id', e.id, 'first_name', e.first_name, 'last_name', e.last_name, 'level', e.level,
       'gender', e.gender, 'start_no', e.start_no, 'checked_in', e.checked_in_at is not null) order by e.start_no)
       from public.tour_entries e where e.list_id = l.id and e.status = 'angemeldet'), '[]'::jsonb))
  from public.tour_lists l join public.tour_tournaments t on t.id = l.tournament_id join public.tour_events ev on ev.id = l.event_id
  where l.id = p_id
$$;

-- ===================================================================== 4. Datenschutz: Aufräumen
-- 30 Tage nach dem Event: Kontaktdaten weg. Nach 2 Jahren: Namen weg, Startnummern und Zahlen bleiben.
create or replace function public.tour_cleanup() returns void
language plpgsql security definer set search_path = public as $$
begin
  update public.tour_entries e set contact = null from public.tour_events ev
  where ev.id = e.event_id and e.contact is not null and coalesce(ev.ends_at, ev.starts_at) < now() - interval '30 days';
  update public.tour_entries e set first_name = 'Spieler', last_name = e.start_no::text, contact = null from public.tour_events ev
  where ev.id = e.event_id and ev.cleaned_at is null and coalesce(ev.ends_at, ev.starts_at) < now() - interval '2 years';
  update public.tour_events set cleaned_at = now()
  where cleaned_at is null and coalesce(ends_at, starts_at) < now() - interval '2 years';
end $$;

-- ===================================================================== 5. Funktionen für Gäste (ohne Login)
-- Seite hinter dem Anmelde-Link: nur Zahlen, keine Namen
create or replace function public.tour_public(p_slug text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('slug', ev.slug, 'title', ev.title, 'description', ev.description, 'starts_at', ev.starts_at, 'ends_at', ev.ends_at,
    'status', ev.status, 'signup_until', ev.signup_until, 'signup_open', ev.signup_open,
    'open', ev.status = 'geplant' and ev.signup_open and (ev.signup_until is null or ev.signup_until > now())
            and coalesce(ev.ends_at, ev.starts_at + interval '8 hours') > now(),
    'tournaments', coalesce((select jsonb_agg(public.tour_tournament_json(t) || jsonb_build_object(
        'free', public.tour_free(t.id), 'free_w', case when t.category = 'mixed' then public.tour_free(t.id, 'w') end,
        'free_m', case when t.category = 'mixed' then public.tour_free(t.id, 'm') end,
        'waiting', (select count(*) from public.tour_entries w where w.tournament_id = t.id and w.status = 'warteliste')) order by t.sort, t.starts_at)
      from public.tour_tournaments t where t.event_id = ev.id), '[]'::jsonb))
  from public.tour_events ev where ev.slug = p_slug
$$;

create or replace function public.tour_upcoming() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('slug', slug, 'title', title, 'starts_at', starts_at) order by starts_at), '[]'::jsonb)
  from (select slug, title, starts_at from public.tour_events where listed and status = 'geplant'
        and coalesce(ends_at, starts_at + interval '8 hours') > now() order by starts_at limit 20) x
$$;

create or replace function public.tour_signup(p_slug text, p_people jsonb, p_contact text default null, p_consent boolean default false, p_checkin text default null)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare ev public.tour_events; r public.tour_entries; p jsonb; v_group uuid := gen_random_uuid(); v_here boolean; v_out jsonb := '[]'::jsonb;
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
    r := public.tour_add(ev.id, nullif(p ->> 'tournament_id', '')::uuid, p, 'link', null, v_group, p_contact, true);
    if v_here and r.status = 'angemeldet' and (now() at time zone 'Europe/Berlin')::date >= (ev.starts_at at time zone 'Europe/Berlin')::date then
      update public.tour_entries set checked_in_at = now() where id = r.id;
    end if;
    v_out := v_out || jsonb_build_array(public.tour_card(r.id));
  end loop;
  return v_out;
end $$;

create or replace function public.tour_me(p_tokens uuid[]) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(public.tour_card(id) order by created_at, start_no), '[]'::jsonb)
  from (select id, created_at, start_no from public.tour_entries where token = any (p_tokens[1:40])) x
$$;

create or replace function public.tour_edit(p_token uuid, p_first text, p_last text, p_level text, p_contact text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare e public.tour_entries; v_first text := public.tour_clean_name(p_first); v_last text := public.tour_clean_name(p_last);
begin
  select x.* into e from public.tour_entries x join public.tour_events ev on ev.id = x.event_id
  where x.token = p_token and x.status <> 'abgemeldet' and ev.status = 'geplant' and ev.starts_at > now() for update of x;
  if e.id is null then raise exception 'Die Angaben lassen sich nicht mehr ändern. Bitte sprich die Turnierleitung an.'; end if;
  if exists (select 1 from public.tour_entries where tournament_id = e.tournament_id and id <> e.id and status <> 'abgemeldet'
             and lower(first_name) = lower(v_first) and lower(last_name) = lower(v_last)) then
    raise exception '% % ist für dieses Turnier schon eingetragen.', v_first, v_last;
  end if;
  update public.tour_entries set first_name = v_first, last_name = v_last,
    level = coalesce(public.tour_clean_level(p_level), level), contact = public.tour_clean_contact(p_contact) where id = e.id;
  return public.tour_card(e.id);
end $$;

create or replace function public.tour_cancel(p_token uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare e public.tour_entries;
begin
  perform 1 from public.tour_events ev join public.tour_entries x on x.event_id = ev.id where x.token = p_token for update of ev;
  select x.* into e from public.tour_entries x join public.tour_events ev on ev.id = x.event_id where x.token = p_token and ev.status = 'geplant';
  if e.id is null then raise exception 'Diese Anmeldung gibt es nicht mehr.'; end if;
  if e.status <> 'abgemeldet' then
    update public.tour_entries set status = 'abgemeldet', checked_in_at = null where id = e.id;
    perform public.tour_fill(e.tournament_id);
  end if;
  return public.tour_card(e.id);
end $$;

-- "Ich bin da": braucht den Code aus dem QR-Aushang in der Halle
create or replace function public.tour_checkin(p_token uuid, p_code text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare e public.tour_entries; ev public.tour_events;
begin
  select * into e from public.tour_entries where token = p_token for update;
  select * into ev from public.tour_events where id = e.event_id;
  if e.id is null or ev.status <> 'geplant' then raise exception 'Diese Anmeldung gibt es nicht mehr.'; end if;
  if coalesce(p_code, '') <> ev.checkin_code then raise exception 'Bitte scanne den QR-Code in der Halle.'; end if;
  if (now() at time zone 'Europe/Berlin')::date < (ev.starts_at at time zone 'Europe/Berlin')::date then
    raise exception 'Der Check-in öffnet am Turniertag.';
  end if;
  if e.status = 'warteliste' then raise exception 'Du stehst noch auf der Warteliste. Bitte sprich die Turnierleitung an.'; end if;
  if e.status = 'abgemeldet' then raise exception 'Du bist abgemeldet. Bitte sprich die Turnierleitung an.'; end if;
  update public.tour_entries set checked_in_at = coalesce(checked_in_at, now()) where id = e.id;
  return public.tour_card(e.id);
end $$;

-- Auf einem anderen Handy: Startnummer + 4-stelliger Code. Nach 5 Fehlversuchen gesperrt, bis die Turnierleitung entsperrt.
-- Gibt bei falschem Code bewusst nur "ok: false" zurück (eine Exception würde den Zähler zurückrollen).
create or replace function public.tour_login(p_slug text, p_no integer, p_code text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare e public.tour_entries;
begin
  select x.* into e from public.tour_entries x join public.tour_events ev on ev.id = x.event_id
  where ev.slug = p_slug and x.start_no = p_no for update of x;
  if e.id is null then return jsonb_build_object('ok', false, 'locked', false); end if;
  if e.code_tries >= 5 then return jsonb_build_object('ok', false, 'locked', true); end if;
  if e.code <> btrim(coalesce(p_code, '')) then
    update public.tour_entries set code_tries = code_tries + 1 where id = e.id;
    return jsonb_build_object('ok', false, 'locked', e.code_tries + 1 >= 5);
  end if;
  update public.tour_entries set code_tries = 0 where id = e.id;
  return jsonb_build_object('ok', true, 'entry', public.tour_card(e.id));
end $$;

create or replace function public.tour_list_get(p_token uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select public.tour_list_json(id) from public.tour_lists where token = p_token
$$;

-- Die ganze Liste speichern: neue Zeilen kommen dazu, geänderte werden geändert, fehlende werden entfernt.
create or replace function public.tour_list_save(p_token uuid, p_version integer, p_people jsonb, p_consent boolean default false) returns jsonb
language plpgsql security definer set search_path = public as $$
declare l public.tour_lists; t public.tour_tournaments; e public.tour_entries; p jsonb; v_keep uuid[] := '{}'; v_first text; v_last text; v_g text;
begin
  perform 1 from public.tour_events ev join public.tour_lists x on x.event_id = ev.id where x.token = p_token for update of ev;
  select * into l from public.tour_lists where token = p_token for update;
  if l.id is null then raise exception 'Diese Liste gibt es nicht mehr.'; end if;
  if not (public.tour_list_json(l.id) ->> 'open')::boolean then raise exception 'Die Liste ist geschlossen. Bitte melde dich bei PadelBros.'; end if;
  if l.version is distinct from p_version then raise exception 'Jemand anderes hat die Liste inzwischen geändert. Bitte lade die Seite neu.'; end if;
  if not coalesce(p_consent, false) then raise exception 'Bitte bestätige, dass alle Personen einverstanden sind.'; end if;
  if jsonb_typeof(p_people) is distinct from 'array' then raise exception 'Die Liste ist leer.'; end if;
  if jsonb_array_length(p_people) > l.places then raise exception 'Auf dieser Liste sind nur % Plätze frei.', l.places; end if;
  select * into t from public.tour_tournaments where id = l.tournament_id;
  if t.category = 'mixed' and exists (select 1 from jsonb_array_elements(p_people) x group by x ->> 'gender' having count(*) > l.places / 2) then
    raise exception 'Beim Mixed sind es höchstens % Frauen und % Männer.', l.places / 2, l.places / 2;
  end if;
  select coalesce(array_agg((x ->> 'id')::uuid), '{}') into v_keep from jsonb_array_elements(p_people) x where nullif(x ->> 'id', '') is not null;
  if exists (select 1 from public.tour_entries where list_id = l.id and status = 'angemeldet' and checked_in_at is not null and id <> all (v_keep)) then
    raise exception 'Wer schon eingecheckt ist, kann nicht mehr von der Liste genommen werden.';
  end if;
  delete from public.tour_entries where list_id = l.id and id <> all (v_keep);
  for p in select * from jsonb_array_elements(p_people) loop
    if nullif(p ->> 'id', '') is null then
      perform public.tour_add(l.event_id, l.tournament_id, p, 'liste', l.id, l.id, null, true);
    else
      select * into e from public.tour_entries where id = (p ->> 'id')::uuid and list_id = l.id;
      if e.id is null then raise exception 'Jemand anderes hat die Liste inzwischen geändert. Bitte lade die Seite neu.'; end if;
      v_first := public.tour_clean_name(p ->> 'first_name'); v_last := public.tour_clean_name(p ->> 'last_name');
      v_g := public.tour_gender_for(t.category, p ->> 'gender');
      update public.tour_entries set first_name = v_first, last_name = v_last, level = public.tour_clean_level(p ->> 'level'), gender = v_g where id = e.id;
    end if;
  end loop;
  update public.tour_lists set version = version + 1 where id = l.id;
  return public.tour_list_json(l.id);
end $$;

-- ===================================================================== 6. Funktionen für die App
-- Übersicht für die drei Listen "Kommende", "Läuft gerade", "Vergangene"
create or replace function public.tour_overview() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform public.tour_need_staff();
  return (select coalesce(jsonb_agg(to_jsonb(ev) || jsonb_build_object('tournaments', coalesce((
      select jsonb_agg(to_jsonb(t) || jsonb_build_object('free', public.tour_free(t.id),
        'signed', (select count(*) from public.tour_entries e where e.tournament_id = t.id and e.status = 'angemeldet'),
        'waiting', (select count(*) from public.tour_entries e where e.tournament_id = t.id and e.status = 'warteliste'),
        'checked_in', (select count(*) from public.tour_entries e where e.tournament_id = t.id and e.status = 'angemeldet' and e.checked_in_at is not null))
        order by t.sort, t.starts_at) from public.tour_tournaments t where t.event_id = ev.id), '[]'::jsonb)) order by ev.starts_at), '[]'::jsonb)
    from public.tour_events ev);
end $$;

-- Alles zu einem Event für die Teilnehmer-Ansicht
create or replace function public.tour_detail(p_event uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform public.tour_need_staff();
  return jsonb_build_object(
    'entries', coalesce((select jsonb_agg(to_jsonb(e) order by e.start_no) from public.tour_entries e where e.event_id = p_event), '[]'::jsonb),
    'lists', coalesce((select jsonb_agg(to_jsonb(l) order by l.created_at) from public.tour_lists l where l.event_id = p_event), '[]'::jsonb));
end $$;

create or replace function public.tour_save_event(p_id uuid, p_event jsonb, p_tournaments jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid := p_id; x jsonb; v_t uuid; v_keep uuid[] := '{}'; v_start timestamptz := (p_event ->> 'starts_at')::timestamptz; i int := 0;
begin
  perform public.tour_need_manager();
  if v_start is null then raise exception 'Bitte Datum und Beginn angeben.'; end if;
  if jsonb_typeof(p_tournaments) is distinct from 'array' or jsonb_array_length(p_tournaments) not between 1 and 12 then
    raise exception 'Ein Event braucht 1 bis 12 Turniere.';
  end if;
  if exists (select 1 from jsonb_array_elements(p_tournaments) y group by (y ->> 'starts_at')::timestamptz having count(*) > 3) then
    raise exception 'Höchstens 3 Turniere können zur selben Zeit starten.';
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
    event_id = (p_event ->> 'event_id')::uuid, updated_at = now()
  where id = v_id;
  for x in select * from jsonb_array_elements(p_tournaments) loop
    i := i + 1; v_t := nullif(x ->> 'id', '')::uuid;
    if v_t is null then
      insert into public.tour_tournaments (event_id, starts_at) values (v_id, v_start) returning id into v_t;
    elsif not exists (select 1 from public.tour_tournaments where id = v_t and event_id = v_id) then
      raise exception 'Dieses Turnier gibt es nicht mehr. Bitte lade die Seite neu.';
    end if;
    update public.tour_tournaments set category = x ->> 'category', level_min = (x ->> 'level_min')::numeric, level_max = (x ->> 'level_max')::numeric,
      mode = x ->> 'mode', max_players = (x ->> 'max_players')::int, courts = (x ->> 'courts')::int,
      starts_at = coalesce((x ->> 'starts_at')::timestamptz, v_start), sort = i where id = v_t;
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

create or replace function public.tour_set_status(p_event uuid, p_status text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.tour_need_manager();
  update public.tour_events set status = p_status, updated_at = now() where id = p_event;
end $$;

create or replace function public.tour_delete_event(p_event uuid) returns void
language plpgsql security definer set search_path = public as $$
begin perform public.tour_need_manager(); delete from public.tour_events where id = p_event; end $$;

create or replace function public.tour_staff_add(p_tournament uuid, p_people jsonb, p_force boolean default false) returns integer
language plpgsql security definer set search_path = public as $$
declare v_event uuid; p jsonb; n int := 0;
begin
  perform public.tour_need_staff();
  select event_id into v_event from public.tour_tournaments where id = p_tournament;
  perform 1 from public.tour_events where id = v_event for update;
  if jsonb_typeof(p_people) is distinct from 'array' or jsonb_array_length(p_people) not between 1 and 200 then raise exception 'Bitte 1 bis 200 Personen eintragen.'; end if;
  for p in select * from jsonb_array_elements(p_people) loop
    perform public.tour_add(v_event, p_tournament, p, 'team', null, null, p ->> 'contact', false, p_force); n := n + 1;
  end loop;
  return n;
end $$;

-- Einen Eintrag ändern. Es zählt nur, was in p_patch steht.
create or replace function public.tour_update_entry(p_id uuid, p_patch jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare e public.tour_entries; t public.tour_tournaments; v_old uuid; v_status text;
begin
  perform public.tour_need_staff();
  perform 1 from public.tour_events ev join public.tour_entries x on x.event_id = ev.id where x.id = p_id for update of ev;
  select * into e from public.tour_entries where id = p_id;
  if e.id is null then raise exception 'Diesen Eintrag gibt es nicht mehr.'; end if;
  v_old := e.tournament_id; v_status := e.status;
  if p_patch ? 'tournament_id' and (p_patch ->> 'tournament_id')::uuid <> e.tournament_id then
    e.tournament_id := (p_patch ->> 'tournament_id')::uuid; e.list_id := null;
  end if;
  select * into t from public.tour_tournaments where id = e.tournament_id and event_id = e.event_id;
  if t.id is null then raise exception 'Dieses Turnier gibt es nicht mehr.'; end if;
  if p_patch ? 'first_name' then e.first_name := public.tour_clean_name(p_patch ->> 'first_name'); end if;
  if p_patch ? 'last_name' then e.last_name := public.tour_clean_name(p_patch ->> 'last_name'); end if;
  if p_patch ? 'level' then e.level := public.tour_clean_level(p_patch ->> 'level'); end if;
  if p_patch ? 'contact' then e.contact := public.tour_clean_contact(p_patch ->> 'contact'); end if;
  if p_patch ? 'gender' or e.tournament_id <> v_old then
    e.gender := public.tour_gender_for(t.category, case when p_patch ? 'gender' then p_patch ->> 'gender' else e.gender end);
  end if;
  if p_patch ? 'paid' then e.paid := (p_patch ->> 'paid')::boolean; end if;
  if p_patch ? 'unlock' then e.code_tries := 0; end if;
  if p_patch ? 'status' then e.status := p_patch ->> 'status'; end if;       -- "Nachrücken" darf auch überbuchen
  if p_patch ? 'checked_in' then
    if (p_patch ->> 'checked_in')::boolean then
      if e.status <> 'angemeldet' then raise exception 'Bitte zuerst nachrücken lassen.'; end if;
      e.checked_in_at := coalesce(e.checked_in_at, now());
    else e.checked_in_at := null; end if;
  end if;
  if e.status <> 'angemeldet' then e.checked_in_at := null; end if;
  update public.tour_entries set tournament_id = e.tournament_id, list_id = e.list_id, first_name = e.first_name, last_name = e.last_name, level = e.level,
    contact = e.contact, gender = e.gender, paid = e.paid, code_tries = e.code_tries, status = e.status, checked_in_at = e.checked_in_at where id = e.id;
  if e.tournament_id <> v_old or (v_status = 'angemeldet' and e.status <> 'angemeldet') then perform public.tour_fill(v_old); end if;
end $$;

create or replace function public.tour_save_list(p_id uuid, p_tournament uuid, p_name text, p_places integer, p_locked boolean default false) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid := p_id; t public.tour_tournaments; v_name text := btrim(coalesce(p_name, '')); v_have int := 0; v_free int; v_old int;
begin
  perform public.tour_need_manager();
  if v_id is not null then select tournament_id into p_tournament from public.tour_lists where id = v_id; end if;
  select * into t from public.tour_tournaments where id = p_tournament;
  if t.id is null then raise exception 'Dieses Turnier gibt es nicht mehr.'; end if;
  perform 1 from public.tour_events where id = t.event_id for update;
  if length(v_name) < 1 then raise exception 'Bitte einen Namen für die Liste angeben.'; end if;
  if t.category = 'mixed' and p_places % 2 = 1 then raise exception 'Beim Mixed braucht die Liste eine gerade Zahl an Plätzen.'; end if;
  select count(*) into v_have from public.tour_entries where list_id = v_id and status = 'angemeldet';
  if p_places < v_have then raise exception 'Auf der Liste stehen schon % Personen.', v_have; end if;
  -- Reservierte Plätze: offene Liste = alle Plätze, geschlossene Liste = nur die eingetragenen Personen
  v_free := public.tour_free(t.id);
  v_old := coalesce((select case when locked then v_have else places end from public.tour_lists where id = v_id), 0);
  if (case when coalesce(p_locked, false) then v_have else p_places end) - v_old > v_free then
    raise exception 'In diesem Turnier sind nur noch % Plätze frei.', v_free;
  end if;
  if v_id is null then
    insert into public.tour_lists (event_id, tournament_id, name, places) values (t.event_id, t.id, v_name, p_places) returning id into v_id;
  else
    update public.tour_lists set name = v_name, places = p_places, locked = coalesce(p_locked, false) where id = v_id;
    perform public.tour_fill(t.id);
  end if;
  return v_id;
end $$;

create or replace function public.tour_save_court(p_id uuid, p_name text, p_kind text, p_active boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.tour_need_manager();
  if p_id is null then
    insert into public.tour_courts (name, kind, active, sort) values (btrim(p_name), p_kind, coalesce(p_active, true), coalesce((select max(sort) from public.tour_courts), 0) + 1);
  else update public.tour_courts set name = btrim(p_name), kind = p_kind, active = p_active where id = p_id; end if;
end $$;

create or replace function public.tour_delete_court(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin perform public.tour_need_manager(); delete from public.tour_courts where id = p_id; end $$;

-- ===================================================================== 7. Wer darf welche Funktion aufrufen
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname like 'tour\_%' loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;

-- Gäste (und Mitglieder, die ihr Handy als Gast benutzen)
grant execute on function
  public.tour_public(text), public.tour_upcoming(), public.tour_signup(text, jsonb, text, boolean, text), public.tour_me(uuid[]),
  public.tour_edit(uuid, text, text, text, text), public.tour_cancel(uuid), public.tour_checkin(uuid, text), public.tour_login(text, integer, text),
  public.tour_list_get(uuid), public.tour_list_save(uuid, integer, jsonb, boolean)
to anon, authenticated;

-- App: jede dieser Funktionen prüft selbst, ob die Person Mitarbeiter bzw. Manager ist
grant execute on function
  public.tour_overview(), public.tour_detail(uuid), public.tour_save_event(uuid, jsonb, jsonb), public.tour_set_status(uuid, text),
  public.tour_delete_event(uuid), public.tour_staff_add(uuid, jsonb, boolean), public.tour_update_entry(uuid, jsonb),
  public.tour_save_list(uuid, uuid, text, integer, boolean), public.tour_save_court(uuid, text, text, boolean), public.tour_delete_court(uuid)
to authenticated;

-- ===================================================================== 8. Aufräumen jede Nacht
do $$
begin
  begin create extension if not exists pg_cron;
  exception when others then raise notice 'Zeitplan (pg_cron) nicht verfügbar: %', sqlerrm; return; end;
  perform cron.schedule('turniere-aufraeumen', '20 2 * * *', 'select public.tour_cleanup()');
exception when others then raise notice 'Zeitplan konnte nicht angelegt werden: %', sqlerrm;
end $$;
