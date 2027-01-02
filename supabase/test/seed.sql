-- TEST DATABASE ONLY – fake data so every screen of the app has something to show.
-- Run with:  scripts/test-db.sh seed     (safe to run again: fixed ids + "on conflict do nothing")
-- The admin's email comes from .env.test (psql variable :admin_email), so it never lands in the repo.
-- Everyone else is invented and uses @example.com addresses, which can't log in.

\set ON_ERROR_STOP on
\o /dev/null
select set_config('search_path', 'public, extensions', true);
\o

-- ---------------------------------------------------------------- pools & teams
insert into pools (id, name, sort) values
  ('einsteiger', 'Einsteiger', 1), ('mittel', 'Mittel', 2), ('fortgeschritten', 'Fortgeschritten', 3)
on conflict do nothing;

insert into teams (id, name, size, sort) values
  ('mo-19', 'Montag 19:00', 4, 1), ('mi-20', 'Mittwoch 20:00', 4, 2), ('sa-10', 'Samstag 10:00', 4, 3)
on conflict do nothing;

-- which skill levels may replace in which team
insert into team_pools (team_id, pool_id) values
  ('mo-19', 'einsteiger'), ('mo-19', 'mittel'), ('mi-20', 'mittel'), ('mi-20', 'fortgeschritten'), ('sa-10', 'einsteiger')
on conflict do nothing;

-- weekly training slot per team (weekday 1 = Monday … 7 = Sunday)
insert into slots (id, team_id, label, weekday, start_time, end_time, coach) values
  (1, 'mo-19', 'Training', 1, '19:00', '20:30', 'Marco'),
  (2, 'mi-20', 'Training', 3, '20:00', '21:30', 'Sofia'),
  (3, 'sa-10', 'Training', 6, '10:00', '11:30', 'Marco')
on conflict do nothing;

-- one session per slot per week, from last week until 5 weeks ahead
insert into sessions (id, slot_id, team_id, label, coach, starts_at, ends_at)
select md5('pb-seed-session-' || s.id || '-' || d)::uuid, s.id, s.team_id, s.label, s.coach,
       (d + s.start_time) at time zone 'Europe/Berlin', (d + s.end_time) at time zone 'Europe/Berlin'
from slots s
cross join lateral (select g::date as d from generate_series(current_date - 7, current_date + 35, interval '1 day') g) days
where extract(isodow from d) = s.weekday and s.id in (1, 2, 3)
on conflict do nothing;

-- ---------------------------------------------------------------- people
-- 5eed0000-…-0001 = you (from .env.test). Fixed ids keep the seed repeatable.
insert into players (id, name, email, team_id, is_admin, is_super_admin, is_staff, is_manager, is_shift_planner, is_coach) values
  ('5eed0000-0000-0000-0000-000000000001', 'Test Admin', lower(:'admin_email'), 'mo-19', true, true, true, true, true, true)
on conflict do nothing;

insert into players (id, name, email, team_id, is_staff, is_manager, is_coach) values
  -- staff (work shifts)
  ('5eed0000-0000-0000-0000-000000000011', 'Lena Hoffmann', 'lena@example.com',  null,    true,  false, false),
  ('5eed0000-0000-0000-0000-000000000012', 'Tim Becker',    'tim@example.com',   null,    true,  false, false),
  ('5eed0000-0000-0000-0000-000000000013', 'Aylin Demir',   'aylin@example.com', null,    true,  true,  false),
  ('5eed0000-0000-0000-0000-000000000014', 'Jonas Weber',   'jonas@example.com', null,    true,  false, false),
  -- coaches
  ('5eed0000-0000-0000-0000-000000000021', 'Marco Rossi',   'marco@example.com', null,    false, false, true),
  ('5eed0000-0000-0000-0000-000000000022', 'Sofia López',   'sofia@example.com', null,    false, false, true),
  -- players in teams
  ('5eed0000-0000-0000-0000-000000000031', 'Max Schulz',    'max@example.com',   'mo-19', false, false, false),
  ('5eed0000-0000-0000-0000-000000000032', 'Clara Neumann', 'clara@example.com', 'mo-19', false, false, false),
  ('5eed0000-0000-0000-0000-000000000033', 'Felix Wagner',  'felix@example.com', 'mo-19', false, false, false),
  ('5eed0000-0000-0000-0000-000000000034', 'Mia Fischer',   'mia@example.com',   'mi-20', false, false, false),
  ('5eed0000-0000-0000-0000-000000000035', 'Leon Braun',    'leon@example.com',  'mi-20', false, false, false),
  ('5eed0000-0000-0000-0000-000000000036', 'Emma Koch',     'emma@example.com',  'mi-20', false, false, false),
  ('5eed0000-0000-0000-0000-000000000037', 'Paul Richter',  'paul@example.com',  'sa-10', false, false, false),
  ('5eed0000-0000-0000-0000-000000000038', 'Sara Klein',    'sara@example.com',  'sa-10', false, false, false),
  -- replacement pool only (no fixed team)
  ('5eed0000-0000-0000-0000-000000000041', 'Nina Wolf',     'nina@example.com',  null,    false, false, false),
  ('5eed0000-0000-0000-0000-000000000042', 'David Yilmaz',  'david@example.com', null,    false, false, false)
on conflict do nothing;

insert into player_pools (player_id, pool_id) values
  ('5eed0000-0000-0000-0000-000000000001', 'mittel'),
  ('5eed0000-0000-0000-0000-000000000031', 'mittel'), ('5eed0000-0000-0000-0000-000000000032', 'einsteiger'),
  ('5eed0000-0000-0000-0000-000000000033', 'mittel'), ('5eed0000-0000-0000-0000-000000000034', 'fortgeschritten'),
  ('5eed0000-0000-0000-0000-000000000035', 'mittel'), ('5eed0000-0000-0000-0000-000000000036', 'fortgeschritten'),
  ('5eed0000-0000-0000-0000-000000000037', 'einsteiger'), ('5eed0000-0000-0000-0000-000000000038', 'einsteiger'),
  ('5eed0000-0000-0000-0000-000000000041', 'mittel'), ('5eed0000-0000-0000-0000-000000000041', 'einsteiger'),
  ('5eed0000-0000-0000-0000-000000000042', 'fortgeschritten')
on conflict do nothing;

insert into player_payment (player_id, paypal, whatsapp) values
  ('5eed0000-0000-0000-0000-000000000031', 'paypal.me/max-test', '+49 151 0000001'),
  ('5eed0000-0000-0000-0000-000000000034', 'paypal.me/mia-test', null)
on conflict do nothing;

-- ---------------------------------------------------------------- replacement pool in action
-- Max can't make a Monday session; Nina has applied to replace him.
insert into absences (id, session_id, player_id)
select '5eed0000-0000-0000-0000-0000000000a1', id, '5eed0000-0000-0000-0000-000000000031'
from sessions where team_id = 'mo-19' and starts_at > now() + interval '2 days' order by starts_at limit 1
on conflict do nothing;
insert into absence_reasons (absence_id, reason)
select '5eed0000-0000-0000-0000-0000000000a1', 'Arbeit'
where exists (select 1 from absences where id = '5eed0000-0000-0000-0000-0000000000a1')
  and not exists (select 1 from absence_reasons where absence_id = '5eed0000-0000-0000-0000-0000000000a1');
insert into applications (session_id, player_id)
select session_id, '5eed0000-0000-0000-0000-000000000041' from absences where id = '5eed0000-0000-0000-0000-0000000000a1'
on conflict do nothing;

-- Mia is absent on a Wednesday; nobody has applied yet → shows as an open spot.
insert into absences (id, session_id, player_id)
select '5eed0000-0000-0000-0000-0000000000a2', id, '5eed0000-0000-0000-0000-000000000034'
from sessions where team_id = 'mi-20' and starts_at > now() + interval '2 days' order by starts_at limit 1
on conflict do nothing;

-- ---------------------------------------------------------------- tasks, board, event, suggestion
insert into task_categories (id, name, sort) values (1, 'Hallenbetrieb', 1), (2, 'Reinigung', 2), (3, 'Einkauf', 3)
on conflict do nothing;

insert into boards (id, name, description) values
  ('5eed0000-0000-0000-0000-0000000000b1', 'Halle & Betrieb', 'Alles rund um den Hallenbetrieb')
on conflict do nothing;

insert into tasks (id, title, description, category_id, priority, owner_id, due_at, board_id, board_column) values
  ('5eed0000-0000-0000-0000-0000000000c1', 'Netz auf Court 2 prüfen', 'Spannung ist zu locker.', 1, 'hoch',
     '5eed0000-0000-0000-0000-000000000011', now() + interval '1 day', '5eed0000-0000-0000-0000-0000000000b1', 0),
  ('5eed0000-0000-0000-0000-0000000000c2', 'Bälle nachbestellen', null, 3, 'normal',
     '5eed0000-0000-0000-0000-000000000013', now() + interval '3 days', '5eed0000-0000-0000-0000-0000000000b1', 1),
  ('5eed0000-0000-0000-0000-0000000000c3', 'Umkleide grundreinigen', null, 2, 'normal',
     '5eed0000-0000-0000-0000-000000000001', now() - interval '1 day', null, null)
on conflict do nothing;
insert into task_checklist (task_id, text, sort)
select '5eed0000-0000-0000-0000-0000000000c1', x, o from unnest(array['Netzhöhe messen', 'Spanngurt nachziehen']) with ordinality u(x, o)
where not exists (select 1 from task_checklist where task_id = '5eed0000-0000-0000-0000-0000000000c1');

insert into events (id, title, description, event_type, starts_at, ends_at, manager_id) values
  ('5eed0000-0000-0000-0000-0000000000e1', 'Social Night', 'Mixed-Turnier mit Musik und Getränken.', 'social_night',
     (current_date + 10 + time '19:00') at time zone 'Europe/Berlin', (current_date + 10 + time '23:00') at time zone 'Europe/Berlin',
     '5eed0000-0000-0000-0000-000000000013')
on conflict do nothing;
insert into event_staff (event_id, player_id) values
  ('5eed0000-0000-0000-0000-0000000000e1', '5eed0000-0000-0000-0000-000000000011'),
  ('5eed0000-0000-0000-0000-0000000000e1', '5eed0000-0000-0000-0000-000000000001')
on conflict do nothing;

insert into suggestions (id, author_id, title, body, area) values
  ('5eed0000-0000-0000-0000-0000000000d1', '5eed0000-0000-0000-0000-000000000012', 'Zweiter Ballautomat',
   'Samstags ist der Automat oft leer.', 'Lager')
on conflict do nothing;

-- ---------------------------------------------------------------- tournaments
-- One upcoming event with two tournaments (one full with a waiting list) and one past event.
-- The guest page of the first one: http://localhost:8000/turnier/?e=testturnier
insert into tour_events (id, slug, checkin_code, title, description, starts_at, ends_at, listed, status) values
  ('5eed0000-0000-0000-0000-0000000000f1', 'testturnier', 'testhalle', 'Americano-Abend', 'Startgeld 25 €, bitte vor Ort zahlen.',
     (current_date + 12 + time '18:00') at time zone 'Europe/Berlin', (current_date + 12 + time '22:00') at time zone 'Europe/Berlin', true, 'geplant'),
  ('5eed0000-0000-0000-0000-0000000000f2', 'testvorbei', 'testhalle2', 'Herbst-Americano', null,
     (current_date - 20 + time '18:00') at time zone 'Europe/Berlin', (current_date - 20 + time '22:00') at time zone 'Europe/Berlin', false, 'beendet')
on conflict do nothing;
insert into tour_tournaments (id, event_id, category, level_min, level_max, mode, max_players, courts, starts_at, sort)
select v.id::uuid, e.id, v.category, v.lo, v.hi, v.mode, v.n, v.courts, e.starts_at, v.sort
from (values ('5eed0000-0000-0000-0000-0000000000f3', 'testturnier', 'herren', 3, 4, 'americano', 16, 4, 1),
             ('5eed0000-0000-0000-0000-0000000000f4', 'testturnier', 'mixed', null, null, 'king', 8, 2, 2),
             ('5eed0000-0000-0000-0000-0000000000f5', 'testvorbei', 'offen', null, null, 'americano', 24, 6, 1)) v(id, slug, category, lo, hi, mode, n, courts, sort)
join tour_events e on e.slug = v.slug
on conflict do nothing;
insert into tour_entries (event_id, tournament_id, start_no, first_name, last_name, level, gender, status, checked_in_at)
select t.event_id, t.id, v.no, v.f, v.l, v.level, v.g, v.status, case when t.event_id = '5eed0000-0000-0000-0000-0000000000f2' then t.starts_at end
from (values ('5eed0000-0000-0000-0000-0000000000f3', 1, 'Noah', 'Beispiel', 3.2, 'm', 'angemeldet'), ('5eed0000-0000-0000-0000-0000000000f3', 2, 'Luis', 'Muster', 3.8, 'm', 'angemeldet'),
             ('5eed0000-0000-0000-0000-0000000000f3', 3, 'Emil', 'Probe', 4.6, 'm', 'angemeldet'),
             ('5eed0000-0000-0000-0000-0000000000f4', 4, 'Ida', 'Beispiel', 2.4, 'w', 'angemeldet'), ('5eed0000-0000-0000-0000-0000000000f4', 5, 'Finn', 'Muster', 2.9, 'm', 'angemeldet'),
             ('5eed0000-0000-0000-0000-0000000000f4', 6, 'Theo', 'Probe', 3.1, 'm', 'angemeldet'), ('5eed0000-0000-0000-0000-0000000000f4', 7, 'Karl', 'Test', 2.2, 'm', 'angemeldet'),
             ('5eed0000-0000-0000-0000-0000000000f4', 8, 'Jan', 'Beispiel', 2.7, 'm', 'angemeldet'), ('5eed0000-0000-0000-0000-0000000000f4', 9, 'Ben', 'Muster', 2.5, 'm', 'warteliste'),
             ('5eed0000-0000-0000-0000-0000000000f5', 1, 'Mila', 'Probe', 2.8, 'w', 'angemeldet'), ('5eed0000-0000-0000-0000-0000000000f5', 2, 'Paul', 'Test', 3.3, 'm', 'angemeldet')) v(t, no, f, l, level, g, status)
join tour_tournaments t on t.id = v.t::uuid
on conflict do nothing;

-- An event that is ready to start: 18 people checked in, 6 courts. Seeding again moves it to today.
-- Projector: /turnier/beamer.html?e=testabend   Helper: /turnier/leitung.html#h=5eed0000-0000-4000-8000-0000000000a1 (PIN 1234)
insert into tour_events (id, slug, checkin_code, title, starts_at, ends_at, listed, status) values
  ('5eed0000-0000-0000-0000-0000000000f6', 'testabend', 'testhalle3', 'Übungsabend', now() - interval '5 minutes', now() + interval '6 hours', true, 'geplant')
on conflict (id) do update set starts_at = excluded.starts_at, ends_at = excluded.ends_at, status = 'geplant';
insert into tour_tournaments (id, event_id, category, mode, max_players, courts, starts_at, sort) values
  ('5eed0000-0000-0000-0000-0000000000f7', '5eed0000-0000-0000-0000-0000000000f6', 'offen', 'americano', 24, 6, now() - interval '5 minutes', 1)
on conflict (id) do update set starts_at = excluded.starts_at;
insert into tour_entries (event_id, tournament_id, start_no, first_name, last_name, level, status, checked_in_at)
select '5eed0000-0000-0000-0000-0000000000f6', '5eed0000-0000-0000-0000-0000000000f7', i, n, (array['Beispiel', 'Muster', 'Probe', 'Test'])[1 + i % 4], 2 + (i % 5) * 0.4, 'angemeldet', now()
from unnest(array['Anna', 'Ben', 'Clara', 'David', 'Emma', 'Finn', 'Greta', 'Hannes', 'Ida', 'Jonas', 'Klara', 'Leon', 'Mia', 'Noah', 'Olivia', 'Paul', 'Rosa', 'Simon']) with ordinality x(n, i)
on conflict do nothing;
insert into tour_helpers (id, event_id, name, token, pin) values
  ('5eed0000-0000-0000-0000-0000000000f8', '5eed0000-0000-0000-0000-0000000000f6', 'Kim (Test)', '5eed0000-0000-4000-8000-0000000000a1', '1234')
on conflict do nothing;

-- ---------------------------------------------------------------- shift schedule
-- checklist that gets copied into a task whenever someone is assigned a shift
insert into shift_task_templates (kind, title, checklist, description) values
  ('frueh', 'Frühschicht-Checkliste', array['Halle aufschließen', 'Courts abziehen', 'Kasse zählen'], 'Start in den Tag'),
  ('spaet', 'Spätschicht-Checkliste', array['Courts abziehen', 'Kasse abrechnen', 'Licht aus, abschließen'], 'Tagesabschluss')
on conflict do nothing;

-- Create this month's and next month's Früh/Spät shifts with the app's own function,
-- acting as the test admin (who is the shift planner).
\o /dev/null
select set_config('request.jwt.claims', json_build_object('email', lower(:'admin_email'), 'role', 'authenticated')::text, true);
\o
select create_shift_month(date_trunc('month', current_date)::date) as shifts_this_month;
select create_shift_month((date_trunc('month', current_date) + interval '1 month')::date) as shifts_next_month;

-- Assign staff round-robin from today on; every 5th shift stays OPEN (that's what the availability feature is about).
-- Runs only while nobody is assigned from today on, so running the seed again (or after you
-- assigned shifts yourself in the app) never fills the open shifts.
with staff as (
  select id, row_number() over (order by id) - 1 as i, count(*) over () as n from players where is_staff and active
), upcoming as (
  select id, row_number() over (order by day, kind) - 1 as k from shifts
  where kind in ('frueh', 'spaet') and day >= current_date
)
update shifts sh set player_id = st.id
from upcoming u join staff st on st.i = (u.k * 3) % st.n
where sh.id = u.id and u.k % 5 <> 4
  and not exists (select 1 from shifts x where x.player_id is not null and x.day >= current_date);

-- shifts in the coming week: most already confirmed by the worker
update shifts set agreed_at = now()
where player_id is not null and agreed_at is null and day between current_date and current_date + 7 and extract(day from day)::int % 3 <> 0;

-- publish this month (next month stays a draft, so you can try publishing yourself)
select publish_shift_month(date_trunc('month', current_date)::date) as notified
where not exists (select 1 from shift_months where month = date_trunc('month', current_date)::date and published_at is not null);

\o /dev/null
select set_config('request.jwt.claims', '', true);
\o

-- ---------------------------------------------------------------- summary
select (select count(*) from players) as players, (select count(*) from sessions) as sessions,
       (select count(*) from shifts) as shifts, (select count(*) from shifts where player_id is null and day >= current_date) as open_shifts,
       (select count(*) from tasks) as tasks, (select count(*) from notifications) as notifications;
