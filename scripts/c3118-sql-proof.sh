#!/usr/bin/env bash
# Prova SQL do cartão #3118 (registro do treino + ponto no servidor + histórico) num Postgres LOCAL descartável (nunca produção).
# Aplica fixture, migrations do 2055 (E1-E3, que leem as mesmas tabelas) e a do cartão; roda supabase/tests/c3118_treino_registro.test.sql
# e uma checagem de concorrência (8 chamadas simultâneas com o mesmo client_id gravam 1 sessão).
# Uso: scripts/c3118-sql-proof.sh [porta]. MIGRATION=<arquivo> troca a migration (usado na prova de mutantes).
set -euo pipefail
PORT="${1:-55618}"
BIN="$(dirname "$(ls /usr/lib/postgresql/*/bin/initdb | sort -V | tail -1)")"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
D="/var/tmp/dizevolv-ops/pg-c3118-$$"
mkdir -p "$D" && chown postgres "$D"
cleanup() { su postgres -s /bin/bash -c "$BIN/pg_ctl -D $D/data -m immediate stop >/dev/null 2>&1 || true"; rm -rf "$D"; }
trap cleanup EXIT
if ss -ltn | grep -q ":$PORT "; then echo "porta $PORT ocupada" >&2; exit 2; fi
su postgres -s /bin/bash -c "$BIN/initdb -D $D/data -A trust -U postgres >/dev/null && $BIN/pg_ctl -D $D/data -o '-p $PORT -k $D -c listen_addresses=127.0.0.1 -c max_connections=50' -l $D/log -w start >/dev/null"
P=(psql -h 127.0.0.1 -p "$PORT" -U postgres -q -v ON_ERROR_STOP=1)
"${P[@]}" -c "create database c3118" >/dev/null
M="$ROOT/supabase/migrations"; T="$ROOT/supabase/tests"
MIG="${MIGRATION:-$M/20261215140000_c3118_treino_registro.sql}"
for f in "$T/fin_local_stub.sql" "$T/c2055_e1_stub.sql" "$T/c2055_e2_stub.sql" \
         "$M/20261111140000_exercise_library.sql" "$M/20261111160000_exercise_library_reference_groups.sql" "$M/20261111180000_exercise_library_v5.sql" \
         "$M/20261111200000_exercise_library_muscle_groups.sql" "$M/20260702240000_workout_execution_logs.sql" "$M/20260712090000_wp05b_fam2_helpers.sql" \
         "$M/20261204100000_c2055_e1_biblioteca_mobilidade.sql" "$M/20261204110000_c2055_e2_semana.sql" "$M/20261204120000_c2055_e3_mapa.sql" \
         "$T/c3118_stub.sql" "$MIG"; do
  "${P[@]}" -d c3118 -f "$f" >/dev/null 2>"$D/err" || { echo "falhou aplicar $f" >&2; cat "$D/err" >&2; exit 1; }
done
OUT="$(psql -h 127.0.0.1 -p "$PORT" -U postgres -d c3118 -q -At -F '|' -f "$T/c3118_treino_registro.test.sql" 2>&1)" || true
echo "$OUT" | grep -v 'transaction is aborted' | grep -E 'FALHA|ERROR|^[0-9]+\|[0-9]+$' | sed 's#psql:[^ ]*/##' || true
if echo "$OUT" | tail -1 | grep -q '|0$'; then echo "PROVA SQL OK (C3118): $(echo "$OUT" | tail -1 | cut -d'|' -f1) asserções"; else echo "PROVA SQL COM FALHAS" >&2; echo "$OUT" | grep -v "transaction is aborted" | sed "s#psql:[^ ]*/##" | tail -15 >&2; exit 1; fi

# Concorrência: 8 chamadas simultâneas, mesmo client_id, dados já gravados de verdade (fora de transação de teste).
Q=(psql -h 127.0.0.1 -p "$PORT" -U postgres -d c3118 -q -At -v ON_ERROR_STOP=1)
"${Q[@]}" -c "
  insert into public.workout_plans (id, patient_id) values ('31180000-0000-0000-0000-00000000c001', '00000000-0000-0000-0000-0000000000e1');
  insert into public.workouts (id, workout_plan_id) values ('31180000-0000-0000-0000-00000000c002', '31180000-0000-0000-0000-00000000c001');" >/dev/null
CALL="set role authenticated; select set_config('request.jwt.claims', json_build_object('sub', (select auth_user_id from public.profiles where id = '00000000-0000-0000-0000-0000000000e1'), 'role','authenticated')::text, false);
select public.record_workout_session('31180000-0000-0000-0000-00000000c002', 'Treino C', (now() at time zone 'America/Sao_Paulo')::date, now() - interval '30 minutes', now(),
  '[{\"exercise_name\":\"Supino reto\",\"set_index\":1,\"weight_kg\":20,\"reps_done\":10},{\"exercise_name\":\"Supino reto\",\"set_index\":2,\"weight_kg\":20,\"reps_done\":9}]', '[{\"exercise_name\":\"Supino reto\",\"note\":\"ombro incomodou\"}]', '31180000-0000-0000-0000-00000000cc01');"
for i in 1 2 3 4 5 6 7 8; do ( "${Q[@]}" -c "$CALL" > "$D/c$i.out" 2>"$D/c$i.err" ) & done; wait
IDS="$(cat "$D"/c*.out | grep -E '^[0-9a-f-]{36}$' | sort -u | wc -l)"
ERRS="$(cat "$D"/c*.err | grep -c . || true)"
SES="$("${Q[@]}" -c "select count(*) from public.workout_session_logs where client_id = '31180000-0000-0000-0000-00000000cc01'")"
SETS="$("${Q[@]}" -c "select count(*) from public.workout_set_logs s join public.workout_session_logs l on l.id = s.session_log_id where l.client_id = '31180000-0000-0000-0000-00000000cc01'")"
NOTES="$("${Q[@]}" -c "select count(*) from public.workout_exercise_notes n join public.workout_session_logs l on l.id = n.session_log_id where l.client_id = '31180000-0000-0000-0000-00000000cc01'")"
if [ "$IDS" = 1 ] && [ "$SES" = 1 ] && [ "$SETS" = 2 ] && [ "$NOTES" = 1 ] && [ "$ERRS" = 0 ]; then echo "CONCORRÊNCIA OK: 8 chamadas, 1 id, 1 sessão, 2 séries, 1 nota"; else echo "CONCORRÊNCIA FALHOU: ids=$IDS sessões=$SES séries=$SETS notas=$NOTES erros=$ERRS" >&2; cat "$D"/c*.err >&2; exit 1; fi
