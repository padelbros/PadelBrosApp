-- Turniere einfacher machen (Rückmeldung nach dem ersten Ausprobieren, 2. Januar 2027)
--   * Namen auswählen statt Formular: QR-Code scannen, eigenen Namen antippen, fertig (tour_pick).
--   * Spielerzahl festlegen und Namen in Felder eintragen (tour_save_names). Der Vorname reicht.
--   * Keine Playtomic-Level mehr (als Schalter wieder da in 20270102190000). Die Spalten level, level_min und level_max bleiben leer stehen.
--     Zwei Turniere am selben Tag unterscheidet jetzt eine freie Bezeichnung (label).
-- Nur Ergänzungen, kann mehrmals laufen.

-- ===================================================================== 1. Spalten
alter table public.tour_tournaments
  add column if not exists label text check (label is null or length(label) between 1 and 40);      -- z. B. „Anfänger“
alter table public.tour_entries
  add column if not exists pick uuid not null unique default gen_random_uuid();                     -- Schlüssel für ein Handy, das den Namen ausgewählt hat: nur spielen, nichts ändern
alter table public.tour_entries drop constraint if exists tour_entries_last_name_check;
alter table public.tour_entries add constraint tour_entries_last_name_check check (length(last_name) <= 40);   -- darf leer sein

-- ===================================================================== 2. Hilfsfunktionen (intern)
create or replace function public.tour_clean_name(p text) returns text
language plpgsql immutable set search_path = public as $$
declare v text := btrim(regexp_replace(coalesce(p, ''), '\s+', ' ', 'g'));
begin
  if length(v) < 1 then raise exception 'Bitte einen Vornamen angeben.'; end if;
  if length(v) > 40 then raise exception 'Der Name ist zu lang (höchstens 40 Zeichen).'; end if;
  if v ~ '[<>{}@/\\]' or v ~* 'www\.' then raise exception 'Bitte nur den Namen eintragen, ohne Sonderzeichen oder Links.'; end if;
  return v;
end $$;
create or replace function public.tour_clean_last(p text) returns text
language sql immutable set search_path = public as $$ select case when btrim(coalesce(p, '')) = '' then '' else public.tour_clean_name(p) end $$;

-- So heißen die Spieler auf Beamer und Handy: „Mika“, „Mika S.“, bei gleichem Anfang „Mika Sc.“ und „Mika So.“, höchstens 4 Buchstaben
create or replace function public.tour_short_names(p_event uuid) returns table (no integer, name text)
language sql stable security definer set search_path = public as $$
  with p as (select e.start_no, e.first_name as f, regexp_replace(e.last_name, '^((von|van|vom|zu|zum|zur|de|del|di|da|dos|el|al|la|le|der|den)\s+)+', '', 'i') as l from public.tour_entries e where e.event_id = p_event),
  q as (select p.*, count(*) over (partition by lower(f), lower(left(l, 1))) as c from p)
  select q.start_no, q.f || case when q.l = '' then '' when q.l ~ '^[0-9]+$' then ' ' || q.l
      else ' ' || upper(left(q.l, 1)) || substr(left(q.l, k.n), 2) || case when left(q.l, k.n) like '%.' or (k.n = length(q.l) and k.n > 1) then '' else '.' end end
  from q cross join lateral (select case when q.c = 1 then 1 else coalesce((select min(g) from generate_series(1, least(4, length(q.l))) g where not exists
    (select 1 from p o where o.start_no <> q.start_no and lower(o.f) = lower(q.f) and lower(left(o.l, g)) = lower(left(q.l, g)) and lower(o.l) <> lower(q.l))), least(4, length(q.l))) end as n) k
$$;

-- Namen auswählen geht von 24 Stunden vor dem Start bis 12 Stunden nach dem Ende. Davor und danach sind sie nicht öffentlich.
create or replace function public.tour_pickable(ev public.tour_events) returns boolean
language sql stable set search_path = public as $$
  select ev.status = 'geplant' and now() > ev.starts_at - interval '24 hours' and now() < coalesce(ev.ends_at, ev.starts_at + interval '8 hours') + interval '12 hours'
$$;

-- Protokoll: ohne Nachnamen entstehen sonst doppelte Leerzeichen
create or replace function public.tour_say_log(p_event uuid, p_t uuid, p_who text, p_what text) returns void
language sql security definer set search_path = public as $$
  insert into public.tour_log (event_id, tournament_id, who, what) values (p_event, p_t, coalesce(p_who, '–'), left(btrim(replace(regexp_replace(p_what, ' {2,}', ' ', 'g'), ' :', ':')), 300)) $$;

-- Eine Person eintragen (ohne Level, Nachname freiwillig)
create or replace function public.tour_add(p_event uuid, p_t uuid, p_person jsonb, p_source text, p_list uuid default null,
  p_group uuid default null, p_contact text default null, p_consent boolean default false, p_force boolean default false)
returns public.tour_entries
language plpgsql security definer set search_path = public as $$
declare t public.tour_tournaments; r public.tour_entries; v_first text; v_last text; v_gender text; v_status text;
begin
  select * into t from public.tour_tournaments where id = p_t and event_id = p_event;
  if t.id is null then raise exception 'Dieses Turnier gibt es nicht mehr. Bitte lade die Seite neu.'; end if;
  if p_source = 'link' and t.starts_at < now() - interval '2 hours' then raise exception 'Dieses Turnier läuft schon. Bitte sprich die Turnierleitung an.'; end if;
  v_first := public.tour_clean_name(p_person ->> 'first_name');
  v_last := public.tour_clean_last(p_person ->> 'last_name');
  v_gender := public.tour_gender_for(t.category, p_person ->> 'gender');
  if exists (select 1 from public.tour_entries where tournament_id = t.id and status <> 'abgemeldet'
             and lower(first_name) = lower(v_first) and lower(last_name) = lower(v_last)) then
    raise exception '% ist für dieses Turnier schon eingetragen. Schreib zum Unterscheiden einen Buchstaben dazu, zum Beispiel „% S.“', btrim(v_first || ' ' || v_last), v_first;
  end if;
  if p_force or p_source = 'liste' or public.tour_free(t.id, v_gender) > 0 then v_status := 'angemeldet';
  else
    v_status := 'warteliste';
    if p_source = 'link' and (select count(*) from public.tour_entries where tournament_id = t.id and status = 'warteliste') >= 100 then
      raise exception 'Das Turnier und die Warteliste sind voll.';
    end if;
  end if;
  insert into public.tour_entries (event_id, tournament_id, start_no, first_name, last_name, gender, contact, status, source, list_id, group_id, consent_at)
  values (p_event, t.id, coalesce((select max(start_no) from public.tour_entries where event_id = p_event), 0) + 1,
    v_first, v_last, v_gender, public.tour_clean_contact(p_contact), v_status, p_source, p_list, p_group, case when p_consent then now() end)
  returning * into r;
  return r;
end $$;

-- Teams behalten die Reihenfolge, in der sie eingetragen wurden
create or replace function public.tour_join(p_t uuid, p_ids uuid[], p_keys text[]) returns void
language plpgsql security definer set search_path = public as $$
declare k text; v uuid[]; v_no int;
begin
  if not exists (select 1 from public.tour_tournaments where id = p_t and partner = 'fest') then return; end if;
  for k in select x from unnest(p_keys) with ordinality u(x, o) where nullif(x, '') is not null group by x order by min(o) loop
    select array_agg(i.id) into v from unnest(p_ids, p_keys) i(id, key) join public.tour_entries e on e.id = i.id and e.tournament_id = p_t where i.key = k;
    if coalesce(cardinality(v), 0) <> 2 then continue; end if;
    select coalesce(max(team_no), 0) + 1 into v_no from public.tour_entries where tournament_id = p_t;
    update public.tour_entries set team_no = v_no, status = case when exists (select 1 from public.tour_entries where id = any (v) and status = 'warteliste') then 'warteliste' else status end where id = any (v);
  end loop;
end $$;

create or replace function public.tour_tournament_json(t public.tour_tournaments) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', t.id, 'category', t.category, 'label', t.label, 'mode', t.mode, 'partner', t.partner, 'play', t.play, 'max_players', t.max_players, 'starts_at', t.starts_at)
$$;

create or replace function public.tour_card(p_id uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('token', e.token, 'start_no', e.start_no, 'code', e.code, 'first_name', e.first_name, 'last_name', e.last_name,
    'gender', e.gender, 'contact', e.contact, 'status', e.status, 'checked_in', e.checked_in_at is not null, 'away', e.away,
    'partner', (select btrim(p.first_name || ' ' || p.last_name) from public.tour_entries p where p.tournament_id = e.tournament_id and p.team_no = e.team_no and p.id <> e.id limit 1),
    'wait_pos', case when e.status = 'warteliste' then (select count(*) from public.tour_entries w
       where w.tournament_id = e.tournament_id and w.status = 'warteliste' and (t.category <> 'mixed' or w.gender = e.gender)
         and (w.created_at, w.start_no) <= (e.created_at, e.start_no)) end,
    'tournament', public.tour_tournament_json(t),
    'event', jsonb_build_object('slug', ev.slug, 'title', ev.title, 'starts_at', ev.starts_at, 'ends_at', ev.ends_at, 'status', ev.status))
  from public.tour_entries e join public.tour_tournaments t on t.id = e.tournament_id join public.tour_events ev on ev.id = e.event_id
  where e.id = p_id
$$;

-- Karte für ein Handy, das den Namen nur ausgewählt hat: kein Kontakt, kein Code, kein voller Nachname, kein Ändern oder Abmelden
create or replace function public.tour_card_pick(p_id uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select (public.tour_card(e.id) - 'contact' - 'code' - 'partner') || jsonb_build_object('token', e.pick, 'picked', true, 'first_name', n.name, 'last_name', '',
    'partner', (select m.name from public.tour_entries p join public.tour_short_names(e.event_id) m on m.no = p.start_no where p.tournament_id = e.tournament_id and p.team_no = e.team_no and p.id <> e.id limit 1))
  from public.tour_entries e join public.tour_short_names(e.event_id) n on n.no = e.start_no where e.id = p_id
$$;

-- ===================================================================== 3. Gäste
create or replace function public.tour_public(p_slug text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('slug', ev.slug, 'title', ev.title, 'description', ev.description, 'starts_at', ev.starts_at, 'ends_at', ev.ends_at,
    'status', ev.status, 'signup_until', ev.signup_until, 'signup_open', ev.signup_open, 'has_logo', ev.logo is not null, 'logo_dark', ev.logo_dark,
    'pick', public.tour_pickable(ev),
    'names', case when public.tour_pickable(ev) then (select coalesce(jsonb_agg(jsonb_build_object('no', e.start_no, 't', e.tournament_id, 'n', n.name) order by lower(n.name), e.start_no), '[]'::jsonb)
      from public.tour_entries e join public.tour_short_names(ev.id) n on n.no = e.start_no where e.event_id = ev.id and e.status = 'angemeldet') end,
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

-- QR-Code gescannt, Name angetippt. Ab 3 Stunden vor dem Start ist die Person damit auch eingecheckt.
create or replace function public.tour_pick(p_slug text, p_no integer) returns jsonb
language plpgsql security definer set search_path = public as $$
declare ev public.tour_events; e public.tour_entries;
begin
  select * into ev from public.tour_events where slug = p_slug;
  if ev.id is null then raise exception 'Dieses Turnier gibt es nicht.'; end if;
  if not public.tour_pickable(ev) then raise exception 'Deinen Namen kannst du am Turniertag auswählen.'; end if;
  select * into e from public.tour_entries where event_id = ev.id and start_no = p_no and status = 'angemeldet' for update;
  if e.id is null then raise exception 'Diesen Namen gibt es nicht mehr. Bitte lade die Seite neu.'; end if;
  if e.checked_in_at is null and exists (select 1 from public.tour_tournaments where id = e.tournament_id and play <> 'fertig' and now() >= starts_at - interval '3 hours') then
    update public.tour_entries set checked_in_at = now() where id = e.id;
  end if;
  return public.tour_card_pick(e.id);
end $$;

-- Eigene Anmeldungen (voller Zugriff) und ausgewählte Namen (nur spielen)
create or replace function public.tour_me(p_tokens uuid[]) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(case when token = any (p_tokens[1:40]) then public.tour_card(id) else public.tour_card_pick(id) end order by created_at, start_no), '[]'::jsonb)
  from (select id, token, created_at, start_no from public.tour_entries where token = any (p_tokens[1:40]) or pick = any (p_tokens[1:40])) x
$$;

create or replace function public.tour_edit(p_token uuid, p_first text, p_last text, p_level text, p_contact text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare e public.tour_entries; v_first text := public.tour_clean_name(p_first); v_last text := public.tour_clean_last(p_last);
begin
  select x.* into e from public.tour_entries x join public.tour_events ev on ev.id = x.event_id
  where x.token = p_token and x.status <> 'abgemeldet' and ev.status = 'geplant' and ev.starts_at > now() for update of x;
  if e.id is null then raise exception 'Die Angaben lassen sich nicht mehr ändern. Bitte sprich die Turnierleitung an.'; end if;
  if exists (select 1 from public.tour_entries where tournament_id = e.tournament_id and id <> e.id and status <> 'abgemeldet'
             and lower(first_name) = lower(v_first) and lower(last_name) = lower(v_last)) then
    raise exception '% ist für dieses Turnier schon eingetragen.', btrim(v_first || ' ' || v_last);
  end if;
  update public.tour_entries set first_name = v_first, last_name = v_last, contact = public.tour_clean_contact(p_contact) where id = e.id;
  return public.tour_card(e.id);
end $$;

-- „Ich bin da“: ab 3 Stunden vor dem Start, ohne eigenen QR-Code für die Halle (p_code wird nicht mehr gebraucht)
create or replace function public.tour_checkin(p_token uuid, p_code text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare e public.tour_entries; ev public.tour_events; v_start timestamptz;
begin
  select * into e from public.tour_entries where token = p_token or pick = p_token for update;
  select * into ev from public.tour_events where id = e.event_id;
  if e.id is null or ev.status <> 'geplant' then raise exception 'Diese Anmeldung gibt es nicht mehr.'; end if;
  select starts_at into v_start from public.tour_tournaments where id = e.tournament_id;
  if now() < v_start - interval '3 hours' then raise exception 'Der Check-in öffnet 3 Stunden vor dem Start.'; end if;
  if e.status = 'warteliste' then raise exception 'Du stehst noch auf der Warteliste. Bitte sprich die Turnierleitung an.'; end if;
  if e.status = 'abgemeldet' then raise exception 'Du bist abgemeldet. Bitte sprich die Turnierleitung an.'; end if;
  update public.tour_entries set checked_in_at = coalesce(checked_in_at, now()) where id = e.id;
  return case when e.token = p_token then public.tour_card(e.id) else public.tour_card_pick(e.id) end;
end $$;

create or replace function public.tour_my_match(p_token uuid, p_match uuid, out o_event uuid, out o_no integer, out o_side text, out o_m public.tour_matches)
language plpgsql security definer set search_path = public as $$
begin
  select e.event_id, e.start_no into o_event, o_no from public.tour_entries e where e.token = p_token or e.pick = p_token;
  if o_event is null then raise exception 'Diese Anmeldung gibt es nicht mehr.'; end if;
  perform 1 from public.tour_events where id = o_event for update;
  select * into o_m from public.tour_matches where id = p_match and event_id = o_event;
  o_side := case when o_no = any (o_m.a) then 'a' when o_no = any (o_m.b) then 'b' end;
  if o_m.id is null or o_side is null then raise exception 'Das ist nicht dein Spiel.'; end if;
end $$;

create or replace function public.tour_away(p_token uuid, p_away boolean) returns void
language plpgsql security definer set search_path = public as $$
declare e public.tour_entries;
begin
  select * into e from public.tour_entries where (token = p_token or pick = p_token) and status = 'angemeldet';
  if e.id is null then raise exception 'Diese Anmeldung gibt es nicht mehr.'; end if;
  perform 1 from public.tour_events where id = e.event_id for update;
  update public.tour_entries set away = p_away where id = e.id and away <> p_away;
  if found then perform public.tour_say_log(e.event_id, e.tournament_id, 'Startnummer ' || e.start_no, e.first_name || ' ' || e.last_name || case when p_away then ' muss los' else ' ist wieder da' end); end if;
end $$;

create or replace function public.tour_list_save(p_token uuid, p_version integer, p_people jsonb, p_consent boolean default false) returns jsonb
language plpgsql security definer set search_path = public as $$
declare l public.tour_lists; t public.tour_tournaments; e public.tour_entries; p jsonb; v_keep uuid[] := '{}'; v_ids uuid[] := '{}'; v_keys text[] := '{}'; v_first text; v_last text; v_g text;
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
      e := public.tour_add(l.event_id, l.tournament_id, p, 'liste', l.id, l.id, null, true);
    else
      select * into e from public.tour_entries where id = (p ->> 'id')::uuid and list_id = l.id;
      if e.id is null then raise exception 'Jemand anderes hat die Liste inzwischen geändert. Bitte lade die Seite neu.'; end if;
      v_first := public.tour_clean_name(p ->> 'first_name'); v_last := public.tour_clean_last(p ->> 'last_name');
      v_g := public.tour_gender_for(t.category, p ->> 'gender');
      update public.tour_entries set first_name = v_first, last_name = v_last, gender = v_g where id = e.id;
    end if;
    v_ids := v_ids || e.id; v_keys := v_keys || coalesce(p ->> 'team', '');
  end loop;
  if t.partner = 'fest' and t.play = 'bereit' then      -- feste Teams: gleicher Wert in team = ein Team
    update public.tour_entries set team_no = null where id = any (v_ids); perform public.tour_join(t.id, v_ids, v_keys);
  end if;
  update public.tour_lists set version = version + 1 where id = l.id;
  return public.tour_list_json(l.id);
end $$;

create or replace function public.tour_list_json(p_id uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('name', l.name, 'places', l.places, 'version', l.version,
    'open', not l.locked and ev.status = 'geplant' and coalesce(ev.signup_until, t.starts_at) > now(),
    'until', coalesce(ev.signup_until, t.starts_at),
    'tournament', public.tour_tournament_json(t),
    'event', jsonb_build_object('title', ev.title, 'description', ev.description, 'starts_at', ev.starts_at, 'status', ev.status),
    'people', coalesce((select jsonb_agg(jsonb_build_object('id', e.id, 'first_name', e.first_name, 'last_name', e.last_name,
       'gender', e.gender, 'team', e.team_no, 'start_no', e.start_no, 'checked_in', e.checked_in_at is not null) order by e.start_no)
       from public.tour_entries e where e.list_id = l.id and e.status = 'angemeldet'), '[]'::jsonb))
  from public.tour_lists l join public.tour_tournaments t on t.id = l.tournament_id join public.tour_events ev on ev.id = l.event_id
  where l.id = p_id
$$;

-- ===================================================================== 4. Was Handys, Beamer und Turnierleitung sehen
create or replace function public.tour_state(p_event uuid, p_lead boolean) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('v', ev.live_v, 'now', now(),
    'event', jsonb_build_object('id', case when p_lead then ev.id end, 'slug', ev.slug, 'title', ev.title, 'starts_at', ev.starts_at, 'ends_at', ev.ends_at, 'status', ev.status,
      'say', case when ev.say_at > now() - interval '15 minutes' then ev.say end, 'say_at', ev.say_at, 'has_logo', ev.logo is not null, 'logo_dark', ev.logo_dark,
      'open', ev.status = 'geplant' and ev.signup_open and (ev.signup_until is null or ev.signup_until > now())),
    'tournaments', coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', t.id, 'category', t.category, 'label', t.label, 'mode', t.mode, 'partner', t.partner,
        'final', t.final, 'play', t.play, 'starts_at', t.starts_at, 'max_players', t.max_players, 'sort', t.sort, 'pool', t.pool, 'clock_end', t.clock_end, 'clock_left', t.clock_left,
        'signed', (select count(*) from public.tour_entries e where e.tournament_id = t.id and e.status = 'angemeldet'),
        'courts', (select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name) order by u.o) from unnest(t.court_ids) with ordinality u(id, o) join public.tour_courts c on c.id = u.id),
        'planned', case when p_lead then t.courts end,
        'phases', (select jsonb_agg(jsonb_build_object('no', p.no, 'id', case when p_lead then p.id end, 'mode', p.mode, 'set', p.settings, 'teams', p.teams, 'seed', p.seed) order by p.no) from public.tour_phases p where p.tournament_id = t.id)))
        order by t.sort, t.starts_at) from public.tour_tournaments t where t.event_id = ev.id), '[]'::jsonb),
    'players', coalesce((select jsonb_agg(jsonb_strip_nulls(case when p_lead
        then jsonb_build_object('no', e.start_no, 't', e.tournament_id, 'name', sn.name, 'first_name', e.first_name, 'last_name', e.last_name, 'gender', e.gender, 'status', e.status, 'in', e.checked_in_at is not null,
          'paid', e.paid, 'away', e.away, 'extra', e.extra, 'team', e.team_no)
        else jsonb_build_object('no', e.start_no, 't', e.tournament_id, 'name', sn.name,
          'status', e.status, 'in', e.checked_in_at is not null, 'away', e.away, 'extra', e.extra) end) order by e.start_no)
        from public.tour_entries e join public.tour_tournaments t on t.id = e.tournament_id join public.tour_short_names(ev.id) sn on sn.no = e.start_no
        where e.event_id = ev.id and (p_lead or ((t.play <> 'bereit' or exists (select 1 from public.tour_tournaments f where f.event_id = ev.id and e.start_no = any (f.pool))) and e.status = 'angemeldet'))), '[]'::jsonb),
    'matches', coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', m.id, 't', m.tournament_id, 'ph', p.no, 'k', m.key, 'kd', m.kind, 'rn', m.round_no, 'g', m.grp, 'kr', m.ko_round, 'p', m.pos,
        'a', m.a, 'b', m.b, 'ta', m.ta, 'tb', m.tb, 'av', nullif(m.a_void, false), 'bv', nullif(m.b_void, false), 'w', case when m.w_to is not null then jsonb_build_array(m.w_to, m.w_side) end,
        'c', m.court, 'cid', case when p_lead then m.court_id end, 's', m.status, 'x', m.sa, 'y', m.sb, 'st', m.sets, 'by', m.by_no, 'bs', m.by_side, 'rt', m.reported_at, 'at', m.started_at)) order by p.no, m.round_no nulls last, m.pos)
        from public.tour_matches m join public.tour_phases p on p.id = m.phase_id where m.event_id = ev.id), '[]'::jsonb),
    'courts', case when p_lead then (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'kind', c.kind, 'active', c.active) order by c.sort), '[]'::jsonb) from public.tour_courts c) end,
    'log', case when p_lead then (select coalesce(jsonb_agg(jsonb_build_object('at', x.at, 'who', x.who, 'what', x.what, 't', x.tournament_id) order by x.id desc), '[]'::jsonb) from (select * from public.tour_log where event_id = ev.id order by id desc limit 100) x) end)
  from public.tour_events ev where ev.id = p_event
$$;

-- ===================================================================== 5. App
-- Spielerzahl und Namen in einem Schritt. p_people: [{id?, first_name, last_name, gender?, team?}]. Eine Zeile mit id und leerem Namen entfernt die Person.
-- Wer nicht in p_people steht (zum Beispiel gerade selbst angemeldet), bleibt unverändert.
create or replace function public.tour_save_names(p_t uuid, p_count integer, p_people jsonb) returns integer
language plpgsql security definer set search_path = public as $$
declare t public.tour_tournaments; e public.tour_entries; p jsonb; v_ids uuid[] := '{}'; v_keys text[] := '{}'; v_twice text;
begin
  perform public.tour_need_staff();
  select * into t from public.tour_tournaments where id = p_t;
  if t.id is null or t.final then raise exception 'Dieses Turnier gibt es nicht mehr. Bitte lade die Seite neu.'; end if;
  perform 1 from public.tour_events where id = t.event_id for update;
  if p_count is null or p_count not between 4 and 200 then raise exception 'Ein Turnier braucht 4 bis 200 Spieler.'; end if;
  if p_count % 2 = 1 and (t.category = 'mixed' or t.partner = 'fest') then raise exception 'Hier braucht es eine gerade Zahl an Spielern.'; end if;
  if jsonb_typeof(p_people) is distinct from 'array' or jsonb_array_length(p_people) > 200 then raise exception 'Bitte höchstens 200 Namen eintragen.'; end if;
  update public.tour_tournaments set max_players = p_count where id = t.id;
  -- erst entfernen, dann umbenennen, dann neu eintragen: So stören sich gleiche Namen nicht
  for p in select x from jsonb_array_elements(p_people) x where nullif(x ->> 'id', '') is not null and btrim(coalesce(x ->> 'first_name', '')) = '' loop
    if t.play <> 'bereit' then raise exception 'Das Turnier läuft schon. Wer geht, wird im Spielbetrieb unter „Spieler“ abgemeldet.'; end if;
    delete from public.tour_entries where id = (p ->> 'id')::uuid and tournament_id = t.id and source = 'team';
    update public.tour_entries set status = 'abgemeldet', checked_in_at = null where id = (p ->> 'id')::uuid and tournament_id = t.id;
  end loop;
  for p in select x from jsonb_array_elements(p_people) with ordinality y(x, o) where btrim(coalesce(x ->> 'first_name', '')) <> '' order by nullif(x ->> 'id', '') is null, o loop
    if nullif(p ->> 'id', '') is null then
      e := public.tour_add(t.event_id, t.id, p, 'team', null, null, null, false, true);
      if t.play = 'laeuft' then update public.tour_entries set checked_in_at = now() where id = e.id; end if;      -- Nachzügler sind sofort dabei
    else
      update public.tour_entries set first_name = public.tour_clean_name(p ->> 'first_name'), last_name = public.tour_clean_last(p ->> 'last_name'),
        gender = public.tour_gender_for(t.category, coalesce(nullif(p ->> 'gender', ''), gender)) where id = (p ->> 'id')::uuid and tournament_id = t.id returning * into e;
      if e.id is null then raise exception 'Jemand anderes hat die Namen inzwischen geändert. Bitte öffne das Fenster noch einmal.'; end if;
    end if;
    v_ids := v_ids || e.id; v_keys := v_keys || coalesce(p ->> 'team', '');
  end loop;
  select btrim(first_name || ' ' || last_name) into v_twice from public.tour_entries where tournament_id = t.id and status <> 'abgemeldet'
    group by lower(first_name), lower(last_name), btrim(first_name || ' ' || last_name) having count(*) > 1 limit 1;
  if v_twice is not null then raise exception '% ist für dieses Turnier schon eingetragen. Schreib zum Unterscheiden einen Buchstaben dazu, zum Beispiel „% S.“', v_twice, v_twice; end if;
  if t.partner = 'fest' and t.play = 'bereit' then
    update public.tour_entries set team_no = null where id = any (v_ids);
    perform public.tour_join(t.id, v_ids, v_keys);
  end if;
  perform public.tour_fill(t.id);
  perform public.tour_touch(t.event_id);
  return (select count(*) from public.tour_entries where tournament_id = t.id and status = 'angemeldet');
end $$;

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
  if p_patch ? 'last_name' then e.last_name := public.tour_clean_last(p_patch ->> 'last_name'); end if;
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
  update public.tour_entries set tournament_id = e.tournament_id, list_id = e.list_id, first_name = e.first_name, last_name = e.last_name,
    contact = e.contact, gender = e.gender, paid = e.paid, code_tries = e.code_tries, status = e.status, checked_in_at = e.checked_in_at where id = e.id;
  if e.tournament_id <> v_old or (v_status = 'angemeldet' and e.status <> 'angemeldet') then perform public.tour_fill(v_old); end if;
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
    update public.tour_tournaments set category = case when v_play = 'bereit' then x ->> 'category' else category end, level_min = null, level_max = null,
      label = nullif(btrim(coalesce(x ->> 'label', '')), ''),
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

create or replace function public.tour_stats(p_days integer default 365) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform public.tour_need_staff();
  return (select coalesce(jsonb_agg(to_jsonb(x) order by x.wins desc, x.podium desc, x.games desc, x.name), '[]'::jsonb) from (
    select min(btrim(e.first_name || ' ' || e.last_name)) as name, count(distinct r.event_id) as events, sum(r.games) as games, sum(r.wins) as won, sum(r.pts) as pts,
      count(*) filter (where r.rank = 1) as wins, count(*) filter (where r.rank <= 3) as podium
    from public.tour_results r join public.tour_entries e on e.event_id = r.event_id and e.start_no = r.start_no join public.tour_events ev on ev.id = r.event_id
    where ev.cleaned_at is null and ev.starts_at > now() - make_interval(days => p_days)
    group by lower(e.first_name), lower(e.last_name) order by 6 desc, 7 desc, 3 desc limit 300) x);
end $$;

-- ===================================================================== 6. Wer darf die neuen Funktionen aufrufen
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public'
           and p.proname in ('tour_clean_last', 'tour_short_names', 'tour_pickable', 'tour_card_pick', 'tour_pick', 'tour_save_names', 'tour_login', 'tour_list_teams') loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;
grant execute on function public.tour_pick(text, integer) to anon, authenticated;
grant execute on function public.tour_save_names(uuid, integer, jsonb) to authenticated;      -- prüft selbst, ob die Person Mitarbeiter ist
-- Überholt und deshalb gesperrt: tour_login (auf einem anderen Handy wählt man einfach seinen Namen aus) und tour_list_teams (macht tour_list_save jetzt mit).
