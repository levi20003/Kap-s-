#!/bin/bash
# Community database tests on a real PostgreSQL (16+): a fresh database, the Supabase stand-ins (roles, auth.uid(), storage),
# the migrations, then rls.test.sql, social.test.sql (0005) and engage.test.sql (0006) as different users. Usage: tests/db/run.sh   (PSQL="psql -h … -U …" to use another server)
set -euo pipefail
cd "$(dirname "$0")/../.."
PSQL=${PSQL:-"runuser -u postgres -- psql"}
DB=kapas_test_$$
$PSQL -q -c "create database $DB" >/dev/null
trap '$PSQL -q -c "drop database if exists $DB" >/dev/null' EXIT
run() { $PSQL -q -v ON_ERROR_STOP=1 -d "$DB" "$@"; }
run -f tests/db/supabase_stub.sql >/dev/null
for m in supabase/migrations/*.sql; do run -f "$m" >/dev/null; done
for t in rls social engage; do run -f tests/db/$t.test.sql; done 2>&1 | sed -n -e 's/^.*NOTICE:  //p' -e 's/^.*ERROR: /HIBA: /p' -e '/^LINE\|^DETAIL\|^CONTEXT/p'
echo "Adatbázis-tesztek: rendben"
