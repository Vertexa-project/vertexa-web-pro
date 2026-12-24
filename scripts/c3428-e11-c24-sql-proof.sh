#!/usr/bin/env bash
# Prova SQL da C24 (#3428 E11: marca na página pública) num Postgres LOCAL descartável (nunca produção).
# Uso: scripts/c3428-e11-c24-sql-proof.sh [porta] 
set -euo pipefail
PORT="${1:-55924}"
BIN="$(dirname "$(ls /usr/lib/postgresql/*/bin/initdb | sort -V | tail -1)")"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
D="/var/tmp/dizevolv-ops/pg-c3428e11-$$"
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
BASE=("$T/fin_local_stub.sql" "$M/20261113100000_fin_e1_base.sql" "$T/a3_stub.sql" "$T/c2055_e7_stub.sql"
  "$M/20261113180000_fin_e2_vendas.sql" "$T/fin_e4_stub.sql" "$T/fin_e5_stub.sql" "$M/20261113230000_fin_e3_estoque.sql" "$M/20261114090000_fin_e4_atendimento.sql"
  "$M/20261114100000_fin_e4_clinical_pro.sql" "$T/fin_e6_stub.sql" "$M/20261114180000_fin_e5_repasse.sql" "$M/20261115100000_fin_e6_fechamento.sql" "$M/20261115120000_fin_e6_answer_refresh.sql"
  "$M/20261116100000_fin_e7_painel.sql" "$M/20261124100000_auto_a1_pre_consulta.sql" "$M/20261204170000_c2055_e7_autoagenda.sql" "$M/20261210100000_c2570_e2_agenda.sql"
  "$T/c2570_e3_stub.sql" "$M/20261210150000_c2570_e3_pagina_publica.sql" "$M/20261210160000_c2570_e4_teleconsulta.sql" "$M/20261210170000_c2570_e6_relatorios_agenda.sql"
  "$M/20261210180000_c2570_d196_ajustes.sql" "$T/c2570_e5_stub.sql" "$M/20261210200000_c2570_e5_mensagens_automaticas.sql" "$D/e6stub.sql" "$D/real.sql"
  "$M/20261224110000_c3428_e6_agenda_servico_valor.sql" "$M/20261224120000_c3428_e6_agenda_cadastro_bloqueio_lembrete.sql" "$M/20261224130000_c3428_e6_mensagens_agenda.sql")
"${P[@]}" -c "create database base encoding 'UTF8' template template0" >/dev/null
for f in "${BASE[@]}"; do "${P[@]}" -d base -f "$f" >/dev/null 2>"$D/err" || { echo "falhou aplicar $f" >&2; cat "$D/err" >&2; exit 1; }; done

"${P[@]}" -d base >/dev/null <<'SQL'
alter table public.clinics add column if not exists logo_path text, add column if not exists brand_color text;
alter table public.professionals add column if not exists registry_number text;
insert into public.clinics (id, name) values ('0772a4aa-bf03-482b-8512-ea6557f06a04', 'Clínica Teste') on conflict do nothing;
insert into public.ag_settings (clinic_id, public_slug, public_booking_enabled) values ('0772a4aa-bf03-482b-8512-ea6557f06a04', 'clinica-teste-c24', true) on conflict (clinic_id) do update set public_slug = excluded.public_slug;
SQL
for _ in 1 2; do "${P[@]}" -d base -f "$M/20261224250000_c3428_e11_pagina_publica_marca.sql"; done
PGOPTIONS="" "${P[@]}" -d base -1 -f "$S/c3428-e11-c24-proof.sql"
