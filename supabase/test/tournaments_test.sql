-- TEST DATABASE ONLY – checks the rules of the tournament feature (access rights, waiting list, lists, check-in).
-- Run with:  scripts/test-db.sh test      Everything happens inside one transaction that is rolled back.
-- Needs the seed data (Aylin = manager, Lena = staff, Max = normal player).
\set ON_ERROR_STOP on
\set QUIET on
begin;
set local client_min_messages = notice;

create function pg_temp.act(p_email text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', case when p_email is null then '{"role":"anon"}'
    else json_build_object('email', p_email, 'role', 'authenticated')::text end, true);
end $$;
create function pg_temp.ok(p boolean, p_what text) returns void language plpgsql as $$
begin if p is distinct from true then raise exception 'TEST FEHLGESCHLAGEN: %', p_what; end if; raise notice 'ok  %', p_what; end $$;
-- runs a statement as a role and expects it to fail (with a message containing p_like)
create function pg_temp.fails(p_role text, p_sql text, p_like text, p_what text) returns void language plpgsql as $$
declare v text;
begin
  begin
    execute format('set local role %I', p_role); execute p_sql;
  exception when others then v := sqlerrm; end;
  execute 'reset role';
  if v is null then raise exception 'TEST FEHLGESCHLAGEN (hätte abgelehnt werden müssen): %', p_what; end if;
  if v not ilike '%' || p_like || '%' then raise exception 'TEST FEHLGESCHLAGEN: % – andere Meldung: %', p_what, v; end if;
  raise notice 'ok  %', p_what;
end $$;

-- ------------------------------------------------------------------ 1. Rechte
select pg_temp.act(null);
do $$
declare t record; v text; n int := 0;
begin
  -- as a guest, no table of the whole app may return a single row
  for t in select tablename from pg_tables where schemaname = 'public' loop
    v := null; n := 0;
    begin set local role anon; execute format('select count(*) from public.%I', t.tablename) into n; exception when insufficient_privilege then v := 'denied'; end;
    reset role;
    if v is null and n > 0 then raise exception 'TEST FEHLGESCHLAGEN: Gast liest % Zeilen aus %', n, t.tablename; end if;
  end loop;
  raise notice 'ok  Gast kann aus keiner Tabelle der App etwas lesen';
end $$;
select pg_temp.ok((select array_agg(p.proname::text order by p.proname) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname like 'tour\_%' and has_function_privilege('anon', p.oid, 'execute'))
  = array['tour_add_ko','tour_announce','tour_away','tour_cancel','tour_checkin','tour_checkin_all','tour_clock','tour_confirm','tour_edit','tour_finish','tour_helper_login','tour_lead','tour_lead_add',
    'tour_lead_entry','tour_list_get','tour_list_save','tour_list_teams','tour_live','tour_login','tour_logo','tour_me','tour_move_match','tour_next_round','tour_public','tour_reopen','tour_report',
    'tour_set_courts','tour_set_pool','tour_set_score','tour_set_teams','tour_signup','tour_start','tour_swap','tour_undo','tour_upcoming'],
  'Gäste dürfen genau die freigegebenen Turnier-Funktionen aufrufen');
-- Leitungs-Funktionen sind ohne Login erreichbar (Helfer). Jede muss ohne gültigen Schlüssel ablehnen.
do $$
declare f record; v text; v_args text;
begin
  for f in select p.oid, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public'
           and p.proname in ('tour_add_ko','tour_announce','tour_checkin_all','tour_clock','tour_finish','tour_lead','tour_lead_add','tour_lead_entry','tour_move_match','tour_next_round','tour_reopen','tour_set_courts',
             'tour_set_pool','tour_set_score','tour_set_teams','tour_start','tour_swap','tour_undo') loop
    select string_agg(case when t = 'uuid'::regtype and o = 1 then case when f.proname in ('tour_announce', 'tour_lead', 'tour_lead_entry') then quote_literal((select id from tour_events limit 1))
        when f.proname in ('tour_move_match', 'tour_set_score') then quote_literal(coalesce((select id from tour_matches limit 1), gen_random_uuid())) else quote_literal((select id from tour_tournaments limit 1)) end || '::uuid'
      when t = 'uuid'::regtype then quote_literal(gen_random_uuid()) || '::uuid' else 'null::' || format_type(t, null) end, ', ' order by o) into v_args from unnest((select proargtypes::oid[] from pg_proc where oid = f.oid)) with ordinality u(t, o);
    v := null;
    begin set local role anon; execute format('select public.%I(%s)', f.proname, v_args); exception when others then v := sqlerrm; end;
    reset role;
    if v is null or v !~ '(Kein Zugriff|gibt es nicht mehr)' then raise exception 'TEST FEHLGESCHLAGEN: % ohne Schlüssel: %', f.proname, coalesce(v, 'kein Fehler'); end if;
  end loop;
  raise notice 'ok  Leitungs-Funktionen lehnen ohne Helfer-Schlüssel ab';
end $$;
select pg_temp.ok(not exists (select 1 from information_schema.role_table_grants where table_schema = 'public' and table_name like 'tour\_%'
  and (grantee = 'anon' or (grantee = 'authenticated' and privilege_type <> 'SELECT'))), 'Tabellen: Gäste nichts, App nur lesen');

select pg_temp.fails('anon', 'select tour_overview()', 'permission denied', 'Gast darf die Turnierleitung nicht aufrufen');
select pg_temp.fails('anon', $$select tour_add(null, null, '{}', 'team')$$, 'permission denied', 'Gast darf interne Funktionen nicht aufrufen');
select pg_temp.act('max@example.com');
select pg_temp.fails('authenticated', 'select tour_overview()', 'Nur für Mitarbeiter', 'Normaler Spieler darf die Turnierleitung nicht aufrufen');
select pg_temp.act('lena@example.com');
select pg_temp.fails('authenticated', $$select tour_save_event(null, '{"title":"x","starts_at":"2099-01-01T10:00Z"}', '[{}]')$$, 'Nur Manager', 'Mitarbeiter ohne Managerrecht darf nichts anlegen');

-- ------------------------------------------------------------------ 2. Anlegen
select pg_temp.act('aylin@example.com');
set local role authenticated;
select tour_save_event(null, jsonb_build_object('title', 'Testturnier', 'starts_at', now() + interval '5 days', 'ends_at', now() + interval '5 days 4 hours'),
  jsonb_build_array(
    jsonb_build_object('category', 'offen', 'mode', 'americano', 'max_players', 4, 'level_min', 2, 'level_max', 3),
    jsonb_build_object('category', 'mixed', 'mode', 'americano', 'max_players', 4),
    jsonb_build_object('category', 'damen', 'mode', 'king', 'max_players', 8))) as ev \gset
reset role;
select slug, checkin_code as cc from tour_events where id = :'ev' \gset
select id as t_offen from tour_tournaments where event_id = :'ev' and category = 'offen' \gset
select id as t_mixed from tour_tournaments where event_id = :'ev' and category = 'mixed' \gset
select id as t_damen from tour_tournaments where event_id = :'ev' and category = 'damen' \gset
select pg_temp.fails('authenticated', format($$select tour_save_event(null, '{"title":"x","starts_at":"2099-01-01T10:00Z"}',
  (select jsonb_agg(jsonb_build_object('category','offen','mode','americano','max_players',8)) from generate_series(1,4)))$$), 'Höchstens 3', 'Mehr als 3 Turniere zur selben Zeit gehen nicht');

-- ------------------------------------------------------------------ 3. Anmeldung und Warteliste
select pg_temp.act(null);
set local role anon;
select tour_signup(:'slug', (select jsonb_agg(jsonb_build_object('first_name', 'Offen', 'last_name', 'P' || i, 'level', '2,5', 'tournament_id', :'t_offen')) from generate_series(1, 6) i), '0171 1', true) as r1 \gset
reset role;
select pg_temp.ok((select string_agg(x ->> 'status', ',') from jsonb_array_elements(:'r1'::jsonb) x) = 'angemeldet,angemeldet,angemeldet,angemeldet,warteliste,warteliste', '4 Plätze, der Rest kommt auf die Warteliste');
select pg_temp.ok((:'r1'::jsonb -> 5 ->> 'wait_pos') = '2', 'Wartelistenplatz stimmt');
select pg_temp.fails('anon', format($$select tour_signup(%L, '[{"first_name":"offen","last_name":"p1","level":"2.5","tournament_id":"%s"}]', null, true)$$, :'slug', :'t_offen'), 'schon eingetragen', 'Doppelte Anmeldung wird erkannt');
select pg_temp.fails('anon', format($$select tour_signup(%L, '[{"first_name":"A","last_name":"B","level":"2.5","tournament_id":"%s"}]', null, false)$$, :'slug', :'t_offen'), 'stimme zu', 'Ohne Zustimmung keine Anmeldung');
select pg_temp.fails('anon', format($$select tour_signup(%L, '[{"first_name":"A","last_name":"B","tournament_id":"%s"}]', null, true)$$, :'slug', :'t_offen'), 'Playtomic-Level', 'Level ist Pflicht, wenn das Turnier einen Bereich hat');
select pg_temp.fails('anon', format($$select tour_signup(%L, '[{"first_name":"A","last_name":"B","level":"9","tournament_id":"%s"}]', null, true)$$, :'slug', :'t_offen'), 'zwischen 0 und 7', 'Unmögliches Level wird abgelehnt');
select pg_temp.fails('anon', format($$select tour_signup(%L, '[{"first_name":"<b>A","last_name":"B","level":"2","tournament_id":"%s"}]', null, true)$$, :'slug', :'t_offen'), 'nur den Namen', 'Kein HTML im Namen');
select pg_temp.fails('anon', format($$select tour_signup(%L, '[{"first_name":"A","last_name":"B","gender":"m","tournament_id":"%s"}]', null, true)$$, :'slug', :'t_damen'), 'nur für Damen', 'Damen-Turnier nimmt keine Männer');

set local role anon;
select tour_cancel((:'r1'::jsonb -> 0 ->> 'token')::uuid) \g /dev/null
select tour_me(array[(:'r1'::jsonb -> 4 ->> 'token')::uuid, (:'r1'::jsonb -> 5 ->> 'token')::uuid]) as r2 \gset
reset role;
select pg_temp.ok((:'r2'::jsonb -> 0 ->> 'status') = 'angemeldet' and (:'r2'::jsonb -> 1 ->> 'wait_pos') = '1', 'Nach einer Abmeldung rückt der Erste der Warteliste nach');
select pg_temp.ok(not (tour_public(:'slug')::text ilike '%P1%'), 'Die öffentliche Seite verrät keine Namen');

-- Mixed: je zur Hälfte
set local role anon;
select tour_signup(:'slug', (select jsonb_agg(jsonb_build_object('first_name', 'Mix', 'last_name', g || i, 'gender', g, 'tournament_id', :'t_mixed') order by g, i) from generate_series(1, 3) i, unnest(array['m', 'w']) g where g = 'm' or i < 2), null, true) as r3 \gset
reset role;
select pg_temp.ok((select string_agg((x ->> 'gender') || ':' || (x ->> 'status'), ',') from jsonb_array_elements(:'r3'::jsonb) x) = 'm:angemeldet,m:angemeldet,m:warteliste,w:angemeldet', 'Mixed: 2 Männer passen, der dritte wartet, Frauen haben eigene Plätze');

-- ------------------------------------------------------------------ 4. Listen-Link
select pg_temp.act('aylin@example.com');
set local role authenticated;
select tour_save_list(null, :'t_damen', 'Firma Test', 6) as l \gset
reset role;
select token as lt from tour_lists where id = :'l' \gset
select pg_temp.ok(tour_free(:'t_damen') = 2, 'Eine Liste reserviert ihre Plätze');
select pg_temp.fails('authenticated', format($$select tour_save_list(null, %L, 'Zu groß', 3)$$, :'t_damen'), 'nur noch 2', 'Mehr reservieren als frei ist geht nicht');
select pg_temp.act(null);
set local role anon;
select tour_list_save(:'lt', 0, '[{"first_name":"Anna","last_name":"A","level":"1"},{"first_name":"Bea","last_name":"B"},{"first_name":"Cleo","last_name":"C"}]', true) as r4 \gset
reset role;
select pg_temp.ok(jsonb_array_length(:'r4'::jsonb -> 'people') = 3 and (:'r4'::jsonb ->> 'version') = '1', 'Liste gespeichert');
select pg_temp.fails('anon', format($$select tour_list_save(%L, 0, '[]', true)$$, :'lt'), 'inzwischen geändert', 'Veralteter Stand überschreibt nichts');
set local role anon;
select tour_list_save(:'lt', 1, jsonb_build_array((:'r4'::jsonb #> '{people,0}') || '{"last_name":"Neu"}', :'r4'::jsonb #> '{people,2}', '{"first_name":"Dora","last_name":"D"}'::jsonb), true) as r5 \gset
reset role;
select pg_temp.ok((select string_agg((x ->> 'first_name') || ' ' || (x ->> 'last_name'), ', ') from jsonb_array_elements(:'r5'::jsonb -> 'people') x) = 'Anna Neu, Cleo C, Dora D', 'Liste: ändern, entfernen und ergänzen');
select pg_temp.fails('anon', format($$select tour_list_save(%L, 2, (select jsonb_agg(jsonb_build_object('first_name','X','last_name',i::text)) from generate_series(1,7) i), true)$$, :'lt'), 'nur 6 Plätze', 'Nicht mehr Personen als Plätze');
select pg_temp.act('aylin@example.com');
set local role authenticated; select tour_save_list(:'l', null, 'Firma Test', 6, true) \g /dev/null
reset role;
select pg_temp.ok(tour_free(:'t_damen') = 5, 'Geschlossene Liste gibt freie Plätze zurück');
select pg_temp.fails('anon', format($$select tour_list_save(%L, 2, '[]', true)$$, :'lt'), 'geschlossen', 'Geschlossene Liste lässt sich nicht mehr ändern');

-- ------------------------------------------------------------------ 5. Code, Check-in, Turnierleitung
select pg_temp.act(null);
set local role anon;
select tour_login(:'slug', 2, 'xxxx') as b1, tour_login(:'slug', 2, 'xxxx') as b2, tour_login(:'slug', 2, 'xxxx') as b3, tour_login(:'slug', 2, 'xxxx') as b4 \gset
select tour_login(:'slug', 2, 'xxxx') as b5 \gset
select tour_login(:'slug', 2, :'r1'::jsonb -> 1 ->> 'code') as b6, tour_login(:'slug', 3, :'r1'::jsonb -> 2 ->> 'code') as b7 \gset
reset role;
select pg_temp.ok((:'b5'::jsonb ->> 'locked')::boolean and not (:'b6'::jsonb ->> 'ok')::boolean, 'Nach 5 falschen Codes ist der Zugang gesperrt');
select pg_temp.ok((:'b7'::jsonb ->> 'ok')::boolean, 'Startnummer und Code öffnen die Anmeldung auf einem anderen Handy');
select pg_temp.fails('anon', format($$select tour_checkin(%L, 'falsch')$$, :'r1'::jsonb -> 1 ->> 'token'), 'QR-Code in der Halle', 'Check-in braucht den Code aus der Halle');
select pg_temp.fails('anon', format($$select tour_checkin(%L, %L)$$, :'r1'::jsonb -> 1 ->> 'token', :'cc'), 'am Turniertag', 'Check-in erst am Turniertag');
update tour_events set starts_at = now() + interval '1 minute', ends_at = now() + interval '3 hours' where id = :'ev';
update tour_tournaments set starts_at = now() + interval '1 minute' where event_id = :'ev';
set local role anon; select tour_checkin((:'r1'::jsonb -> 1 ->> 'token')::uuid, :'cc') as c1 \gset
reset role;
select pg_temp.ok((:'c1'::jsonb ->> 'checked_in')::boolean, 'Check-in am Turniertag');
select pg_temp.fails('anon', format($$select tour_checkin(%L, %L)$$, :'r1'::jsonb -> 5 ->> 'token', :'cc'), 'Warteliste', 'Wer auf der Warteliste steht, kann nicht einchecken');
set local role anon; select tour_signup(:'slug', jsonb_build_array(jsonb_build_object('first_name', 'Vor', 'last_name', 'Ort', 'tournament_id', :'t_damen')), null, true, :'cc') as c2 \gset
reset role;
select pg_temp.ok((:'c2'::jsonb -> 0 ->> 'checked_in')::boolean, 'Anmeldung über den QR-Code in der Halle checkt gleich ein');

select pg_temp.act('lena@example.com');
select id as wid from tour_entries where event_id = :'ev' and status = 'warteliste' and tournament_id = :'t_offen' limit 1 \gset
select pg_temp.fails('authenticated', format($$select tour_update_entry(%L, '{"checked_in":true}')$$, :'wid'), 'nachrücken', 'Warteliste erst nachrücken lassen');
set local role authenticated;
select tour_update_entry(:'wid', '{"status":"angemeldet"}'), tour_update_entry(:'wid', '{"checked_in":true,"paid":true}'), tour_staff_add(:'t_offen', '[{"first_name":"Ohne","last_name":"Handy"}]', true) \g /dev/null
select tour_overview() as o \gset
reset role;
select pg_temp.ok((select checked_in_at is not null and paid from tour_entries where id = :'wid'), 'Mitarbeiter: nachrücken, einchecken, bezahlt');
select pg_temp.ok((select (t ->> 'signed') = '6' from jsonb_array_elements(:'o'::jsonb) e, jsonb_array_elements(e -> 'tournaments') t where t ->> 'id' = :'t_offen'), 'Übersicht zählt richtig');
select pg_temp.ok((select count(*) = count(distinct start_no) from tour_entries where event_id = :'ev'), 'Startnummern sind eindeutig');

-- ------------------------------------------------------------------ 6. Aufräumen
update tour_events set starts_at = now() - interval '40 days', ends_at = now() - interval '39 days' where id = :'ev';
select tour_cleanup() \g /dev/null
select pg_temp.ok((select bool_and(contact is null) and bool_or(first_name = 'Offen') from tour_entries where event_id = :'ev'), 'Nach 30 Tagen sind Kontaktdaten weg, Namen noch da');
update tour_events set starts_at = now() - interval '800 days', ends_at = now() - interval '799 days' where id = :'ev';
select tour_cleanup() \g /dev/null
select pg_temp.ok((select bool_and(first_name = 'Spieler') from tour_entries where event_id = :'ev'), 'Nach 2 Jahren sind die Namen weg');

rollback;
\echo 'Alle Turnier-Tests bestanden.'
