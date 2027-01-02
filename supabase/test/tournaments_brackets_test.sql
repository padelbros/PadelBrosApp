-- TEST DATABASE ONLY – checks own courts per group, changing the schedule, gold/silver/bronze, one point, optional level.
-- Run with:  scripts/test-db.sh test      Everything happens inside one transaction that is rolled back.
-- Needs the seed data (Aylin = manager, Lena = staff, Max = player).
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

-- Welches Spiel läuft wo? „Feld 1=g1-1“
create function pg_temp.live(p_t uuid) returns text language sql as $$ select string_agg(c.sort || '=' || m.key, ' ' order by c.sort) from tour_matches m join tour_courts c on c.id = m.court_id where m.tournament_id = p_t and m.status = 'laeuft' $$;

-- ------------------------------------------------------------------ 1. Level nur, wenn eingeschaltet
select pg_temp.act('aylin@example.com');
set local role authenticated;
select tour_save_event(null, jsonb_build_object('title', 'Test Gruppen', 'starts_at', now(), 'ends_at', now() + interval '5 hours', 'signup_open', false),
  '[{"category":"offen","label":"A","mode":"gruppen_ko","partner":"fest","max_players":24,"courts":3},{"category":"offen","label":"B","mode":"onepoint","partner":"einzeln","use_level":true,"max_players":8,"courts":1}]') as ev \gset
reset role;
select slug from tour_events where id = :'ev' \gset
select (array_agg(id order by sort))[1] as t1, (array_agg(id order by sort))[2] as t2 from tour_tournaments where event_id = :'ev' \gset
set local role authenticated;
select tour_save_names(:'t1', 24, (select jsonb_agg(jsonb_build_object('first_name', 'Spieler ' || chr(64 + i), 'level', '3,5', 'team', 't' || ((i - 1) / 2))) from generate_series(1, 24) i)) as n \gset
select tour_save_names(:'t2', 8, '[{"first_name":"Una","level":"2,4"},{"first_name":"Vera","level":""},{"first_name":"Wim"},{"first_name":"Xaver"}]') as m \gset
reset role;
select pg_temp.ok(:n = 24 and not exists (select 1 from tour_entries where tournament_id = :'t1' and level is not null), 'Ohne Schalter wird kein Level gespeichert');
select pg_temp.ok((select string_agg(coalesce(level::text, '-'), ' ' order by start_no) from tour_entries where tournament_id = :'t2') = '2.40 - - -', 'Mit Schalter wird das Level gespeichert, es darf fehlen');
select pg_temp.fails('authenticated', format($$select tour_save_names(%L, 8, '[{"first_name":"Yves","level":"9"}]')$$, :'t2'), 'zwischen 0 und 7', 'Ein unmögliches Level wird abgelehnt');
select pg_temp.ok((select bool_and(case when x ->> 'id' = :'t2' then (x ->> 'use_level')::boolean else x -> 'use_level' is null end) from jsonb_array_elements(tour_state(:'ev', true) -> 'tournaments') x)
  and tour_state(:'ev', true)::text like '%"level": 2.4%', 'Die Turnierleitung sieht das Level');
select tour_checkin_all(:'t1', null), tour_checkin_all(:'t2', null) \g /dev/null
select pg_temp.ok(tour_live(:'slug')::text not like '%"level"%' and tour_public(:'slug')::text not like '%2.4%', 'Gäste und Beamer sehen nie ein Level');

-- ------------------------------------------------------------------ 2. Jede Gruppe auf ihrem Feld
select array_agg(id order by sort) as cs, (array_agg(id order by sort))[1] as c1, (array_agg(id order by sort))[2] as c2, (array_agg(id order by sort))[3] as c3, (array_agg(id order by sort))[4] as c4 from (select * from tour_courts where kind = 'double' and active order by sort limit 4) x \gset
-- 3 Gruppen mit 4 Teams, jeder gegen jeden. Team n = Startnummern 2n-1 und 2n. own = Gruppe g nur auf Feld g
create function pg_temp.games(p_own uuid[]) returns jsonb language sql as $$
  select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('k', 'g' || g || '-' || r, 'kd', 'gruppe', 'g', g, 'p', (r - 1) * 3 + g - 1, 'ta', (g - 1) * 4 + a, 'tb', (g - 1) * 4 + b,
    'a', jsonb_build_array(((g - 1) * 4 + a) * 2 - 1, ((g - 1) * 4 + a) * 2), 'b', jsonb_build_array(((g - 1) * 4 + b) * 2 - 1, ((g - 1) * 4 + b) * 2),
    'cs', case when p_own is not null then jsonb_build_array(p_own[g]) end)) order by r, g)
  from generate_series(1, 3) g, (values (1, 1, 4), (2, 2, 3), (3, 4, 2), (4, 3, 1), (5, 1, 2), (6, 3, 4)) v(r, a, b) $$;
create function pg_temp.teams() returns jsonb language sql as $$ select jsonb_agg(jsonb_build_array(2 * i - 1, 2 * i) order by i) from generate_series(1, 12) i $$;
select tour_start(:'t1', null, 1, 'gruppen_ko', '{"score":{"type":"time","minutes":15},"adv":2,"cups":3,"groups":3}', pg_temp.teams(), 1, (:'cs'::uuid[])[1:3], pg_temp.games((:'cs'::uuid[])[1:3])) \g /dev/null
select pg_temp.ok(pg_temp.live(:'t1') = '1=g1-1 2=g2-1 3=g3-1', 'Start: auf jedem Feld spielt eine andere Gruppe');
select id as m1 from tour_matches where tournament_id = :'t1' and key = 'g1-1' \gset
select tour_set_score(:'m1', null, 9, 7) \g /dev/null
select pg_temp.ok(pg_temp.live(:'t1') = '1=g1-2 2=g2-1 3=g3-1', 'Ein freies Feld nimmt nur Spiele seiner Gruppe, auch wenn andere vorher dran wären');
select pg_temp.ok(tour_live(:'slug') -> 'matches' -> 1 -> 'cs' -> 0 is not null, 'Handys und Beamer erfahren, auf welchem Feld eine Gruppe spielt');
select tour_set_courts(:'t1', null, array[:'c1', :'c2']::uuid[]) \g /dev/null
update tour_matches set status = 'wartet', court_id = null, court = null where tournament_id = :'t1' and status = 'laeuft' and key <> 'g1-2';
select tour_assign(:'t1') \g /dev/null
select pg_temp.ok(pg_temp.live(:'t1') = '1=g1-2 2=g2-1', 'Zwei Felder übrig: Gruppe B bleibt auf ihrem Feld');
select id as m2 from tour_matches where tournament_id = :'t1' and key = 'g1-2' \gset
select tour_set_score(:'m2', null, 9, 7) \g /dev/null
select pg_temp.ok((select grp from tour_matches where tournament_id = :'t1' and status = 'laeuft' and court_id = :'c1') = 3, 'Ist das Feld einer Gruppe weg, spielt sie auf jedem freien Feld weiter');
select tour_undo(:'t1', null) \g /dev/null

-- ------------------------------------------------------------------ 3. Spielplan ändern, während das Turnier läuft
select tour_start(:'t1', null, 1, 'gruppen_ko', '{"score":{"type":"time","minutes":15},"adv":2}', pg_temp.teams(), 1, (:'cs'::uuid[])[1:3], (select jsonb_agg(x || jsonb_build_object('p', case when x ->> 'k' = 'g1-1' then 0 when x ->> 'k' = 'g1-2' then 1 when x ->> 'k' = 'g2-1' then 2 when x ->> 'k' = 'g3-1' then 3 else (x ->> 'p')::int + 4 end)) from jsonb_array_elements(pg_temp.games(null)) x)) \g /dev/null
select pg_temp.ok(pg_temp.live(:'t1') = '1=g1-1 2=g1-2 3=g2-1', 'Ausgangslage wie im Screenshot: Gruppe A spielt auf Feld 1 und 2');
select tour_plan(:'t1', null, jsonb_build_object('1', jsonb_build_array(:'c1'), '2', jsonb_build_array(:'c2'), '3', jsonb_build_array(:'c3')), null, false) \g /dev/null
select pg_temp.ok(pg_temp.live(:'t1') = '1=g1-1 2=g1-2 3=g2-1' and (select bool_and(courts = array[(:'cs'::uuid[])[grp]]) from tour_matches where tournament_id = :'t1'), 'Felder zuteilen, laufende Spiele bleiben erst einmal stehen');
select tour_plan(:'t1', null, null, null, true) \g /dev/null
select pg_temp.ok(pg_temp.live(:'t1') = '1=g1-1 2=g2-1 3=g3-1', 'Gleich umlegen: Jede Gruppe spielt auf ihrem Feld');
select pg_temp.ok((select status = 'wartet' and court is null and started_at is null from tour_matches where tournament_id = :'t1' and key = 'g1-2'), 'Das zweite Spiel von Gruppe A wartet wieder');
select array_agg(id order by array_position(array['g1-5','g1-2'], key)) as ord from tour_matches where tournament_id = :'t1' and key in ('g1-5', 'g1-2') \gset
select tour_plan(:'t1', null, null, :'ord'::uuid[], false) \g /dev/null
select pg_temp.ok((select string_agg(key, ' ' order by pos) from tour_matches where tournament_id = :'t1' and key in ('g1-5', 'g1-2')) = 'g1-5 g1-2' and (select count(distinct pos) = 18 from tour_matches where tournament_id = :'t1'), 'Reihenfolge ändern tauscht nur die Plätze');
select tour_plan(:'t1', null, '{"1":[],"2":[],"3":[]}', null, false) \g /dev/null
select pg_temp.ok(not exists (select 1 from tour_matches where tournament_id = :'t1' and courts is not null), 'Ohne Auswahl sind wieder alle Felder erlaubt');
select tour_plan(:'t1', null, jsonb_build_object('1', jsonb_build_array(:'c4'), '9', jsonb_build_array(:'c1')), null, true) \g /dev/null
select pg_temp.ok(not exists (select 1 from tour_matches where tournament_id = :'t1' and courts is not null), 'Ein Feld, das nicht zum Turnier gehört, wird ignoriert');
select id as e2 from tour_events where slug = 'testabend' \gset
select pg_temp.act(null);
select pg_temp.fails('anon', format('select tour_plan(%L, null, null, null, false)', :'t1'), 'Kein Zugriff', 'Ohne Schlüssel lässt sich der Spielplan nicht ändern');
select key as hk from tour_helpers where event_id = :'e2' limit 1 \gset
select pg_temp.fails('anon', format('select tour_plan(%L, %L, null, null, false)', :'t1', :'hk'), 'Kein Zugriff', 'Auch nicht mit dem Schlüssel eines anderen Events');
select pg_temp.act('aylin@example.com');
select tour_save_helper(:'ev', null, 'Kim') as hid \gset
select key as hk from tour_helpers where id = :'hid' \gset
select pg_temp.act(null);
set local role anon;
select tour_plan(:'t1', :'hk', jsonb_build_object('2', jsonb_build_array(:'c3')), null, false) \g /dev/null
reset role;
select pg_temp.ok((select bool_and(courts = array[:'c3']::uuid[]) from tour_matches where tournament_id = :'t1' and grp = 2), 'Ein Helfer mit gültigem Zugang darf den Spielplan ändern');
select pg_temp.act('aylin@example.com');

-- ------------------------------------------------------------------ 4. Gold, Silber, Bronze
update tour_matches set status = 'fertig', sa = 9, sb = 5, court_id = null where tournament_id = :'t1';
create function pg_temp.cup(c int, t int[]) returns jsonb language sql as $$ select jsonb_build_array(
  jsonb_build_object('k', format('C%s.4-0', c), 'kd', 'ko', 'kr', 4, 'g', c, 'p', c * 10, 'ta', t[1], 'tb', t[4], 'a', jsonb_build_array(2 * t[1] - 1, 2 * t[1]), 'b', jsonb_build_array(2 * t[4] - 1, 2 * t[4]), 'w', jsonb_build_array(format('C%s.2-0', c), 'a')),
  jsonb_build_object('k', format('C%s.4-1', c), 'kd', 'ko', 'kr', 4, 'g', c, 'p', c * 10 + 1, 'ta', t[2], 'tb', t[3], 'a', jsonb_build_array(2 * t[2] - 1, 2 * t[2]), 'b', jsonb_build_array(2 * t[3] - 1, 2 * t[3]), 'w', jsonb_build_array(format('C%s.2-0', c), 'b')),
  jsonb_build_object('k', format('C%s.2-0', c), 'kd', 'ko', 'kr', 2, 'g', c, 'p', 100 - c)) $$;
select tour_add_ko(:'t1', null, pg_temp.cup(1, array[1,5,9,2]) || pg_temp.cup(2, array[6,10,3,7]) || pg_temp.cup(3, array[11,4,8,12])) \g /dev/null
select pg_temp.ok((select count(*) = 9 and count(distinct grp) = 3 from tour_matches where tournament_id = :'t1' and kind = 'ko') and pg_temp.live(:'t1') = '1=C1.4-0 2=C1.4-1 3=C2.4-0', 'Gold, Silber und Bronze laufen gleichzeitig');
select tour_plan(:'t1', null, jsonb_build_object('1', jsonb_build_array(:'c1'), '2', jsonb_build_array(:'c2'), '3', jsonb_build_array(:'c3')), null, true) \g /dev/null
select pg_temp.ok(pg_temp.live(:'t1') = '1=C1.4-0 2=C2.4-0 3=C3.4-0' and (select courts is null from tour_matches where tournament_id = :'t1' and key = 'g1-1'), 'Auch hier kann jede Runde ihr eigenes Feld haben');
do $$ declare m record; begin loop select m2.id into m from tour_matches m2 join tour_tournaments t on t.id = m2.tournament_id where t.label = 'A' and m2.status = 'laeuft' order by m2.pos limit 1; exit when m.id is null; perform tour_set_score(m.id, null, 9, 4); end loop; end $$;
select pg_temp.ok((select bool_and(status = 'fertig') and string_agg(grp || ':' || ta || '-' || tb, ' ' order by grp) filter (where ko_round = 2) = '1:1-5 2:6-10 3:11-4' from tour_matches where tournament_id = :'t1' and kind = 'ko'), 'Alle drei Runden laufen bis zum Finale durch');
select tour_undo(:'t1', null) \g /dev/null
select pg_temp.ok((select count(*) = 18 from tour_matches where tournament_id = :'t1'), 'Zurücknehmen entfernt alle drei Runden, die Gruppen bleiben');

-- ------------------------------------------------------------------ Spiel zurückstellen und vorziehen
select tour_undo(:'t1', null) \g /dev/null
select tour_start(:'t1', null, 1, 'gruppen_ko', '{"score":{"type":"time","minutes":15,"unit":"games"},"adv":2}', pg_temp.teams(), 1, (:'cs'::uuid[])[1:3], pg_temp.games((:'cs'::uuid[])[1:3])) \g /dev/null
select id as g1 from tour_matches where tournament_id = :'t1' and key = 'g1-1' \gset
select tour_move_match(:'g1', null, null, false) \g /dev/null
select pg_temp.ok(pg_temp.live(:'t1') = '1=g1-2 2=g2-1 3=g3-1' and (select pos = (select max(pos) from tour_matches where tournament_id = :'t1') and court is null from tour_matches where id = :'g1'), 'Später spielen: das nächste Spiel der Gruppe rückt nach, das andere kommt ans Ende');
select pg_temp.ok((select count(distinct pos) = 18 from tour_matches where tournament_id = :'t1'), 'Die Reihenfolge bleibt eindeutig');
select tour_move_match(:'g1', null, :'c1', false) \g /dev/null
select pg_temp.ok(pg_temp.live(:'t1') = '1=g1-1 2=g2-1 3=g3-1' and (select status = 'wartet' and court is null and pos > (select pos from tour_matches where id = :'g1') from tour_matches where tournament_id = :'t1' and key = 'g1-2'), 'Jetzt spielen: das laufende Spiel macht Platz und wartet');
select tour_move_match(:'g1', null, :'c2', false) \g /dev/null
select pg_temp.ok(pg_temp.live(:'t1') = '1=g2-1 2=g1-1 3=g3-1', 'Zwei laufende Spiele tauschen weiterhin das Feld');
select tour_set_score(:'g1', null, 3, 4) \g /dev/null
select pg_temp.ok((select sa = 3 and sb = 4 and status = 'fertig' from tour_matches where id = :'g1'), 'Auf Zeit nach Spielen: 3:4 wird gespeichert');
select pg_temp.fails('authenticated', format('select tour_move_match(%L, null, null, false)', :'g1'), 'schon vorbei', 'Ein fertiges Spiel lässt sich nicht verschieben');

-- ------------------------------------------------------------------ 5. One Point Challenge, einzeln
select array_agg(start_no order by start_no) as p from tour_entries where tournament_id = :'t2' \gset
select tour_start(:'t2', null, 1, 'onepoint', '{"score":{"type":"race","points":1},"fixed":true}', (select jsonb_agg(jsonb_build_array(x)) from unnest(:'p'::int[]) x), 1, array[:'c4']::uuid[], jsonb_build_array(
  jsonb_build_object('k', 'K4-0', 'kd', 'ko', 'kr', 4, 'p', 0, 'ta', 1, 'tb', 4, 'a', jsonb_build_array((:'p'::int[])[1]), 'b', jsonb_build_array((:'p'::int[])[4]), 'w', '["K2-0","a"]'::jsonb),
  jsonb_build_object('k', 'K4-1', 'kd', 'ko', 'kr', 4, 'p', 1, 'ta', 2, 'tb', 3, 'a', jsonb_build_array((:'p'::int[])[2]), 'b', jsonb_build_array((:'p'::int[])[3]), 'w', '["K2-0","b"]'::jsonb),
  '{"k":"K2-0","kd":"ko","kr":2,"p":2}'::jsonb)) \g /dev/null
select id as o1 from tour_matches where tournament_id = :'t2' and key = 'K4-0' \gset
select pg_temp.fails('authenticated', format('select tour_set_score(%L, null, 2, 0)', :'o1'), 'Punkte hat', 'One Point: mehr als ein Punkt geht nicht');
select pg_temp.fails('authenticated', format('select tour_set_score(%L, null, 0, 0)', :'o1'), 'Unentschieden', 'One Point: ohne Punkt gibt es kein Ergebnis');
do $$ declare m record; begin for i in 1..3 loop select m2.id into m from tour_matches m2 join tour_tournaments t on t.id = m2.tournament_id where t.label = 'B' and m2.status = 'laeuft' limit 1; perform tour_set_score(m.id, null, 0, 1); end loop; end $$;
select pg_temp.ok((select status = 'fertig' and sa = 0 and sb = 1 and b = (:'p'::int[])[3:3] from tour_matches where tournament_id = :'t2' and key = 'K2-0'), 'One Point: nach 3 Punkten steht der Sieger fest');
select pg_temp.fails('postgres', format($$update tour_tournaments set mode = 'quatsch' where id = %L$$, :'t1'), 'check', 'Unbekannte Modi bleiben verboten');

rollback;
\echo 'Alle Tests für Gruppen, Spielplan und One Point bestanden.'
