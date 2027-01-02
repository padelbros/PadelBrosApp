-- TEST DATABASE ONLY – checks the match play of the tournament feature: scores, rounds, knockout, helper link, final, teams.
-- Run with:  scripts/test-db.sh test      Everything happens inside one transaction that is rolled back.
-- Needs the seed data (Aylin = manager).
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

-- short access to a match by its key
create function pg_temp.m(p_t uuid, p_key text) returns public.tour_matches language sql as $$ select m.* from tour_matches m join tour_phases p on p.id = m.phase_id where m.tournament_id = p_t and m.key = p_key order by p.no desc limit 1 $$;
create function pg_temp.tk(p_ev uuid, p_no int) returns uuid language sql as $$ select token from tour_entries where event_id = p_ev and start_no = p_no $$;

-- ------------------------------------------------------------------ Ein Abend mit drei Turnieren und einem Finale
select pg_temp.act('aylin@example.com');
select tour_save_event(null, jsonb_build_object('title', 'Test Spielbetrieb', 'starts_at', now() - interval '10 minutes', 'ends_at', now() + interval '5 hours', 'listed', false),
  replace('[{"category":"offen","mode":"americano","max_players":12,"courts":2},{"category":"offen","mode":"ko","partner":"fest","max_players":8,"courts":2},{"category":"offen","mode":"ko","partner":"fest","max_players":6,"courts":1},{"category":"offen","mode":"ko","final":true,"max_players":200,"courts":2,"starts_at":"FIN"}]', 'FIN', (now() + interval '3 hours')::text)::jsonb) as ev \gset
select slug from tour_events where id = :'ev' \gset
select (array_agg(id order by sort))[1] as t1, (array_agg(id order by sort))[2] as t2, (array_agg(id order by sort))[3] as t3, (array_agg(id order by sort))[4] as tf from tour_tournaments where event_id = :'ev' \gset
select (array_agg(id order by sort))[1] as c1, (array_agg(id order by sort))[2] as c2, (array_agg(id order by sort))[3] as c3, (array_agg(id order by sort))[4] as c4 from tour_courts where active and kind = 'double' \gset
select tour_staff_add(:'t1', (select jsonb_agg(jsonb_build_object('first_name', 'Spieler', 'last_name', 'Num' || i, 'level', 3)) from generate_series(1, 9) i)) \g /dev/null
select tour_staff_add(:'t2', (select jsonb_agg(jsonb_build_object('first_name', 'Team', 'last_name', 'Num' || i, 'level', 3, 'team', 'z' || ((i + 1) / 2))) from generate_series(1, 8) i)) \g /dev/null
select tour_checkin_all(:'t1', null) \g /dev/null
select tour_checkin_all(:'t2', null) \g /dev/null

-- ------------------------------------------------------------------ 1. Runden und Ergebnisse
select tour_start(:'t1', null, 1, 'americano', '{"score":{"type":"sum","points":21},"rounds":4}', '[]', 1, array[:'c1', :'c2']::uuid[],
  jsonb_build_array(jsonb_build_object('k','r1-1','kd','runde','rn',1,'p',1,'a','[1,2]'::jsonb,'b','[3,4]'::jsonb,'court',:'c1'), jsonb_build_object('k','r1-2','kd','runde','rn',1,'p',2,'a','[5,6]'::jsonb,'b','[7,8]'::jsonb,'court',:'c2'))) \g /dev/null
select pg_temp.fails('authenticated', format('select tour_start(%L, null, 1, ''americano'', ''{}'', ''[]'', 1, array[%L]::uuid[], ''[]'')', :'t1', :'c1'), 'schon jemand anderes', 'Zwei Personen können nicht gleichzeitig starten');
select id as m1 from pg_temp.m(:'t1', 'r1-1') \gset
select id as m2 from pg_temp.m(:'t1', 'r1-2') \gset
select pg_temp.tk(:'ev', 1) as p1, pg_temp.tk(:'ev', 2) as p2, pg_temp.tk(:'ev', 3) as p3, pg_temp.tk(:'ev', 5) as p5, pg_temp.tk(:'ev', 7) as p7, pg_temp.tk(:'ev', 9) as p9 \gset
select pg_temp.act(null);
select pg_temp.fails('anon', format('select tour_report(%L, %L, 13, 8)', :'p5', :'m1'), 'nicht dein Spiel', 'Nur wer mitspielt, darf melden');
select pg_temp.fails('anon', format('select tour_report(%L, %L, 13, 9)', :'p1', :'m1'), '21 Punkte', 'Falsche Punktsumme wird abgelehnt');
set local role anon; select tour_report(:'p1', :'m1', 13, 8) \g /dev/null
reset role;
select pg_temp.ok((select status = 'gemeldet' and by_no = 1 from pg_temp.m(:'t1', 'r1-1')), 'Gemeldetes Ergebnis wartet auf das andere Team');
select pg_temp.fails('anon', format('select tour_confirm(%L, %L, true)', :'p2', :'m1'), 'andere Team', 'Der eigene Partner kann nicht bestätigen');
set local role anon; select tour_confirm(:'p3', :'m1', true) \g /dev/null
reset role;
select pg_temp.ok((select status = 'fertig' and sa = 13 and sb = 8 from pg_temp.m(:'t1', 'r1-1')), 'Bestätigung vom anderen Team macht es fest');
select pg_temp.fails('anon', format('select tour_report(%L, %L, 1, 20)', :'p3', :'m1'), 'steht schon fest', 'Ein festes Ergebnis kann kein Spieler ändern');
set local role anon; select tour_report(:'p5', :'m2', 11, 10) \g /dev/null
select tour_report(:'p7', :'m2', 10, 11) \g /dev/null
reset role;
select pg_temp.ok((select status = 'strittig' from pg_temp.m(:'t1', 'r1-2')), 'Zwei verschiedene Meldungen: das Spiel ist strittig');
select pg_temp.act('aylin@example.com');
select pg_temp.fails('authenticated', format('select tour_next_round(%L, null, 2, ''[]'')', :'t1'), 'fehlen noch', 'Keine nächste Runde, solange ein Ergebnis strittig ist');
select tour_set_score(:'m2', null, 11, 10) \g /dev/null
select tour_next_round(:'t1', null, 2, jsonb_build_array(jsonb_build_object('k','r2-1','kd','runde','rn',2,'p',1,'a','[9,1]'::jsonb,'b','[5,3]'::jsonb,'court',:'c1'), jsonb_build_object('k','r2-2','kd','runde','rn',2,'p',2,'a','[2,6]'::jsonb,'b','[4,7]'::jsonb,'court',:'c2'))) \g /dev/null
select pg_temp.fails('authenticated', format('select tour_next_round(%L, null, 2, ''[]'')', :'t1'), 'schon jemand anderes', 'Dieselbe Runde startet nicht zweimal');
select pg_temp.fails('authenticated', format('select tour_next_round(%L, null, 3, %L, true)', :'t1', jsonb_build_array(jsonb_build_object('k','r3-1','kd','runde','rn',3,'p',1,'a','[1,2]'::jsonb,'b','[2,3]'::jsonb,'court',:'c1'))), 'doppelt', 'Niemand steht in einer Runde auf zwei Feldern');
select pg_temp.ok((select status = 'laeuft' from pg_temp.m(:'t1', 'r2-1')), 'Eine abgelehnte Runde ändert nichts am laufenden Spiel');
select tour_set_score((pg_temp.m(:'t1', 'r1-1')).id, null, 12, 9) \g /dev/null
select pg_temp.ok((select sa = 12 and status = 'fertig' from pg_temp.m(:'t1', 'r1-1')) and (select what like '%vorher 13:8%' from tour_log where event_id = :'ev' order by id desc limit 1), 'Die Leitung kann korrigieren, das Protokoll nennt den alten Stand');
-- 2 Minuten ohne Widerspruch
select id as m3 from pg_temp.m(:'t1', 'r2-1') \gset
set local role anon; select tour_report(:'p9', :'m3', 20, 1) \g /dev/null
reset role;
update tour_matches set reported_at = now() - interval '3 minutes' where tournament_id = :'t1' and key = 'r2-1';
select tour_live(:'slug') \g /dev/null
select pg_temp.ok((select status = 'fertig' and sa = 20 from pg_temp.m(:'t1', 'r2-1')), 'Ohne Widerspruch zählt ein Ergebnis nach 2 Minuten');
-- Tauschen, weggehen, ohne Wertung
select tour_swap(:'t1', null, 2, 8) \g /dev/null
select pg_temp.ok((select a = array[8, 6] from pg_temp.m(:'t1', 'r2-2')) and (select a = array[5, 6] and b = array[7, 8] from pg_temp.m(:'t1', 'r1-2')), 'Tauschen ändert das laufende Spiel, gespielte Spiele bleiben');
select tour_move_match((pg_temp.m(:'t1', 'r2-2')).id, null, null, true) \g /dev/null
select pg_temp.ok((select status = 'abgebrochen' from pg_temp.m(:'t1', 'r2-2')), 'Ein Spiel lässt sich ohne Wertung beenden');
set local role anon; select tour_away(:'p1', true) \g /dev/null
reset role;
select pg_temp.ok((select away from tour_entries where event_id = :'ev' and start_no = 1), '„Ich muss los“ kommt bei der Leitung an');
select tour_undo(:'t1', null) \g /dev/null
select pg_temp.ok((select max(round_no) = 1 from tour_matches where tournament_id = :'t1'), 'Zurücknehmen löscht nur die letzte Runde');

-- ------------------------------------------------------------------ 2. KO: aufrücken, Platz 3, korrigieren
select pg_temp.fails('authenticated', format('select tour_start(%L, null, 1, ''ko'', ''{}'', ''[]'', 1, array[%L]::uuid[], ''[]'')', :'t2', :'c2'), 'anderen Turnier', 'Ein Feld gehört immer nur zu einem laufenden Turnier');
select tour_start(:'t2', null, 1, 'ko', '{"score":{"type":"sum","points":21},"third":true}', '[[10,11],[12,13],[14,15],[16,17]]', 1, array[:'c3', :'c4']::uuid[],
  '[{"k":"h1","kd":"ko","kr":4,"p":1,"ta":1,"tb":4,"a":[10,11],"b":[16,17],"w":["f","a"],"la":["p","a"],"lb":["p","a"]},{"k":"h2","kd":"ko","kr":4,"p":2,"ta":2,"tb":3,"a":[12,13],"b":[14,15],"w":["f","b"],"la":["p","b"],"lb":["p","b"]},{"k":"p","kd":"platz3","kr":2,"p":3},{"k":"f","kd":"ko","kr":2,"p":4}]') \g /dev/null
select pg_temp.ok((select bool_and(status = 'laeuft' and court is not null) from tour_matches where tournament_id = :'t2' and key in ('h1', 'h2')), 'Freie Felder füllen sich von allein');
select pg_temp.fails('authenticated', format('select tour_set_score(%L, null, 10, 10)', (pg_temp.m(:'t2', 'h1')).id), 'Unentschieden', 'Im KO gibt es kein Unentschieden');
select tour_set_score((pg_temp.m(:'t2', 'h1')).id, null, 15, 6) \g /dev/null
select tour_set_score((pg_temp.m(:'t2', 'h2')).id, null, 5, 16) \g /dev/null
select pg_temp.ok((select a = array[10, 11] and b = array[14, 15] and status = 'laeuft' from pg_temp.m(:'t2', 'f')) and (select a = array[16, 17] and b = array[12, 13] and status = 'laeuft' from pg_temp.m(:'t2', 'p')), 'Sieger stehen im Finale, Verlierer spielen um Platz 3');
select tour_set_score((pg_temp.m(:'t2', 'h1')).id, null, 6, 15) \g /dev/null
select pg_temp.ok((select a = array[16, 17] from pg_temp.m(:'t2', 'f')) and (select a = array[10, 11] from pg_temp.m(:'t2', 'p')), 'Korrektur im Halbfinale tauscht die Teams in den nächsten Spielen');
select tour_set_score((pg_temp.m(:'t2', 'f')).id, null, 12, 9) \g /dev/null
select pg_temp.fails('authenticated', format('select tour_set_score(%L, null, 15, 6)', (pg_temp.m(:'t2', 'h1')).id), 'nächste Spiel', 'Steht das nächste Ergebnis, ist das Spiel davor fest');
select pg_temp.fails('authenticated', format('select tour_move_match(%L, null, null, true)', (pg_temp.m(:'t2', 'p')).id), 'braucht ein Ergebnis', 'KO-Spiele enden nicht ohne Wertung');
select tour_set_score((pg_temp.m(:'t2', 'p')).id, null, 11, 10) \g /dev/null
select tour_finish(:'t2', null, '[{"no":16,"rank":1,"games":2,"wins":2,"pts":27},{"no":17,"rank":1,"games":2,"wins":2,"pts":27},{"no":999,"rank":2}]') \g /dev/null
select pg_temp.ok((select count(*) = 2 from tour_results where tournament_id = :'t2') and (select play = 'fertig' from tour_tournaments where id = :'t2'), 'Beenden speichert den Endstand, unbekannte Nummern fallen raus');
select pg_temp.ok((select (x ->> 'wins')::int = 1 and (x ->> 'games')::int = 2 from jsonb_array_elements(tour_stats(30)) x where x ->> 'name' = 'Team Num7'), 'Der Endstand steht in der Statistik');
select tour_reopen(:'t2', null) \g /dev/null
select pg_temp.ok((select play = 'laeuft' from tour_tournaments where id = :'t2') and not exists (select 1 from tour_results where tournament_id = :'t2'), 'Ein beendetes Turnier lässt sich wieder öffnen');

-- ------------------------------------------------------------------ 3. Zählweise mit Sätzen
do $$
declare v text; s jsonb := '{"type":"sets","sets":3,"games":6}'; r record;
begin
  if tour_check_score(s, null, null, '[[6,4],[3,6],[10,8]]', true) <> array[2, 1] or tour_check_score(s, null, null, '[[7,5],[7,6]]', true) <> array[2, 0] then raise exception 'TEST FEHLGESCHLAGEN: gültige Sätze'; end if;
  for r in select * from (values ('[[6,5],[6,4]]'), ('[[6,4]]'), ('[[6,4],[6,3],[10,2]]'), ('[[6,4],[3,6],[9,7]]'), ('[[8,6],[6,1]]'), ('[]')) x(q) loop
    v := null; begin perform tour_check_score(s, null, null, r.q::jsonb, true); exception when others then v := sqlerrm; end;
    if v is null then raise exception 'TEST FEHLGESCHLAGEN: Sätze % hätten abgelehnt werden müssen', r.q; end if;
  end loop;
  raise notice 'ok  Sätze: gültige werden gezählt, unmögliche abgelehnt';
end $$;

-- ------------------------------------------------------------------ 4. Feste Teams und Warteliste
select tour_signup(:'slug', jsonb_build_array(jsonb_build_object('first_name','Lea','last_name','Eins','gender','w','level',3,'tournament_id',:'t3','team','a'), jsonb_build_object('first_name','Tom','last_name','Eins','gender','m','level',3,'tournament_id',:'t3','team','a')), null, true) \g /dev/null
select pg_temp.ok((select count(distinct team_no) = 1 and count(team_no) = 2 from tour_entries where tournament_id = :'t3'), 'Zu zweit angemeldet: beide sind ein Team');
select tour_signup(:'slug', jsonb_build_array(jsonb_build_object('first_name','Solo','last_name',x,'gender','w','level',3,'tournament_id',:'t3')), null, true) from unnest(array['Drei','Vier','Fünf']) x \g /dev/null
select tour_signup(:'slug', jsonb_build_array(jsonb_build_object('first_name','Pia','last_name','Paar','gender','w','level',3,'tournament_id',:'t3','team','b'), jsonb_build_object('first_name','Max','last_name','Paar','gender','m','level',3,'tournament_id',:'t3','team','b')), null, true) \g /dev/null
select pg_temp.ok((select bool_and(status = 'warteliste') and count(*) = 2 from tour_entries where tournament_id = :'t3' and last_name = 'Paar'), 'Passt nur noch einer rein, wartet das ganze Team');
select pg_temp.fails('anon', format('select tour_signup(%L, %L, null, true)', :'slug', jsonb_build_array(jsonb_build_object('first_name','Eva','last_name','Final','gender','w','level',3,'tournament_id',:'tf'))), 'läuft schon', 'Für das Finale kann sich niemand selbst anmelden');

-- ------------------------------------------------------------------ 5. Helfer-Link
select tour_save_helper(:'ev', null, 'Kim') as h \gset
select token as ht, pin as hp, key as hk from tour_helpers where id = :'h' \gset
select pg_temp.act(null);
set local role anon;
select pg_temp.ok((tour_helper_login(:'ht', :'hp') ->> 'key')::uuid = :'hk', 'Link und PIN zusammen öffnen die Leitung');
select pg_temp.ok((tour_lead(:'ev', :'hk') -> 'tournaments') is not null, 'Der Helfer sieht den Spielbetrieb');
select tour_announce(:'ev', :'hk', 'Gleich geht es weiter') \g /dev/null
reset role;
select pg_temp.fails('anon', format('select tour_detail(%L)', :'ev'), 'permission denied', 'Der Helfer kommt nicht an Kontaktdaten und App-Funktionen');
select pg_temp.fails('anon', format('select tour_lead(%L, %L)', (select id from tour_events where id <> :'ev' limit 1), :'hk'), 'Kein Zugriff', 'Der Zugang gilt nur für dieses eine Turnier');
select pg_temp.ok(not (tour_lead(:'ev', :'hk')::text ~ '"(contact|token|pin|checkin_code)"'), 'Die Leitung am Helfer-Link sieht keine Kontakte, Links oder PINs');
select tour_helper_login(:'ht', 'x') from generate_series(1, 5) \g /dev/null
select pg_temp.ok((tour_helper_login(:'ht', :'hp') ->> 'locked')::boolean, 'Nach 5 falschen PINs ist der Link gesperrt');
select pg_temp.act('aylin@example.com');
select tour_save_helper(:'ev', :'h', 'Kim', false) \g /dev/null
select pg_temp.act(null);
select pg_temp.fails('anon', format('select tour_lead(%L, %L)', :'ev', :'hk'), 'Kein Zugriff', 'Beendeter Zugang: auch ein offenes Handy kommt nicht mehr rein');

-- ------------------------------------------------------------------ 6. Was alle sehen dürfen
set local role anon; select tour_live(:'slug')::text as pub \gset
reset role;
select pg_temp.ok(:'pub' !~ '"(level|contact|token|pin|key|checkin_code|paid)"' and (:'pub'::jsonb -> 'log') in ('null'::jsonb) and :'pub' !~ 'Num1"', 'Handy und Beamer bekommen keine Level, Kontakte, Links oder vollen Nachnamen');
select pg_temp.ok((tour_live(:'slug', (:'pub'::jsonb ->> 'v')::bigint) - 'v' - 'now') = '{}'::jsonb, 'Ohne Änderung kommt nur die Uhrzeit zurück');
update tour_events set starts_at = now() - interval '40 days', ends_at = now() - interval '39 days' where id = :'ev';
select pg_temp.ok((tour_live(:'slug') ->> 'gone')::boolean, 'Nach 30 Tagen ist das Turnier öffentlich nicht mehr zu sehen');

rollback;
\echo 'Alle Tests für den Spielbetrieb bestanden.'
