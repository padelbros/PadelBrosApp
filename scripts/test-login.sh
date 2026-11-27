#!/usr/bin/env bash
# Log in to the TEST app without email (no rate limit, works for the fake @example.com people too).
#
#   scripts/test-login.sh          → you (TEST_ADMIN_EMAIL)
#   scripts/test-login.sh lena     → first person in the test DB whose name or email starts with "lena"
#
# Prints a login link (open it in the browser where http://localhost:8000 runs) and a code
# (type it into the app instead). Needs TEST_SUPABASE_SECRET_KEY in .env.test. Refuses to run against live.
set -euo pipefail
cd "$(dirname "$0")/.."

LIVE_REF="nweoqhozcbrkihktqyqc"
set -a; . ./.env.test; set +a
: "${TEST_SUPABASE_URL:?missing in .env.test}" "${TEST_SUPABASE_SECRET_KEY:?TEST_SUPABASE_SECRET_KEY missing in .env.test}" "${TEST_DB_URL:?missing}"
case "$TEST_SUPABASE_URL $TEST_DB_URL" in *"$LIVE_REF"*) echo "REFUSING: .env.test points at the LIVE project."; exit 1;; esac

who="${1:-}"
if [ -z "$who" ]; then
  email="${TEST_ADMIN_EMAIL:?TEST_ADMIN_EMAIL missing in .env.test}"
else
  row=$(psql "$TEST_DB_URL" -X -At -F '|' -v who="$who" <<'SQL'
select email, name from public.players
where active and email is not null and (lower(name) like lower(:'who') || '%' or email like lower(:'who') || '%')
order by name limit 1;
SQL
)
  [ -n "$row" ] || { echo "Nobody in the test DB matches \"$who\"."; exit 1; }
  email=${row%%|*}; echo "Logging in as ${row#*|}"
fi
email=$(printf '%s' "$email" | tr 'A-Z' 'a-z')

api() {  # api METHOD PATH JSON
  curl -sS -X "$1" "$TEST_SUPABASE_URL/auth/v1/$2" -H "apikey: $TEST_SUPABASE_SECRET_KEY" \
    -H "Content-Type: application/json" --data-binary "$3"
}
json() { python3 -I -c 'import json,sys; print(json.dumps(sys.argv[1]))' "$1"; }

# make sure a login account exists (the fake people don't have one yet); "already registered" is fine
api POST admin/users "{\"email\": $(json "$email"), \"email_confirm\": true}" >/dev/null

res=$(api POST admin/generate_link "{\"type\": \"magiclink\", \"email\": $(json "$email"), \"redirect_to\": \"http://localhost:8000/\"}")
python3 -I -c '
import json, sys
d = json.loads(sys.argv[1]); p = d.get("properties", d)
if not p.get("action_link"):
    sys.exit("Supabase refused: " + (d.get("msg") or d.get("message") or d.get("error_description") or str(d)))
print("\nCode for the app: " + p.get("email_otp", "?"))
print("\nOr open this link on THIS computer (same browser as localhost:8000):\n" + p["action_link"] + "\n")
' "$res"
