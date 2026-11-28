#!/usr/bin/env bash
# Applies supabase/migrations to a fresh PostgreSQL database and runs supabase/tests/db_test.sql.
# - With DATABASE_URL set (CI: a postgres service container), a temporary database is created there.
# - Otherwise a throwaway local cluster is started from the installed PostgreSQL binaries.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
LOG="$(mktemp)"
cleanup_cmds=()
cleanup() { for c in "${cleanup_cmds[@]:-}"; do eval "$c" || true; done; rm -f "$LOG"; }
trap cleanup EXIT

if [[ -n "${DATABASE_URL:-}" ]]; then
  DB="cbw_test_$$"
  psql "$DATABASE_URL" -qAt -c "create database $DB" >/dev/null
  cleanup_cmds+=("psql \"$DATABASE_URL\" -qAt -c 'drop database if exists $DB' >/dev/null")
  URL="${DATABASE_URL%/*}/$DB"
  run_psql() { psql "$URL" -X -q -v ON_ERROR_STOP=1 "$@"; }
else
  PGBIN="$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1)"
  [[ -x "$PGBIN/initdb" ]] || { echo "找不到 PostgreSQL，請設定 DATABASE_URL"; exit 2; }
  TMP="$(mktemp -d)"
  chmod 777 "$TMP"
  AS=()
  if [[ "$(id -u)" == "0" ]]; then AS=(su postgres -c); fi
  as_pg() { if [[ ${#AS[@]} -gt 0 ]]; then "${AS[@]}" "$*"; else bash -c "$*"; fi; }
  as_pg "$PGBIN/initdb -D $TMP/data -U postgres -A trust -E UTF8 --locale=C.UTF-8 >/dev/null"
  as_pg "$PGBIN/pg_ctl -D $TMP/data -o '-k $TMP -p 54329 -c listen_addresses=' -l $TMP/log -w start >/dev/null"
  cleanup_cmds+=("as_pg \"$PGBIN/pg_ctl -D $TMP/data -m immediate stop >/dev/null\"" "rm -rf $TMP")
  run_psql() { psql -h "$TMP" -p 54329 -U postgres -d postgres -X -q -v ON_ERROR_STOP=1 "$@"; }
fi

run_psql -f "$ROOT/supabase/tests/supabase_shim.sql" >/dev/null
for f in "$ROOT"/supabase/migrations/*.sql; do
  run_psql -f "$f" >/dev/null
done
set +e
run_psql -f "$ROOT/supabase/tests/db_test.sql" >/dev/null 2>"$LOG"
status=$?
set -e
sed -E 's/^psql:[^:]+:[0-9]+: //; s/^(NOTICE|WARNING):  //' "$LOG" | grep -v '^$' || true
pass=$(grep -c 'NOTICE:  ok - ' "$LOG" || true)
fail=$(grep -c 'WARNING:  not ok - ' "$LOG" || true)
echo "資料庫測試：${pass} 通過，${fail} 失敗"
if [[ $status -ne 0 ]]; then echo "測試腳本中途發生錯誤（exit $status）"; exit 1; fi
[[ "$fail" == "0" && "$pass" -gt 0 ]]
