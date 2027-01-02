-- Turniere: Gruppen und Spielplan selbst bestimmen, Gold/Silber/Bronze, One Point Challenge, Level als Option
--   * Spiele können an bestimmte Felder gebunden sein (courts), zum Beispiel jede Gruppe an ihr eigenes Feld.
--   * tour_plan: Felder der Gruppen und Reihenfolge ändern, auch während das Turnier läuft.
--   * Gold, Silber und Bronze sind KO-Spiele mit grp = 1, 2, 3.
--   * Neuer Modus „onepoint“: KO, jedes Spiel ist genau ein Punkt (Zählweise race bis 1). Auch einzeln (partner = einzeln).
--   * Playtomic-Level nur noch, wenn es beim Turnier eingeschaltet ist (use_level, am Anfang aus).
-- Nur Ergänzungen, kann mehrmals laufen. Laufende Turniere spielen unverändert weiter.

-- ===================================================================== 1. Spalten und erlaubte Werte
alter table public.tour_tournaments add column if not exists use_level boolean not null default false;
alter table public.tour_matches     add column if not exists courts uuid[];                        -- erlaubte Felder, leer = alle
do $$
begin
  alter table public.tour_tournaments drop constraint if exists tour_tournaments_mode_check, drop constraint if exists tour_tournaments_partner_check;
  alter table public.tour_tournaments
    add constraint tour_tournaments_mode_check check (mode in ('americano', 'mexicano', 'king', 'gruppen_ko', 'ko', 'onepoint', 'champions', 'jeder')),
    add constraint tour_tournaments_partner_check check (partner in ('wechselnd', 'fest', 'einzeln'));
  alter table public.tour_phases drop constraint if exists tour_phases_mode_check;
  alter table public.tour_phases
    add constraint tour_phases_mode_check check (mode in ('americano', 'mexicano', 'king', 'gruppen_ko', 'ko', 'onepoint', 'champions', 'jeder'));
end $$;

-- ===================================================================== 2. Level, nur wenn eingeschaltet
create or replace function public.tour_add(p_event uuid, p_t uuid, p_person jsonb, p_source text, p_list uuid default null,
  p_group uuid default null, p_contact text default null, p_consent boolean default false, p_force boolean default false)
returns public.tour_entries
language plpgsql security definer set search_path = public as $$
declare t public.tour_tournaments; r public.tour_entries; v_first text; v_last text; v_gender text; v_status text; v_level numeric;
begin
  select * into t from public.tour_tournaments where id = p_t and event_id = p_event;
  if t.id is null then raise exception 'Dieses Turnier gibt es nicht mehr. Bitte lade die Seite neu.'; end if;
  if p_source = 'link' and t.starts_at < now() - interval '2 hours' then raise exception 'Dieses Turnier läuft schon. Bitte sprich die Turnierleitung an.'; end if;
  v_first := public.tour_clean_name(p_person ->> 'first_name');
  v_last := public.tour_clean_last(p_person ->> 'last_name');
  v_gender := public.tour_gender_for(t.category, p_person ->> 'gender');
  if t.use_level then v_level := public.tour_clean_level(p_person ->> 'level'); end if;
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
  insert into public.tour_entries (event_id, tournament_id, start_no, first_name, last_name, gender, level, contact, status, source, list_id, group_id, consent_at)
  values (p_event, t.id, coalesce((select max(start_no) from public.tour_entries where event_id = p_event), 0) + 1,
    v_first, v_last, v_gender, v_level, public.tour_clean_contact(p_contact), v_status, p_source, p_list, p_group, case when p_consent then now() end)
  returning * into r;
  return r;
end $$;

create or replace function public.tour_tournament_json(t public.tour_tournaments) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', t.id, 'category', t.category, 'label', t.label, 'mode', t.mode, 'partner', t.partner, 'use_level', t.use_level, 'play', t.play, 'max_players', t.max_players, 'starts_at', t.starts_at)
$$;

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
        gender = public.tour_gender_for(t.category, coalesce(nullif(p ->> 'gender', ''), gender)),
        level = case when t.use_level then public.tour_clean_level(p ->> 'level') else level end where id = (p ->> 'id')::uuid and tournament_id = t.id returning * into e;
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
  if p_patch ? 'level' then e.level := public.tour_clean_level(p_patch ->> 'level'); end if;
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
    contact = e.contact, gender = e.gender, level = e.level, paid = e.paid, code_tries = e.code_tries, status = e.status, checked_in_at = e.checked_in_at where id = e.id;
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
      label = nullif(btrim(coalesce(x ->> 'label', '')), ''), use_level = coalesce((x ->> 'use_level')::boolean, false),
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

-- ===================================================================== 3. Felder pro Gruppe
create or replace function public.tour_put_matches(p_ph public.tour_phases, p_matches jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare v_round boolean := public.tour_round_mode(p_ph.mode); r record;
begin
  if jsonb_typeof(p_matches) is distinct from 'array' or jsonb_array_length(p_matches) not between 1 and 5000 then raise exception 'Es gibt keine Spiele. Sind genug Spieler eingecheckt?'; end if;
  insert into public.tour_matches (event_id, tournament_id, phase_id, key, kind, round_no, grp, ko_round, pos, a, b, ta, tb, a_void, b_void, w_to, w_side, la_to, la_side, lb_to, lb_side, courts, court_id, court, status, started_at)
  select p_ph.event_id, p_ph.tournament_id, p_ph.id, x ->> 'k', x ->> 'kd', (x ->> 'rn')::int, (x ->> 'g')::int, (x ->> 'kr')::int, coalesce((x ->> 'p')::int, 0),
    case when jsonb_typeof(x -> 'a') = 'array' then array(select v::int from jsonb_array_elements_text(x -> 'a') v) end, case when jsonb_typeof(x -> 'b') = 'array' then array(select v::int from jsonb_array_elements_text(x -> 'b') v) end,
    (x ->> 'ta')::int, (x ->> 'tb')::int, coalesce((x ->> 'av')::boolean, false), coalesce((x ->> 'bv')::boolean, false),
    x -> 'w' ->> 0, x -> 'w' ->> 1, x -> 'la' ->> 0, x -> 'la' ->> 1, x -> 'lb' ->> 0, x -> 'lb' ->> 1,
    case when jsonb_typeof(x -> 'cs') = 'array' and jsonb_array_length(x -> 'cs') > 0 then array(select v::uuid from jsonb_array_elements_text(x -> 'cs') v) end,
    c.id, c.name, case when v_round then 'laeuft' else 'wartet' end, case when v_round then now() end
  from jsonb_array_elements(p_matches) x left join public.tour_courts c on c.id = nullif(x ->> 'court', '')::uuid;
  if exists (select 1 from public.tour_matches m cross join lateral unnest(coalesce(m.a, '{}') || coalesce(m.b, '{}')) n where m.phase_id = p_ph.id and m.status in ('wartet', 'laeuft')
             and not exists (select 1 from public.tour_entries e where e.event_id = p_ph.event_id and e.start_no = n)) then raise exception 'Unbekannte Startnummer in der Auslosung.'; end if;
  if v_round and exists (select 1 from public.tour_matches m cross join lateral unnest(m.a || m.b) n where m.phase_id = p_ph.id and m.status = 'laeuft' group by n having count(*) > 1) then raise exception 'Ein Spieler ist doppelt eingeteilt.'; end if;
  for r in select * from public.tour_matches where phase_id = p_ph.id and status = 'wartet' and ((a_void and b_void) or (a_void and b is not null) or (b_void and a is not null)) loop
    perform public.tour_place(p_ph.id, r.key, 'a', r.ta, r.a);
  end loop;
end $$;

-- Freie Felder bekommen das nächste Spiel, das dort gespielt werden darf
create or replace function public.tour_assign(p_t uuid) returns void
language plpgsql security definer set search_path = public as $$
declare t public.tour_tournaments; ph public.tour_phases; c record; v_m uuid; v_free uuid[];
begin
  select * into t from public.tour_tournaments where id = p_t;
  ph := public.tour_phase_now(p_t);
  if t.play <> 'laeuft' or ph.id is null or public.tour_round_mode(ph.mode) then return; end if;
  select coalesce(array_agg(x.id), '{}') into v_free from public.tour_courts x where x.active and x.id = any (t.court_ids);
  for c in select x.id, x.name from unnest(t.court_ids) with ordinality u(id, o) join public.tour_courts x on x.id = u.id and x.active
           where not exists (select 1 from public.tour_matches m where m.court_id = x.id and m.status = 'laeuft' and m.event_id = t.event_id) order by u.o loop
    select m.id into v_m from public.tour_matches m
    where m.phase_id = ph.id and m.status = 'wartet' and m.a is not null and m.b is not null
      and (m.courts is null or c.id = any (m.courts) or not (m.courts && v_free))      -- eigenes Feld der Gruppe. Ist es gesperrt, geht jedes andere.
      and not exists (select 1 from public.tour_matches r where r.event_id = t.event_id and r.status = 'laeuft' and ((r.a || r.b) && (m.a || m.b)))
    order by m.pos limit 1;
    continue when v_m is null;
    update public.tour_matches set status = 'laeuft', court_id = c.id, court = c.name, started_at = now() where id = v_m;
    v_m := null;
  end loop;
end $$;

-- Spielplan ändern. p_courts: {"1": [Feld, …], "2": []} je Gruppe (leer = alle Felder). p_order: wartende Spiele in der neuen Reihenfolge.
-- p_move: laufende Spiele ohne Ergebnis, die jetzt auf dem falschen Feld stehen, sofort umlegen.
create or replace function public.tour_plan(p_t uuid, p_key uuid, p_courts jsonb default null, p_order uuid[] default null, p_move boolean default false) returns void
language plpgsql security definer set search_path = public as $$
declare t public.tour_tournaments; ph public.tour_phases; v_who text;
begin
  select * into t from public.tour_tournaments where id = p_t; v_who := public.tour_lead_ok(t.event_id, p_key);
  perform 1 from public.tour_events where id = t.event_id for update;
  select * into t from public.tour_tournaments where id = p_t;
  ph := public.tour_phase_now(p_t);
  if ph.id is null or t.play <> 'laeuft' or public.tour_round_mode(ph.mode) then raise exception 'Dieses Turnier läuft gerade nicht.'; end if;
  if jsonb_typeof(p_courts) = 'object' then
    update public.tour_matches m set courts = (select array_agg(v::uuid) from jsonb_array_elements_text(p_courts -> m.grp::text) v where v::uuid = any (t.court_ids))
    where m.phase_id = ph.id and m.status in ('wartet', 'laeuft') and m.grp is not null and jsonb_typeof(p_courts -> m.grp::text) = 'array';
  end if;
  if cardinality(p_order) > 0 then                          -- dieselben Plätze in der Reihe, neu verteilt
    with w as (select m.id, m.pos, u.o from unnest(p_order) with ordinality u(id, o) join public.tour_matches m on m.id = u.id and m.phase_id = ph.id and m.status = 'wartet'),
      p as (select pos, row_number() over (order by pos, id) as r from w), n as (select id, row_number() over (order by o) as r from w)
    update public.tour_matches m set pos = p.pos from n join p using (r) where m.id = n.id;
  end if;
  if p_move then
    update public.tour_matches set status = 'wartet', court_id = null, court = null, started_at = null
    where phase_id = ph.id and status = 'laeuft' and courts && t.court_ids and court_id <> all (courts);
  end if;
  perform public.tour_assign(p_t);
  perform public.tour_say_log(t.event_id, p_t, v_who, 'Spielplan geändert');
  perform public.tour_touch(t.event_id);
end $$;

-- ===================================================================== 4. Was Handys, Beamer und Turnierleitung sehen
create or replace function public.tour_state(p_event uuid, p_lead boolean) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('v', ev.live_v, 'now', now(),
    'event', jsonb_build_object('id', case when p_lead then ev.id end, 'slug', ev.slug, 'title', ev.title, 'starts_at', ev.starts_at, 'ends_at', ev.ends_at, 'status', ev.status,
      'say', case when ev.say_at > now() - interval '15 minutes' then ev.say end, 'say_at', ev.say_at, 'has_logo', ev.logo is not null, 'logo_dark', ev.logo_dark,
      'open', ev.status = 'geplant' and ev.signup_open and (ev.signup_until is null or ev.signup_until > now())),
    'tournaments', coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', t.id, 'category', t.category, 'label', t.label, 'mode', t.mode, 'partner', t.partner, 'use_level', case when p_lead and t.use_level then true end,
        'final', t.final, 'play', t.play, 'starts_at', t.starts_at, 'max_players', t.max_players, 'sort', t.sort, 'pool', t.pool, 'clock_end', t.clock_end, 'clock_left', t.clock_left,
        'signed', (select count(*) from public.tour_entries e where e.tournament_id = t.id and e.status = 'angemeldet'),
        'courts', (select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name) order by u.o) from unnest(t.court_ids) with ordinality u(id, o) join public.tour_courts c on c.id = u.id),
        'planned', case when p_lead then t.courts end,
        'phases', (select jsonb_agg(jsonb_build_object('no', p.no, 'id', case when p_lead then p.id end, 'mode', p.mode, 'set', p.settings, 'teams', p.teams, 'seed', p.seed) order by p.no) from public.tour_phases p where p.tournament_id = t.id)))
        order by t.sort, t.starts_at) from public.tour_tournaments t where t.event_id = ev.id), '[]'::jsonb),
    'players', coalesce((select jsonb_agg(jsonb_strip_nulls(case when p_lead
        then jsonb_build_object('no', e.start_no, 't', e.tournament_id, 'name', sn.name, 'first_name', e.first_name, 'last_name', e.last_name, 'gender', e.gender, 'level', case when t.use_level then e.level end, 'status', e.status, 'in', e.checked_in_at is not null,
          'paid', e.paid, 'away', e.away, 'extra', e.extra, 'team', e.team_no)
        else jsonb_build_object('no', e.start_no, 't', e.tournament_id, 'name', sn.name,
          'status', e.status, 'in', e.checked_in_at is not null, 'away', e.away, 'extra', e.extra) end) order by e.start_no)
        from public.tour_entries e join public.tour_tournaments t on t.id = e.tournament_id join public.tour_short_names(ev.id) sn on sn.no = e.start_no
        where e.event_id = ev.id and (p_lead or ((t.play <> 'bereit' or exists (select 1 from public.tour_tournaments f where f.event_id = ev.id and e.start_no = any (f.pool))) and e.status = 'angemeldet'))), '[]'::jsonb),
    'matches', coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', m.id, 't', m.tournament_id, 'ph', p.no, 'k', m.key, 'kd', m.kind, 'rn', m.round_no, 'g', m.grp, 'kr', m.ko_round, 'p', m.pos,
        'a', m.a, 'b', m.b, 'ta', m.ta, 'tb', m.tb, 'av', nullif(m.a_void, false), 'bv', nullif(m.b_void, false), 'w', case when m.w_to is not null then jsonb_build_array(m.w_to, m.w_side) end,
        'c', m.court, 'cs', m.courts, 'cid', case when p_lead then m.court_id end, 's', m.status, 'x', m.sa, 'y', m.sb, 'st', m.sets, 'by', m.by_no, 'bs', m.by_side, 'rt', m.reported_at, 'at', m.started_at)) order by p.no, m.round_no nulls last, m.pos)
        from public.tour_matches m join public.tour_phases p on p.id = m.phase_id where m.event_id = ev.id), '[]'::jsonb),
    'courts', case when p_lead then (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'kind', c.kind, 'active', c.active) order by c.sort), '[]'::jsonb) from public.tour_courts c) end,
    'log', case when p_lead then (select coalesce(jsonb_agg(jsonb_build_object('at', x.at, 'who', x.who, 'what', x.what, 't', x.tournament_id) order by x.id desc), '[]'::jsonb) from (select * from public.tour_log where event_id = ev.id order by id desc limit 100) x) end)
  from public.tour_events ev where ev.id = p_event
$$;

-- ===================================================================== 5. Wer darf die neue Funktion aufrufen
revoke all on function public.tour_plan(uuid, uuid, jsonb, uuid[], boolean) from public, anon, authenticated;
grant execute on function public.tour_plan(uuid, uuid, jsonb, uuid[], boolean) to service_role;
grant execute on function public.tour_plan(uuid, uuid, jsonb, uuid[], boolean) to anon, authenticated;      -- Helfer haben kein Login; prüft zuerst tour_lead_ok()
