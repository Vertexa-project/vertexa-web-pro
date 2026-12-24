#!/usr/bin/env bash
# Prova SQL da C17 (#3428 E6) num Postgres LOCAL descartável (nunca produção). Aplica a cadeia da agenda, semeia pacientes antigos,
# aplica as duas migrações da entrega (a nova DUAS vezes) e roda scripts/c3428-e6-proof.sql. Uso: scripts/c3428-e6-sql-proof.sh [porta]
set -euo pipefail
PORT="${1:-55896}"
BIN="${PG_BIN:-/usr/lib/postgresql/17/bin}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
D="/var/tmp/dizevolv-ops/pg-c3428e6-$$"
mkdir -p "$D" && chown postgres "$D"
cleanup() { su postgres -s /bin/bash -c "$BIN/pg_ctl -D $D/data -m immediate stop >/dev/null 2>&1 || true"; rm -rf "$D"; }
trap cleanup EXIT
if ss -ltn | grep -q ":$PORT "; then echo "porta $PORT ocupada" >&2; exit 2; fi
su postgres -s /bin/bash -c "$BIN/initdb -D $D/data -A trust -U postgres -E UTF8 >/dev/null && $BIN/pg_ctl -D $D/data -o '-p $PORT -k $D -c listen_addresses=127.0.0.1' -l $D/log -w start >/dev/null"
P=(psql -h 127.0.0.1 -p "$PORT" -U postgres -q -v ON_ERROR_STOP=1)
"${P[@]}" -c "create database e6 encoding 'UTF8' template template0" >/dev/null
M="$ROOT/supabase/migrations"; T="$ROOT/supabase/tests"; S="$ROOT/scripts"
export PGOPTIONS="-c client_min_messages=warning"
# trechos reais: tarefas da secretaria, chave de telefone e CPF
SEC="$M/20261201180000_c2114_e6_secretaria_hoje.sql"
{ sed -n '/^create table if not exists public.secretary_tasks/,/^create index if not exists secretary_tasks_patient_idx/p' "$SEC"
  sed -n '/^create or replace function private.secretary_clinical/,/^grant execute on function private.secretary_clinical/p' "$SEC"
  sed -n '/^create or replace function public.create_secretary_task/,/^end \$\$;/p' "$SEC"
  sed -n '/^create or replace function private.import_phone_key/,/^\$\$;/p' "$M/20261120100000_redesign_p4_importar_exportar_pacientes.sql"
  sed -n '/^create or replace function private.cpf_is_valid/,/^end \$\$;/p' "$M/20261201170000_c2114_e5_import_duplicados_lote.sql"
  sed -n '/^create table if not exists public.patient_registration_events/,/^);/p;/^create or replace function public.update_patient_registration/,/^\$\$;/p' "$M/20260926120000_wp_patient_admin_edit_01_update_registration.sql"
  echo 'grant select on public.patient_registration_events to authenticated;'
} > "$D/real.sql"; chmod 644 "$D/real.sql"
for f in "$T/fin_local_stub.sql" "$M/20261113100000_fin_e1_base.sql" "$T/a3_stub.sql" "$T/c2055_e7_stub.sql" "$M/20261124100000_auto_a1_pre_consulta.sql" \
  "$M/20261204170000_c2055_e7_autoagenda.sql" "$M/20261210100000_c2570_e2_agenda.sql" "$T/c3428_e6_stub.sql" "$D/real.sql" "$S/c3428-e6-backfill.sql" \
  "$M/20261224110000_c3428_e6_agenda_servico_valor.sql" "$M/20261224120000_c3428_e6_agenda_cadastro_bloqueio_lembrete.sql" "$M/20261224120000_c3428_e6_agenda_cadastro_bloqueio_lembrete.sql" \
  "$M/20261224140000_c3428_e6_contato_na_ficha.sql" "$M/20261224140000_c3428_e6_contato_na_ficha.sql"; do
  "${P[@]}" -d e6 -f "$f" >/dev/null 2>"$D/err" || { echo "falhou aplicar $f" >&2; cat "$D/err" >&2; exit 1; }
done
GOT="$("${P[@]}" -d e6 -At -c "select string_agg(pr.full_name || '=' || coalesce(pt.phone_key, '-') || coalesce('/' || pt.cpf, ''), ',' order by pr.full_name) from public.patients pt join public.profiles pr on pr.id = pt.profile_id")"
WANT="importado=92911110000/52998224725,nao_verificado=-,pedido=92922220000,removido=-"
[ "$GOT" = "$WANT" ] && echo "PREENCHIMENTO OK: $GOT" || { echo "PREENCHIMENTO DIFERENTE: $GOT" >&2; exit 1; }
OUT="$("${P[@]}" -d e6 -At -F '|' -f "$S/c3428-e6-proof.sql" 2>&1)" || true
if echo "$OUT" | tail -1 | grep -q '|0$'; then echo "PROVA SQL OK (C3428 E6): $(echo "$OUT" | tail -1 | cut -d'|' -f1) asserções, 0 falhas"; else echo "PROVA SQL COM FALHAS" >&2; echo "$OUT" | tail -30 >&2; exit 1; fi
