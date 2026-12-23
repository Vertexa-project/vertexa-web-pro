#!/usr/bin/env bash
# Sobe um Postgres descartável (socket local, sem rede), roda a prova das migrações do #3428 E5 e apaga tudo.
set -euo pipefail
cd "$(dirname "$0")/.."
BIN="${PG_BIN:-/usr/lib/postgresql/17/bin}"
DIR="$(mktemp -d /var/tmp/c3428-e5.XXXXXX)"
RUN=(); [ "$(id -u)" = 0 ] && RUN=(runuser -u postgres --)
cleanup() { "${RUN[@]}" "$BIN/pg_ctl" -D "$DIR/data" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$DIR"; }
trap cleanup EXIT
mkdir -p "$DIR/repo/supabase"
cp -r supabase/migrations supabase/tests "$DIR/repo/supabase/"
chmod -R a+rX "$DIR"
[ "$(id -u)" = 0 ] && chown postgres "$DIR"
cd "$DIR/repo"
"${RUN[@]}" "$BIN/initdb" -D "$DIR/data" -A trust -E UTF8 >/dev/null
"${RUN[@]}" "$BIN/pg_ctl" -D "$DIR/data" -l "$DIR/log" -o "-k $DIR -c listen_addresses=''" -w start >/dev/null
"${RUN[@]}" "$BIN/psql" -X -q -h "$DIR" -d postgres -f supabase/tests/c3428_e5_canais.test.sql
