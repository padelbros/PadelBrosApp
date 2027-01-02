#!/usr/bin/env bash
# Manage the TEST Supabase database. Reads connection details from .env.test.
#
#   scripts/test-db.sh migrate   apply migrations that haven't run on the test DB yet (+ test overrides)
#   scripts/test-db.sh seed      add the fake test data (safe to run again)
#   scripts/test-db.sh reset     DELETE ALL DATA in the test DB, then seed again (structure stays)
#   scripts/test-db.sh test      check the tournament rules (rolled back, leaves no data behind)
#   scripts/test-db.sh psql      open a SQL shell on the test DB
#
# Refuses to run against the live project.
set -euo pipefail
cd "$(dirname "$0")/.."

LIVE_REF="nweoqhozcbrkihktqyqc"
[ -f .env.test ] || { echo "Missing .env.test – copy .env.test.example and fill it in."; exit 1; }
set -a; . ./.env.test; set +a
: "${TEST_DB_URL:?TEST_DB_URL missing in .env.test}" "${TEST_SUPABASE_URL:?TEST_SUPABASE_URL missing}" "${TEST_SUPABASE_ANON_KEY:?TEST_SUPABASE_ANON_KEY missing}"

# Safety: never touch live, and the DB URL must belong to the same project as the API URL
case "$TEST_DB_URL $TEST_SUPABASE_URL" in *"$LIVE_REF"*) echo "REFUSING: .env.test points at the LIVE project."; exit 1;; esac
TEST_REF=$(printf '%s' "$TEST_SUPABASE_URL" | sed -E 's#https://([a-z0-9]+)\.supabase\.co.*#\1#')
case "$TEST_DB_URL" in *"$TEST_REF"*) ;; *) echo "REFUSING: TEST_DB_URL is not for project $TEST_REF."; exit 1;; esac

PSQL=(psql "$TEST_DB_URL" -X -q -v ON_ERROR_STOP=1)

migrate() {
  "${PSQL[@]}" -c "create schema if not exists supabase_migrations;
    create table if not exists supabase_migrations.schema_migrations (version text primary key, statements text[], name text);"
  local applied f base version name n=0
  applied=$("${PSQL[@]}" -At -c "select version from supabase_migrations.schema_migrations")
  for f in supabase/migrations/*.sql; do
    base=$(basename "$f" .sql); version=${base%%_*}; name=${base#*_}
    grep -qx "$version" <<<"$applied" && continue
    echo "→ applying $base"
    # each file runs in its own transaction together with its bookkeeping row
    "${PSQL[@]}" -1 -f "$f" -c "insert into supabase_migrations.schema_migrations (version, name) values ('$version', '$name')" >/dev/null
    n=$((n + 1))
  done
  echo "$n new migration(s) applied."
  sed -e "s#__TEST_SUPABASE_URL__#$TEST_SUPABASE_URL#g" -e "s#__TEST_SUPABASE_ANON_KEY__#$TEST_SUPABASE_ANON_KEY#g" \
    supabase/test/overrides.sql | "${PSQL[@]}" -1 -f - >/dev/null
  echo "Test overrides applied (push → $TEST_REF)."
}

seed() {
  : "${TEST_ADMIN_EMAIL:?TEST_ADMIN_EMAIL missing in .env.test}"
  "${PSQL[@]}" -1 -v admin_email="$TEST_ADMIN_EMAIL" -f supabase/test/seed.sql
  echo "Seed data loaded. Log in at http://localhost:8000 with $TEST_ADMIN_EMAIL."
}

reset() {
  echo "This deletes ALL data in the test database ($TEST_REF). Structure is kept."
  read -r -p "Type 'reset' to continue: " ok; [ "$ok" = "reset" ] || { echo "Cancelled."; exit 1; }
  "${PSQL[@]}" -c "do \$\$ begin execute (select 'truncate ' || string_agg(format('%I.%I', schemaname, tablename), ', ') || ' restart identity cascade'
      from pg_tables where schemaname = 'public'); end \$\$;"
  echo "All data deleted."
  seed
}

case "${1:-}" in
  migrate) migrate ;;
  seed) seed ;;
  reset) reset ;;
  test) for f in supabase/test/tournaments_test.sql supabase/test/tournaments_play_test.sql; do "${PSQL[@]}" -At -f "$f"; done ;;
  psql) exec psql "$TEST_DB_URL" -X ;;
  *) sed -n '2,10p' "$0" | sed 's/^# \{0,1\}//'; exit 1 ;;
esac
