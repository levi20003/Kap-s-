#!/bin/bash
# Community database tests on a real PostgreSQL (16+): a fresh database, the Supabase stand-ins (roles, auth.uid(), storage),
# the migrations, then rls, social (0005), engage (0006) and fixes (0007) as different users. Everything runs twice: in a database that
# gives no rights by itself, and in one that gives them all to every role, as a Supabase project does. The rights after the migrations
# must be the same in both. Usage: tests/db/run.sh   (PSQL="psql -h … -U …" to use another server)
set -euo pipefail
cd "$(dirname "$0")/../.."
PSQL=${PSQL:-"runuser -u postgres -- psql"}
TMP=$(mktemp -d); DB=
drop() { [ -z "$DB" ] || $PSQL -q -c "drop database if exists $DB" >/dev/null; DB=; }
trap 'drop; rm -rf "$TMP"' EXIT
run() { $PSQL -q -v ON_ERROR_STOP=1 -d "$DB" "$@"; }
for rights in none supabase; do
  [ $rights = none ] && echo "== alapjogok nélkül" || echo "== a Supabase alapjogaival"
  DB=kapas_test_$$_$rights
  $PSQL -q -c "create database $DB" >/dev/null
  run -f tests/db/supabase_stub.sql >/dev/null
  [ $rights = none ] || run -f tests/db/supabase_default_rights.sql >/dev/null
  for m in supabase/migrations/*.sql; do run -f "$m" >/dev/null; done
  run -At -f tests/db/rights.sql > "$TMP/$rights"
  for t in rls social engage fixes; do run -f tests/db/$t.test.sql; done 2>&1 | sed -n -e 's/^.*NOTICE:  //p' -e 's/^.*ERROR: /HIBA: /p' -e '/^LINE\|^DETAIL\|^CONTEXT/p' | tee -a "$TMP/out"
  drop
done
if ! diff "$TMP/none" "$TMP/supabase"; then echo "HIBA: a migrációk utáni jogok függenek a projekt alapjogaitól (fent: < nélkülük, > velük)"; exit 1; fi
echo "Adatbázis-tesztek: rendben ($(($(grep -c '^OK ' "$TMP/out") / 2)) ellenőrzés, alapjogok nélkül és a Supabase alapjogaival is, $(wc -l < "$TMP/none") jog egyezik)"
