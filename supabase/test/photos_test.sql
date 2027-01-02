-- TEST DATABASE ONLY – checks who may see, add and delete photos (table public.photos and the storage bucket "fotos").
-- Run with:  scripts/test-db.sh test      Everything happens inside one transaction that is rolled back.
-- Needs the seed data (Aylin = manager, Lena/Tim/Jonas = staff, Marco = trainer, Max = player).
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
-- runs a statement as a signed-in person: how many rows were hit, -1 = refused
create function pg_temp.try(p_email text, p_sql text) returns int language plpgsql as $$
declare n int;
begin
  perform pg_temp.act(p_email);
  begin
    execute format('set local role %I', case when p_email is null then 'anon' else 'authenticated' end);
    execute p_sql; get diagnostics n = row_count;
  exception when insufficient_privilege or check_violation or raise_exception then n := -1; end;
  execute 'reset role'; return n;
end $$;
create function pg_temp.pid(p_email text) returns uuid language sql as $$ select id from public.players where email = p_email $$;
create function pg_temp.path(p_email text) returns text language sql as $$ select pg_temp.pid(p_email)::text || '/' || gen_random_uuid()::text || '.jpg' $$;
create function pg_temp.add(p_as text, p_col text, p_ref uuid, p_path text, p_by uuid default null) returns int language sql as $$
  select pg_temp.try(p_as, format('insert into public.photos (%I, path, created_by) values (%L, %L, %L)', p_col, case when p_col = 'club' then 'true' else p_ref::text end, p_path, coalesce(p_by, pg_temp.pid(p_as)))) $$;
create function pg_temp.sees(p_as text, p_path text) returns boolean language sql as $$ select pg_temp.try(p_as, format('select 1 from public.photos where path = %L', p_path)) = 1 $$;
create function pg_temp.file(p_as text, p_path text) returns boolean language sql as $$ select pg_temp.try(p_as, format('select 1 from storage.objects where bucket_id = ''fotos'' and name = %L', p_path)) = 1 $$;

\set lena '''lena@example.com'''
\set tim '''tim@example.com'''
\set jonas '''jonas@example.com'''
\set aylin '''aylin@example.com'''
\set marco '''marco@example.com'''
\set max '''max@example.com'''

insert into public.suggestions (author_id, title, area) values (pg_temp.pid(:lena), 'Netz gerissen', 'Technik') returning id as sug \gset
insert into public.tasks (title, owner_id, created_by) values ('Nur für Tim', pg_temp.pid(:tim), pg_temp.pid(:aylin)) returning id as task \gset
insert into public.events (title, starts_at, event_type) select 'Geheimes Event', now() + interval '5 days', event_type from public.events limit 1 returning id as event \gset
select pg_temp.path(:lena) as p1, pg_temp.path(:tim) as p2, pg_temp.path(:aylin) as p3, pg_temp.path(:lena) as p4, pg_temp.path(:max) as pm \gset

-- ------------------------------------------------------------------ 1. Hochladen und zuordnen
select pg_temp.ok((select not public and file_size_limit <= 3145728 from storage.buckets where id = 'fotos'), 'Der Speicher ist nicht öffentlich und begrenzt die Größe');
select pg_temp.ok(pg_temp.try(:lena, format('insert into storage.objects (bucket_id, name) values (''fotos'', %L)', :'p1')) = 1, 'Mitarbeiterin lädt eine Datei in ihren Ordner');
select pg_temp.ok(pg_temp.try(:lena, format('insert into storage.objects (bucket_id, name) values (''fotos'', %L)', :'p2')) = -1, 'In fremde Ordner geht nichts');
select pg_temp.ok(pg_temp.try(:max, format('insert into storage.objects (bucket_id, name) values (''fotos'', %L)', :'pm')) = -1, 'Spieler können nichts hochladen');
select pg_temp.ok(pg_temp.try(null, format('insert into storage.objects (bucket_id, name) values (''fotos'', %L)', :'pm')) = -1, 'Ohne Anmeldung geht kein Upload');
select pg_temp.ok(pg_temp.add(:lena, 'suggestion_id', :'sug', :'p1') = 1, 'Lena hängt das Foto an ihre Meldung');
select pg_temp.ok(pg_temp.add(:tim, 'suggestion_id', :'sug', :'p2') = -1, 'Tim kann nichts an eine fremde Meldung hängen');
select pg_temp.ok(pg_temp.add(:lena, 'suggestion_id', :'sug', pg_temp.path(:lena), pg_temp.pid(:tim)) = -1, 'Niemand kann im Namen anderer hochladen');
select pg_temp.ok(pg_temp.add(:lena, 'suggestion_id', :'sug', :'p2') = -1, 'Ein fremder Dateipfad wird abgelehnt');
select pg_temp.ok(pg_temp.add(:lena, 'suggestion_id', :'sug', '../avatars/x.jpg') = -1, 'Ein erfundener Pfad wird abgelehnt');
select pg_temp.ok(pg_temp.add(:lena, 'task_id', :'task', :'p4') = -1, 'Lena kann nichts an Tims Aufgabe hängen');
select pg_temp.ok(pg_temp.add(:tim, 'task_id', :'task', :'p2') = 1, 'Tim kann es');
select pg_temp.ok(pg_temp.add(:tim, 'event_id', :'event', pg_temp.path(:tim)) = -1, 'Event-Bilder setzt nur die Leitung');
select pg_temp.ok(pg_temp.add(:aylin, 'event_id', :'event', :'p3') = 1, 'Aylin setzt ein Event-Bild');
select pg_temp.ok(pg_temp.add(:lena, 'club', null, pg_temp.path(:lena)) = -1, 'Das Clubfoto setzt nur ein Admin');
select pg_temp.ok(pg_temp.add(:max, 'club', null, :'pm') = -1, 'Spieler können kein Foto eintragen');
select pg_temp.ok(pg_temp.add(:marco, 'suggestion_id', :'sug', pg_temp.path(:marco)) = -1, 'Trainer können kein Foto eintragen');
select pg_temp.ok(pg_temp.try(:lena, format('insert into public.photos (suggestion_id, club, path, created_by) values (%L, true, %L, %L)', :'sug', pg_temp.path(:lena), pg_temp.pid(:lena))) = -1, 'Ein Foto hängt genau an einer Sache');

-- ------------------------------------------------------------------ 2. Sehen
select pg_temp.ok(pg_temp.sees(:lena, :'p1') and pg_temp.file(:lena, :'p1'), 'Lena sieht ihr Foto und die Datei');
select pg_temp.ok(pg_temp.sees(:aylin, :'p1') and pg_temp.file(:aylin, :'p1'), 'Aylin als Managerin auch');
select pg_temp.ok(not pg_temp.sees(:jonas, :'p1') and not pg_temp.file(:jonas, :'p1'), 'Jonas sieht weder Eintrag noch Datei');
select pg_temp.ok(not pg_temp.sees(:jonas, :'p2') and not pg_temp.sees(:jonas, :'p3'), 'Jonas sieht auch nicht Tims Aufgabe und das Event');
select pg_temp.ok(not pg_temp.sees(:max, :'p1') and not pg_temp.file(:max, :'p1'), 'Spieler sehen nichts');
select pg_temp.ok(pg_temp.try(null, 'select 1 from public.photos') = -1 and not pg_temp.file(null, :'p1'), 'Gäste ohne Anmeldung sehen nichts');

-- ------------------------------------------------------------------ 3. Aus der Meldung wird eine Aufgabe
update public.suggestions set task_id = :'task', status = 'als_aufgabe' where id = :'sug';
select pg_temp.ok(pg_temp.sees(:tim, :'p1') and pg_temp.file(:tim, :'p1'), 'Tim sieht das Foto jetzt an seiner Aufgabe');
select pg_temp.ok(pg_temp.sees(:lena, :'p1'), 'Lena sieht es weiter an ihrer Meldung');

-- ------------------------------------------------------------------ 4. Löschen und ändern
select pg_temp.ok(pg_temp.try(:tim, format('delete from public.photos where path = %L', :'p1')) = 0, 'Tim kann Lenas Foto nicht löschen');
select pg_temp.ok(pg_temp.try(:tim, format('delete from storage.objects where bucket_id = ''fotos'' and name = %L', :'p1')) = 0, 'auch nicht die Datei');
select pg_temp.ok(pg_temp.try(:lena, format('update public.photos set club = true where path = %L', :'p1')) = -1, 'Einträge lassen sich nicht umhängen');
select pg_temp.ok(pg_temp.try(:tim, format('delete from public.photos where path = %L', :'p2')) = 1, 'Tim löscht sein eigenes');
select pg_temp.ok(pg_temp.try(:aylin, format('delete from public.photos where path = %L', :'p1')) = 1 and pg_temp.try(:aylin, format('delete from storage.objects where bucket_id = ''fotos'' and name = %L', :'p1')) = 1, 'Aylin darf aufräumen, Eintrag und Datei');

-- ------------------------------------------------------------------ 5. Grenzen und Aufräumen
select pg_temp.ok((select bool_and(pg_temp.add(:tim, 'task_id', :'task', pg_temp.path(:tim)) = 1) from generate_series(1, 10)), 'Zehn Fotos gehen');
select pg_temp.ok(pg_temp.add(:tim, 'task_id', :'task', pg_temp.path(:tim)) = -1, 'Das elfte wird abgelehnt');
delete from public.tasks where id = :'task';
select pg_temp.ok(not exists (select 1 from public.photos where task_id = :'task'), 'Mit der Aufgabe verschwinden ihre Fotos');

rollback;
\echo 'Alle Tests für Fotos bestanden.'
