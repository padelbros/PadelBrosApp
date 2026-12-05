# PadelBros App

Internal app for PadelBros (teams, replacement pool, tasks, events, shift schedule, chat, push notifications).

**New here? Read [HISTORY.md](HISTORY.md) first** – background, how it was built before, and the rules for working on it.
Live at **https://app.padel-bros.de**.

## How it is built

| Part | Where | What |
|---|---|---|
| Frontend | `app/` | Static PWA, no build step. Almost everything is in `app/index.html` (HTML + CSS + JS). Hosted on **Netlify**. |
| Config | `app/config.js` | Supabase URL + **anon** key (public by design, protected by Row Level Security). |
| Offline / install | `app/sw.js`, `app/pwa.js`, `app/manifest.webmanifest` | Service worker (caches the app shell only), install banner, push display. |
| Database | Supabase project `nweoqhozcbrkihktqyqc` | Tables, RLS policies, RPC functions, triggers, `pg_cron` jobs. |
| DB changes | `supabase/migrations/` | SQL files, one per change, applied in filename order. |
| Push sender | `supabase/functions/send-push/index.ts` | Supabase Edge Function (Deno) that sends Web Push for new rows in `notifications`. |

## Daily workflow

1. Create a branch from `main` (never push to `main` directly).
2. Test locally against the **test database**: `python3 scripts/dev-server.py` → open http://localhost:8000
   (red "TEST-DATENBANK" badge bottom left). Log in with the email in `.env.test` and type the **code** from the mail.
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

After merging to `main`, GitHub Actions (`.github/workflows/supabase-deploy.yml`) runs every
**new** file in `supabase/migrations/` on the **live** database. Write migrations that only add
(new columns/functions), never drop or rename, and make them safe to run twice.

## Test environment

A second, free Supabase project with the same structure as live and **fake data only**.

| File | What |
|---|---|
| `.env.test` | Test project URL, anon key, DB connection string, your email. **Never committed.** Template: `.env.test.example` |
| `scripts/test-db.sh` | `migrate` (run new migrations on the test DB), `seed` (load fake data), `reset` (wipe data + seed), `psql` (SQL shell). Refuses to run against live. |
| `supabase/test/seed.sql` | The fake data: 3 teams, 16 people, sessions, an absence with an applicant, tasks, an event, two months of shifts (some open). Your email from `.env.test` becomes super admin, planner and staff. |
| `supabase/test/overrides.sql` | Test-only fixes applied after migrations (push trigger points at the test project, not live). |
| `scripts/test-login.sh` | Login without email: `scripts/test-login.sh` (you) or `scripts/test-login.sh lena` (any test person). Prints a code and a link. Needs `TEST_SUPABASE_SECRET_KEY` in `.env.test`. |
| `scripts/dev-server.py` | Serves `app/` locally. Default: test DB on :8000. `--live`: live DB on :8001. Doesn't modify `app/`. |

**One-time setup**
1. Create a free project on supabase.com, copy `.env.test.example` to `.env.test` and fill it in.
2. In the test project: Authentication → URL Configuration → Site URL `http://localhost:8000`, and add it under Redirect URLs.
3. `scripts/test-db.sh migrate && scripts/test-db.sh seed`

**New migration?** Run `scripts/test-db.sh migrate` first and try it in the app on :8000. Only then open the pull request.

Push notifications are switched off in test mode (`send-push` isn't deployed to the test project).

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
