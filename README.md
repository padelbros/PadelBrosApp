# PadelBros App

Internal app for PadelBros (teams, replacement pool, tasks, events, tournaments, shift schedule, chat, push notifications).

**New here? Read [HISTORY.md](HISTORY.md) first** – background, how it was built before, and the rules for working on it.
Live at **https://app.padel-bros.de**.

## How it is built

| Part | Where | What |
|---|---|---|
| Frontend | `app/` | Static PWA, no build step. Almost everything is in `app/index.html` (HTML + CSS + JS). Hosted on **Netlify**. |
| Config | `app/config.js` | Supabase URL + **anon** key (public by design, protected by Row Level Security). |
| Tournaments (staff) | `app/tournaments.js` | The tab "Turniere". Own file, loaded by `index.html`. Running a tournament: `app/tour/` (copies from `turnier/`). QR codes: `app/vendor/qrcode.js` (MIT). |
| Tournaments (guests) | `turnier/` | Public pages without login: sign-up, live view, projector, helper link. **Separate Netlify site** with its own address, see [Turniere](#turniere). |
| Offline / install | `app/sw.js`, `app/pwa.js`, `app/manifest.webmanifest` | Service worker (caches the app shell only), install banner, push display. |
| Database | Supabase project `nweoqhozcbrkihktqyqc` | Tables, RLS policies, RPC functions, triggers, `pg_cron` jobs. |
| DB changes | `supabase/migrations/` | SQL files, one per change, applied in filename order. |
| Push sender | `supabase/functions/send-push/index.ts` | Supabase Edge Function (Deno) that sends Web Push for new rows in `notifications`. |

## Menu and look

The menu has **at most five entries**, defined in `navGroups()` in `app/index.html`. Each entry is a group whose pages are tabs.
A new page becomes a tab in a group, not another menu entry.

| Group | Tabs |
|---|---|
| Heute | Own shift first, then overdue, daily, next |
| Aufgaben | Meine, Alle, Boards, Meldungen, Mehr (Team, Wiederkehrend, Erledigt) |
| Dienstplan | – |
| Termine | Events, Turniere, Trainings, Bewerbungen, Teams |
| Club (admins) | Übersicht, Zuordnen, Trainings, Spieler, Logins |

Players and trainers only have the trainings. Notifications are the bell at the top. Phones show the groups as a bar at the bottom.

- **Orange** is only for the most important button on a page, **red** only for things that are overdue or need someone now. Titles and numbers are black.
- Long lists use `section()` (shortened, "show all"), less important ones `foldList()` (collapsed).
- **Photos** hang on tasks, reports, events, tournaments or the club (`photoBlock()`, table `photos`). The files are in the private bucket `fotos` and are only readable by people who may see the thing they belong to.

## Daily workflow

1. Create a branch from `main` (never push to `main` directly).
2. Test locally against the **test database**: `python3 scripts/dev-server.py` → open http://localhost:8000
   (red "TEST-DATENBANK" badge on the left). Log in with the email in `.env.test` and type the **code** from the mail.
   See [Test environment](#test-environment) below for the one-time setup.
   Only if you really need live data: `python3 scripts/dev-server.py --live` → http://localhost:8001 (⚠️ real people, real data).
3. **If you changed anything in `app/`, bump the cache name in `app/sw.js`**
   (`pb-app-v23` → `pb-app-v24`), otherwise installed apps keep the old version.
4. Commit and push the branch, then open a pull request on GitHub.
5. Check the Netlify preview link in the pull request, then merge. Merging deploys automatically.

## Database changes

Never edit the database "by hand" without also saving the SQL here.

1. Create a new file in `supabase/migrations/` named `YYYYMMDDHHMMSS_short_name.sql`.
2. Write the SQL so it can run more than once (`if not exists`, `create or replace`).
3. Apply it (Supabase SQL editor, or `supabase db push` once the CLI is set up).
4. Commit the file together with the app change that needs it.

`supabase/migrations/20261101000000_baseline.sql` is an export of the live database (structure only,
no data) and contains updates 1–25. It is already marked as applied and is never run again.
Not included in the export: the `storage` schema (avatar bucket + its policies) and `pg_cron` jobs.
The bucket for photos (`fotos`, private) **is** in a migration: `20270102230000_photos.sql`.

After merging to `main`, GitHub Actions (`.github/workflows/supabase-deploy.yml`) runs every
**new** file in `supabase/migrations/` on the **live** database. Write migrations that only add
(new columns/functions), never drop or rename, and make them safe to run twice.

## Test environment

A second, free Supabase project with the same structure as live and **fake data only**.

| File | What |
|---|---|
| `.env.test` | Test project URL, anon key, DB connection string, your email. **Never committed.** Template: `.env.test.example` |
| `scripts/test-db.sh` | `migrate` (run new migrations on the test DB), `seed` (load fake data), `reset` (wipe data + seed), `test` (check the rules in `supabase/test/*_test.sql`), `psql` (SQL shell). Refuses to run against live. |
| `supabase/test/seed.sql` | The fake data: 3 teams, 16 people, sessions, an absence with an applicant, tasks, an event, two months of shifts (some open). Your email from `.env.test` becomes super admin, planner and staff. |
| `supabase/test/tournaments*_test.sql` | Rules of the tournament feature: what guests may do, waiting list, names, check-in, scores, groups, schedule, knockout, helper link. Rolled back at the end. |
| `supabase/test/photos_test.sql` | Who may see, add and delete photos. Rolled back at the end. |
| `supabase/test/overrides.sql` | Test-only fixes applied after migrations (push trigger points at the test project, not live). |
| `scripts/test-login.sh` | Login without email: `scripts/test-login.sh` (you) or `scripts/test-login.sh lena` (any test person). Prints a code and a link. Needs `TEST_SUPABASE_SECRET_KEY` in `.env.test`. |
| `scripts/dev-server.py` | Serves `app/` locally and the guest page at `/turnier/`. Default: test DB on :8000. `--live`: live DB on :8001. Doesn't modify `app/`. |

**One-time setup**
1. Create a free project on supabase.com, copy `.env.test.example` to `.env.test` and fill it in.
2. In the test project: Authentication → URL Configuration → Site URL `http://localhost:8000`, and add it under Redirect URLs.
3. `scripts/test-db.sh migrate && scripts/test-db.sh seed`

**New migration?** Run `scripts/test-db.sh migrate` first and try it in the app on :8000. Only then open the pull request.

Push notifications are switched off in test mode (`send-push` isn't deployed to the test project).

## Turniere

Name fields by number of players, one QR code where players tap their name, optional sign-up by link, waiting list,
name lists for companies, check-in, draws, scores, rankings, knockout, projector view, finals for big tournament days, winners' image and statistics.
Formats: Americano, Mexicano, King of the Court, groups + knockout, knockout, One Point Challenge, Champions League format, round robin.

| Who | Where | Can do |
|---|---|---|
| Managers, admins | App → Turniere | Everything: create, edit, copy, delete, enter names, templates, name lists, courts, sponsor logo, helper access |
| Staff | App → Turniere | Run a tournament (start, scores, next round), see participants, check in, mark as paid |
| Helpers without the app | `turnier/leitung.html#h=…` + PIN | Run this one tournament. No contact details, ends one day after the event |
| Guests | Guest page (`turnier/`) | Tap their name (that checks them in), see their court, report and confirm scores. If switched on: sign up, change or cancel their own entry |
| Projector | `turnier/beamer.html?e=…` | Shows the QR code, courts, ranking, bracket and winners by itself. Move the mouse for settings |

| File | What |
|---|---|
| `turnier/engine.js` | Draws and rankings, pure calculation without page or database |
| `turnier/views.js` | Courts, tables, bracket and score entry, used by phone, projector and staff |
| `turnier/live.js` | Running a tournament (start, rounds, scores, clock, final) for the app and the helper link |
| `app/tour/` | **Copy** of these three files for the app. Never edit here: change `turnier/`, then run `scripts/sync-tour.sh` |
| `scripts/test-tournaments.mjs` | Tests the draws for 8 to 200 players in every format and checks that the copies match. Needs only Node |

**How scores count:** a player reports, the other team confirms. Without an answer it counts after 2 minutes. If both
teams report something different, the match is marked and staff decide. Staff can correct a score until the next
knockout match has one.

**How players get in:** there is one QR code per event. Names are visible and can be picked from 24 hours before the
start until 12 hours after the end, tapping one checks the player in from 3 hours before. There is no password, so
anyone with the code can pick any name. That's why a picked name can only play and report scores. Changing, cancelling
and contact details need the personal link from the sign-up. Self sign-up is a switch per event and off by default.

**Names:** the first name is enough. If a first name appears twice in an event, letters of the last name are added
("Mika S."). The statistics recognise people across events by their full name, so they're only reliable with last names.

**Groups:** you choose the number of groups, assign teams by hand or by draw, and give each group its own court
(`tour_matches.courts`, empty means any court). Afterwards either the best teams play a knockout, or everyone plays on
in gold, silver and bronze (knockout matches with `grp` 1, 2, 3). "Spielplan ändern" changes courts and order while
the tournament is running (`tour_plan`).

**One Point Challenge:** a knockout where every match is a single point (`onepoint`, scoring "race" to 1), in pairs or alone.
In every knockout the first round can be set by hand. "Später spielen" puts a called match back in the queue.

**Timed matches** count games like normal padel (4:3, `unit: "games"`) or points (`unit: "points"`).

**Playtomic level:** off by default, a switch per tournament (`use_level`). Only staff and helpers see levels.

**Rules to keep**
- Tournament guests are never rows in `players`, and they have no login. A login would let them register in the app.
- Guests have no rights on any table. They can call exactly the functions listed at the end of
  `supabase/migrations/20261230150000_tournaments_play.sql`, plus `tour_pick` and `tour_plan`, minus `tour_login` and
  `tour_list_teams` (`20270102170000_tournaments_names.sql`, `20270102190000_tournaments_brackets.sql`). The ones for running a tournament also need a helper key.
- New database functions are callable by everyone by default. Every new `tour_` function needs its own
  `revoke` / `grant`. `scripts/test-db.sh test` fails if a guest can call too much.
- Phones and the projector get the first name and at most 4 letters of the last name, never contact details.
- The old columns `level_min` and `level_max` aren't used anymore and stay empty.
- Contact details are deleted 30 days after the event, names after 2 years (`tour_cleanup()`, runs every night).

**One-time setup of the guest page** (after the first merge)
1. Netlify → Add new project → Import from GitHub → this repository.
2. Base directory: `turnier`. Build command: empty. Publish directory: `turnier`. Deploy.
3. Put the new address into `app/config.js` as `tournamentUrl` (no slash at the end). Until then the app shows no links or QR codes.
4. Fill in `privacyUrl` and `imprintUrl` in `turnier/config.js` before sending the first public link.
5. Once a real evening went well: move the domain padelbros-tournament.de from the old tool to this site and change `tournamentUrl`.
   Links and codes sent before that contain the old address, so do this between two tournaments.

**Try it locally:** `scripts/test-db.sh migrate && scripts/test-db.sh seed`, then `python3 scripts/dev-server.py`.
The seed data contains an event that is ready to start ("Übungsabend", under "Läuft gerade").

| Page | Address |
|---|---|
| App | http://localhost:8000 |
| Guest page | http://localhost:8000/turnier/?e=testturnier |
| Projector | http://localhost:8000/turnier/beamer.html?e=testabend |
| Helper link, PIN 1234 | http://localhost:8000/turnier/leitung.html#h=5eed0000-0000-4000-8000-0000000000a1 |

## Edge Function

Deployed automatically by GitHub Actions when `supabase/functions/send-push/` changes on `main`
(or by hand: Actions → Supabase deploy → Run workflow). Don't edit it in the dashboard anymore.
Secrets (`SUPABASE_SERVICE_ROLE_KEY`, VAPID keys in table `push_keys`) live in Supabase, **never in this repo**.

## Open TODOs

- [x] Export current DB schema as baseline migration
- [x] Push repo to GitHub
- [x] Connect Netlify to GitHub for automatic deploys
- [x] Enable auto-deploy of the send-push function
- [x] Test environment: second Supabase project for local testing (Netlify previews still use live)
- [ ] Protect `main` (pull requests required) and invite contributors
