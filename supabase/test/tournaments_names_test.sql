-- TEST DATABASE ONLY – checks the name list: number of players, first names, picking a name by QR code.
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

create function pg_temp.names(p_t uuid) returns text language sql as $$ select string_agg(btrim(first_name || ' ' || last_name), ',' order by start_no) from tour_entries where tournament_id = p_t and status = 'angemeldet' $$;

-- ------------------------------------------------------------------ 1. Spielerzahl und Namen
select pg_temp.act('aylin@example.com');
set local role authenticated;
select tour_save_event(null, jsonb_build_object('title', 'Test Namen', 'starts_at', now() + interval '3 days', 'ends_at', now() + interval '3 days 4 hours', 'signup_open', false),
  '[{"category":"offen","label":"Anfänger","mode":"americano","max_players":8,"courts":2},{"category":"offen","label":"Feste Teams","mode":"ko","partner":"fest","max_players":8,"courts":2},{"category":"mixed","mode":"americano","max_players":8,"courts":2}]'::jsonb) as ev \gset
reset role;
select slug from tour_events where id = :'ev' \gset
select (array_agg(id order by sort))[1] as t1, (array_agg(id order by sort))[2] as t2, (array_agg(id order by sort))[3] as t3 from tour_tournaments where event_id = :'ev' \gset
select pg_temp.ok((select label = 'Anfänger' and level_min is null from tour_tournaments where id = :'t1'), 'Turnier hat eine Bezeichnung statt eines Levels');
select pg_temp.act('lena@example.com');
set local role authenticated;
select tour_save_names(:'t1', 10, '[{"first_name":"Anna"},{"first_name":"Mika","last_name":"Schmidt"},{"first_name":"Mika","last_name":"Sommer"},{"first_name":"Ben","last_name":"2"},{"first_name":"Lea","last_name":"von der Heide"},{"first_name":""}]') as n \gset
reset role;
select pg_temp.ok(:n = 5 and (select max_players = 10 from tour_tournaments where id = :'t1') and pg_temp.names(:'t1') = 'Anna,Mika Schmidt,Mika Sommer,Ben 2,Lea von der Heide', 'Mitarbeiter legt Spielerzahl und Namen fest, der Vorname reicht');
select pg_temp.ok((select string_agg(name, ',' order by no) from tour_short_names(:'ev')) = 'Anna,Mika Sc.,Mika So.,Ben 2,Lea H.', 'Kurze Namen: nur so viele Buchstaben wie nötig');
select pg_temp.fails('authenticated', format($$select tour_save_names(%L, 10, '[{"first_name":"anna"}]')$$, :'t1'), 'schon eingetragen', 'Derselbe Name geht nicht zweimal');
select id as anna from tour_entries where tournament_id = :'t1' and first_name = 'Anna' \gset
select id as ben from tour_entries where tournament_id = :'t1' and first_name = 'Ben' \gset
set local role authenticated;
select tour_save_names(:'t1', 12, jsonb_build_array(jsonb_build_object('id', :'anna', 'first_name', 'Anna', 'last_name', 'S.'), jsonb_build_object('id', :'ben', 'first_name', ''), '{"first_name":"Anna"}'::jsonb)) \g /dev/null
reset role;
select pg_temp.ok(pg_temp.names(:'t1') = 'Anna S.,Mika Schmidt,Mika Sommer,Lea von der Heide,Anna', 'Umbenennen, Entfernen und Ergänzen in einem Schritt, alle anderen bleiben');
select pg_temp.fails('authenticated', format($$select tour_save_names(%L, 3, '[]')$$, :'t1'), '4 bis 200', 'Weniger als 4 Spieler gehen nicht');
select pg_temp.fails('authenticated', format($$select tour_save_names(%L, 9, '[]')$$, :'t2'), 'gerade Zahl', 'Feste Teams brauchen eine gerade Zahl');
select pg_temp.fails('authenticated', format($$select tour_save_names(%L, 8, '[{"first_name":"Ida"}]')$$, :'t3'), 'Frau oder als Mann', 'Mixed braucht Frau oder Mann');
set local role authenticated;
select tour_save_names(:'t2', 8, '[{"first_name":"Tom","team":"a"},{"first_name":"Lea","team":"a"},{"first_name":"Solo"},{"first_name":"Ali","team":"c"},{"first_name":"Zoe","team":"c"}]') \g /dev/null
reset role;
select pg_temp.ok((select count(distinct team_no) = 2 and count(team_no) = 4 from tour_entries where tournament_id = :'t2') and (select team_no is null from tour_entries where tournament_id = :'t2' and first_name = 'Solo'), 'Feste Teams: je zwei Felder sind ein Team, einer bleibt allein');
select pg_temp.act('max@example.com');
select pg_temp.fails('authenticated', format($$select tour_save_names(%L, 8, '[]')$$, :'t1'), 'Nur für Mitarbeiter', 'Normale Spieler dürfen keine Namen ändern');
select pg_temp.act(null);
select pg_temp.fails('anon', format($$select tour_save_names(%L, 8, '[]')$$, :'t1'), 'permission denied', 'Gäste dürfen keine Namen ändern');

-- ------------------------------------------------------------------ 2. QR-Code scannen und Namen auswählen
update tour_entries set contact = '0171 5555' where id = :'anna';
select start_no as no1, token as tok1 from tour_entries where id = :'anna' \gset
select pg_temp.ok((tour_public(:'slug') -> 'names') = 'null'::jsonb and not (tour_public(:'slug') ->> 'open')::boolean, 'Drei Tage vorher sind die Namen nicht öffentlich');
select pg_temp.fails('anon', format('select tour_pick(%L, %s)', :'slug', :'no1'), 'am Turniertag', 'Auswählen geht erst am Turniertag');
update tour_events set starts_at = now() + interval '10 hours', ends_at = now() + interval '14 hours' where id = :'ev';
update tour_tournaments set starts_at = now() + interval '10 hours' where event_id = :'ev';
set local role anon; select tour_pick(:'slug', :no1) as c0 \gset
reset role;
select pg_temp.ok(not (:'c0'::jsonb ->> 'checked_in')::boolean, 'Morgens auswählen merkt sich den Namen, checkt aber noch nicht ein');
update tour_events set starts_at = now() + interval '1 hour', ends_at = now() + interval '5 hours' where id = :'ev';
update tour_tournaments set starts_at = now() + interval '1 hour' where event_id = :'ev';
set local role anon; select tour_public(:'slug') as pub, tour_pick(:'slug', :no1) as c1 \gset
reset role;
select pg_temp.ok((select string_agg(x ->> 'n', ',' order by (x ->> 'no')::int) from jsonb_array_elements(:'pub'::jsonb -> 'names') x where x ->> 't' = :'t1') = 'Anna S.,Mika Sc.,Mika So.,Lea H.,Anna' and :'pub' !~ 'Schmidt|Heide', 'Am Turniertag stehen alle Namen da, ohne vollen Nachnamen');
select pg_temp.ok((:'c1'::jsonb ->> 'checked_in')::boolean and (select checked_in_at is not null from tour_entries where id = :'anna'), 'Name angetippt: eingecheckt');
select pg_temp.ok(not (:'c1'::jsonb ?| array['contact', 'code']) and :'c1' !~ '5555' and (:'c1'::jsonb ->> 'token') <> :'tok1', 'Wer einen Namen auswählt, sieht weder Kontakt noch persönlichen Link');
select :'c1'::jsonb ->> 'token' as pick1 \gset
select pg_temp.fails('anon', format('select tour_cancel(%L)', :'pick1'), 'gibt es nicht mehr', 'Mit einem ausgewählten Namen kann man niemanden abmelden');
select pg_temp.fails('anon', format($$select tour_edit(%L, 'X', 'Y', '', '')$$, :'pick1'), 'nicht mehr ändern', 'Mit einem ausgewählten Namen kann man nichts umbenennen');
set local role anon; select tour_away(:'pick1', true) \g /dev/null
select tour_me(array[:'pick1', :'tok1']::uuid[]) as me \gset
reset role;
select pg_temp.ok((select away from tour_entries where id = :'anna'), 'Mit einem ausgewählten Namen geht „Ich muss los“');
select pg_temp.ok(jsonb_array_length(:'me'::jsonb) = 1 and (:'me'::jsonb -> 0 ->> 'contact') = '0171 5555', 'Der persönliche Link zeigt weiter alles, auch wenn derselbe Name ausgewählt ist');
update tour_entries set status = 'abgemeldet' where id = :'anna';
select pg_temp.fails('anon', format('select tour_pick(%L, %s)', :'slug', :'no1'), 'gibt es nicht mehr', 'Abgemeldete Spieler lassen sich nicht auswählen');

-- ------------------------------------------------------------------ 3. Das Turnier läuft
update tour_tournaments set play = 'laeuft' where id = :'t1';
select id as mika from tour_entries where tournament_id = :'t1' and last_name = 'Sommer' \gset
select pg_temp.act('lena@example.com');
select pg_temp.fails('authenticated', format('select tour_save_names(%L, 12, %L)', :'t1', jsonb_build_array(jsonb_build_object('id', :'mika', 'first_name', ''))), 'läuft schon', 'Während des Turniers verschwindet niemand aus der Liste');
set local role authenticated; select tour_save_names(:'t1', 12, jsonb_build_array(jsonb_build_object('id', :'mika', 'first_name', 'Mika', 'last_name', 'Sonne'), '{"first_name":"Spät"}'::jsonb)) \g /dev/null
reset role;
select pg_temp.ok((select checked_in_at is not null from tour_entries where tournament_id = :'t1' and first_name = 'Spät') and pg_temp.names(:'t1') like '%Mika Sonne%', 'Nachzügler sind sofort eingecheckt, Tippfehler lassen sich korrigieren');

rollback;
\echo 'Alle Tests für Namen und QR-Code bestanden.'
