#!/usr/bin/env bash
# Prova SQL da C23 (#3428 E10: salas, resumo do mês e dinheiro só de quem pode) num Postgres LOCAL descartável (nunca produção).
# Uso: scripts/c3428-e10-c23-sql-proof.sh [porta]   ·   MUTA=1 roda as quebras de propósito (cada uma precisa fazer a prova falhar).
set -euo pipefail
PORT="${1:-55923}"
BIN="$(dirname "$(ls /usr/lib/postgresql/*/bin/initdb | sort -V | tail -1)")"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
D="/var/tmp/dizevolv-ops/pg-c3428e10-$$"
mkdir -p "$D" && chown postgres "$D"
cleanup() { su postgres -s /bin/bash -c "$BIN/pg_ctl -D $D/data -m immediate stop >/dev/null 2>&1 || true"; rm -rf "$D"; }
trap cleanup EXIT
if ss -ltn | grep -q ":$PORT "; then echo "porta $PORT ocupada" >&2; exit 2; fi
su postgres -s /bin/bash -c "$BIN/initdb -D $D/data -A trust -U postgres -E UTF8 >/dev/null && $BIN/pg_ctl -D $D/data -o '-p $PORT -k $D -c listen_addresses=127.0.0.1 -c jit=off' -l $D/log -w start >/dev/null"
P=(psql -h 127.0.0.1 -p "$PORT" -U postgres -q -v ON_ERROR_STOP=1)
M="$ROOT/supabase/migrations"; T="$ROOT/supabase/tests"; S="$ROOT/scripts"
export PGOPTIONS="-c client_min_messages=warning" PGTZ="America/Sao_Paulo"
fn() { sed -n "/^create or replace function $1(/,/^end \$\$;/p" "$2" | tr -d '\r'; }
SEC="$M/20261201180000_c2114_e6_secretaria_hoje.sql"
{ sed -n '/^create table if not exists public.secretary_tasks/,/^create index if not exists secretary_tasks_patient_idx/p' "$SEC"
  sed -n '/^create or replace function private.secretary_clinical/,/^grant execute on function private.secretary_clinical/p' "$SEC"
  sed -n '/^create or replace function public.create_secretary_task/,/^end \$\$;/p' "$SEC"
  sed -n '/^create or replace function private.import_phone_key/,/^\$\$;/p' "$M/20261120100000_redesign_p4_importar_exportar_pacientes.sql"
  sed -n '/^create or replace function private.cpf_is_valid/,/^end \$\$;/p' "$M/20261201170000_c2114_e5_import_duplicados_lote.sql"
  sed -n '/^create table if not exists public.patient_registration_events/,/^);/p;/^create or replace function public.update_patient_registration/,/^\$\$;/p' "$M/20260926120000_wp_patient_admin_edit_01_update_registration.sql"
  echo 'grant select on public.patient_registration_events to authenticated;'
  # as três funções reais que devolvem texto de mensagem (a migração troca o trecho do corpo nelas)
  echo 'create table if not exists public.chat_channels (id uuid primary key, patient_id uuid); create table if not exists public.chat_messages (id uuid, channel_id uuid, sender_role text, sender_profile_id uuid, body text, created_at timestamptz);'
  fn public.comm_timeline "$M/20261201200000_c2114_e8_comunicacao_integrada.sql"
  fn public.followup_detail "$M/20261224200000_c3428_e9_acompanhamento.sql"
  echo 'grant execute on function public.comm_timeline(uuid, integer) to authenticated;'
} > "$D/real.sql"; chmod 644 "$D/real.sql"
# o stub da E6 sem as duas tabelas que a página pública (aplicada aqui) já criou
{ sed '/^create table public.patient_import_origin/d;/^create table public.ag_public_requests/,/created_at timestamptz not null default now());$/d' "$T/c3428_e6_stub.sql"
  echo 'alter table public.patient_import_origin add column if not exists cpf_key text;'; } > "$D/e6stub.sql"; chmod 644 "$D/e6stub.sql"
NEW=(20261224240000_c3428_e10_clinica_multiprofissional.sql 20261224241000_c3428_e10_dinheiro_so_de_quem_pode.sql)
BASE=("$T/fin_local_stub.sql" "$M/20261113100000_fin_e1_base.sql" "$T/a3_stub.sql" "$T/c2055_e7_stub.sql"
  "$M/20261113180000_fin_e2_vendas.sql" "$T/fin_e4_stub.sql" "$T/fin_e5_stub.sql" "$M/20261113230000_fin_e3_estoque.sql" "$M/20261114090000_fin_e4_atendimento.sql"
  "$M/20261114100000_fin_e4_clinical_pro.sql" "$T/fin_e6_stub.sql" "$M/20261114180000_fin_e5_repasse.sql" "$M/20261115100000_fin_e6_fechamento.sql" "$M/20261115120000_fin_e6_answer_refresh.sql"
  "$M/20261116100000_fin_e7_painel.sql" "$M/20261124100000_auto_a1_pre_consulta.sql" "$M/20261204170000_c2055_e7_autoagenda.sql" "$M/20261210100000_c2570_e2_agenda.sql"
  "$T/c2570_e3_stub.sql" "$M/20261210150000_c2570_e3_pagina_publica.sql" "$M/20261210160000_c2570_e4_teleconsulta.sql" "$M/20261210170000_c2570_e6_relatorios_agenda.sql"
  "$M/20261210180000_c2570_d196_ajustes.sql" "$T/c2570_e5_stub.sql" "$M/20261210200000_c2570_e5_mensagens_automaticas.sql" "$D/e6stub.sql" "$D/real.sql"
  "$M/20261224110000_c3428_e6_agenda_servico_valor.sql" "$M/20261224120000_c3428_e6_agenda_cadastro_bloqueio_lembrete.sql" "$M/20261224130000_c3428_e6_mensagens_agenda.sql")
"${P[@]}" -c "create database base encoding 'UTF8' template template0" >/dev/null
for f in "${BASE[@]}"; do "${P[@]}" -d base -f "$f" >/dev/null 2>"$D/err" || { echo "falhou aplicar $f" >&2; cat "$D/err" >&2; exit 1; }; done

run() { # $1 = banco; $2 = pasta das migrações novas
  "${P[@]}" -c "drop database if exists $1" -c "create database $1 template base" >/dev/null
  for f in "${NEW[@]}"; do for _ in 1 2; do
    "${P[@]}" -d "$1" -f "$2/$f" >/dev/null 2>"$D/err" || { echo "falhou aplicar $f" >&2; cat "$D/err" >&2; return 1; }
  done; done
  OUT="$("${P[@]}" -d "$1" -At -F '|' -f "$S/c3428-e10-c23-proof.sql" 2>&1)" || { echo "$OUT" | tail -15; return 1; }
  echo "$OUT" | tail -1 | grep -q '^FIM|.*|0$'
}

if run e10 "$M"; then echo "PROVA SQL OK (C3428 E10): $(echo "$OUT" | tail -1 | cut -d'|' -f2) asserções, 0 falhas (migrações aplicadas 2x)"; echo "$OUT" | grep '^TEMPO' || true
else echo "PROVA SQL COM FALHAS" >&2; echo "$OUT" | grep -E 'FALHA|ERROR|^FIM|CONTEXT' | head -30 >&2; exit 1; fi

[ "${MUTA:-0}" = 1 ] || exit 0
mut() { # $1 = nome; $2 = arquivo; $3 = trecho original; $4 = trecho quebrado
  rm -rf "$D/mut"; mkdir -p "$D/mut"; for f in "${NEW[@]}"; do cp "$M/$f" "$D/mut/$f"; done
  python3 - "$D/mut/$2" "$3" "$4" <<'PY'
import sys
p, a, b = sys.argv[1:]
s = open(p).read()
assert a in s, "trecho não encontrado: " + a
open(p, "w").write(s.replace(a, b, 1))
PY
  chmod -R a+r "$D/mut"
  if run mut "$D/mut" >/dev/null 2>&1; then echo "QUEBRA NÃO PEGA: $1" >&2; exit 1; else echo "quebra pega: $1"; fi
}
A=${NEW[0]}; B=${NEW[1]}
mut "coluna de valor continua legível" "$B" "and a.attname not in ('price_cents', 'payment_method', 'payment_status');" "and a.attname not in ('payment_method');"
mut "quem não vê pode alterar o valor" "$B" "if current_user <> 'authenticated' or" "if true or"
mut "texto da cobrança aparece" "$B" "then 'Mensagem com o valor da consulta de outro profissional.'" "then p_body"
mut "função de valor devolve tudo" "$A" "and (v_all or a.professional_id = any (v_self)" "and (true or a.professional_id = any (v_self)"
mut "paciente em comum libera o valor" "$A" "or (p_pro is null and p_patient is not null and private.is_common_professional_of_patient(p_patient))" "or (p_patient is not null and private.is_common_professional_of_patient(p_patient))"
mut "resumo do profissional traz todos" "$A" "into v_self from public.professionals pr where pr.clinic_id = p_clinic and private.owns_professional(pr.id);
    select coalesce(array_agg(u.id)" "into v_self from public.professionals pr where pr.clinic_id = p_clinic;
    select coalesce(array_agg(u.id)"
mut "qualquer um cadastra sala" "$A" "if not private.is_clinic_admin(p_clinic) then raise exception 'forbidden'" "if not private.is_clinic_member(p_clinic) then raise exception 'forbidden'"
mut "sala de outra clínica aceita" "$A" "if r.id is null or r.clinic_id <> new.clinic_id then" "if r.id is null then"
mut "cancelada ocupa a sala" "$A" "and coalesce(a.situation, 'agendada') not in ('cancelada_profissional', 'cancelada_paciente')
       and exists" "and exists"
mut "bloqueio não desconta da ocupação" "$A" "select f.pid, f.day, f.m - coalesce(" "select f.pid, f.day, f.m || coalesce("
