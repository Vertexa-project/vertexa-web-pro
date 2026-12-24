#!/usr/bin/env bash
# Prova SQL da Entrega 10 (#3428: C22) num Postgres LOCAL descartável (nunca produção). Regras de acesso vêm das
# migrações reais; cada migração nova é aplicada DUAS vezes. Uso: scripts/c3428-e10-sql-proof.sh [porta]
# MUTA=1 roda também as quebras de propósito: cada uma precisa fazer a prova falhar.
set -euo pipefail
PORT="${1:-55922}"
BIN="$(dirname "$(ls /usr/lib/postgresql/*/bin/initdb | sort -V | tail -1)")"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
D="/var/tmp/dizevolv-ops/pg-c3428e10-$$"
mkdir -p "$D" && chown postgres "$D"
cleanup() { su postgres -s /bin/bash -c "$BIN/pg_ctl -D $D/data -m immediate stop >/dev/null 2>&1 || true"; rm -rf "$D"; }
trap cleanup EXIT
if ss -ltn | grep -q ":$PORT "; then echo "porta $PORT ocupada" >&2; exit 2; fi
su postgres -s /bin/bash -c "$BIN/initdb -D $D/data -A trust -U postgres -E UTF8 >/dev/null && $BIN/pg_ctl -D $D/data -o '-p $PORT -k $D -c listen_addresses=127.0.0.1' -l $D/log -w start >/dev/null"
P=(psql -h 127.0.0.1 -p "$PORT" -U postgres -q -v ON_ERROR_STOP=1)
M="$ROOT/supabase/migrations"
export PGOPTIONS="-c client_min_messages=warning"
export PGTZ="America/Sao_Paulo"
fn() { sed -n "/^create or replace function $1(/,/\$\$;[[:space:]]*\r\?\$/p" "$2" | tr -d '\r'; }
{ A="$M/20261210170000_c2570_e6_relatorios_agenda.sql"; fn private.ag_report_can_values "$A"; fn private.ag_report_can_view "$A"
  fn private.ag_is_clinical "$M/20261204170000_c2055_e7_autoagenda.sql"
  G="$M/20261224210000_c3428_e9_regua.sql"; fn private.followup_defaults "$G"; fn private.followup_step_cfg "$G"
  fn private.cpf_is_valid "$M/20261201170000_c2114_e5_import_duplicados_lote.sql"; fn private.import_phone_key "$M/20261120100000_redesign_p4_importar_exportar_pacientes.sql"
  D1="$M/20261219120000_c2570_e1_doctoralia_import.sql"; for f in tele_room ag_after zz_msg pre_consulta; do fn "private.tg_appointments_$f" "$D1"; done
} > "$D/real.sql"; chmod 644 "$D/real.sql"
NEW=(20261224230000_c3428_e10_consultas_estatisticas.sql 20261224231000_c3428_e10_unificar_e_importar.sql 20261224310000_c3428_e10_consultas_nas_tabelas.sql 20261224320000_c3428_e10_profissionais_do_relatorio.sql 20261224330000_c3428_e10_filtro_sem_profissional.sql)

run() { # $1 = banco; $2 = pasta das migrações novas
  "${P[@]}" -c "drop database if exists $1" -c "create database $1 encoding 'UTF8' template template0" >/dev/null
  local files=("$ROOT/supabase/tests/c3428_e10_stub.sql" "$D/real.sql")
  for f in "${NEW[@]}"; do [ -f "$2/$f" ] && files+=("$2/$f" "$2/$f"); done
  for f in "${files[@]}"; do
    PGOPTIONS="-c client_min_messages=warning -c check_function_bodies=off" "${P[@]}" -d "$1" -f "$f" >/dev/null 2>"$D/err" || { echo "falhou aplicar $f" >&2; cat "$D/err" >&2; return 1; }
  done
  OUT="$(PGOPTIONS="-c client_min_messages=notice" "${P[@]}" -d "$1" -At -f "$ROOT/scripts/c3428-e10-proof.sql" 2>&1)" || { echo "$OUT" | tail -15; return 1; }
  echo "$OUT" | tail -1 | grep -q '^FIM|.*|0$'
}

if run e10 "$M"; then echo "PROVA SQL OK (C3428 E10): $(echo "$OUT" | tail -1 | cut -d'|' -f2) asserções, 0 falhas"; echo "$OUT" | grep -o 'TEMPO.*' || true
else echo "PROVA SQL COM FALHAS" >&2; echo "$OUT" | grep -E 'FALHA|ERROR|TEMPO|^FIM' | tail -30 >&2; exit 1; fi

[ "${MUTA:-0}" = 1 ] || exit 0
mut() { # $1 = nome; $2 = arquivo; depois pares: trecho original, trecho quebrado
  rm -rf "$D/mut"; mkdir -p "$D/mut"; for f in "${NEW[@]}"; do cp "$M/$f" "$D/mut/$f"; done
  python3 - "$D/mut/$2" "${@:3}" <<'PY'
import sys
p, pairs = sys.argv[1], sys.argv[2:]
s = open(p).read()
for a, b in zip(pairs[::2], pairs[1::2]):
    assert a in s, "trecho não encontrado: " + a
    s = s.replace(a, b, 1)
open(p, "w").write(s)
PY
  chmod -R a+r "$D/mut"
  if run mut "$D/mut" >/dev/null 2>&1; then echo "QUEBRA NÃO PEGA: $1" >&2; exit 1; else echo "quebra pega: $1"; fi
}
R=${NEW[0]}; I=${NEW[1]}; S=${NEW[2]}; L=${NEW[4]}
mut "sem profissional não filtra" "$L" "or (p_pro = '00000000-0000-0000-0000-000000000000' and a.professional_id is null)" ""
mut "sem local não filtra" "$L" "or (p_unit = '00000000-0000-0000-0000-000000000000' and a.unit_id is null)" ""
mut "sem profissional some da lista" "$L" "x.id = '00000000-0000-0000-0000-000000000000' and a.professional_id is null" "false"
mut "filtro mostra a recepção" "$L" "where x.active or exists" "where true or exists"
mut "quem saiu some do filtro" "$L" "where x.active or exists (select 1 from public.appointments a where (a.professional_id = x.id or (x.id = '00000000-0000-0000-0000-000000000000' and a.professional_id is null)) and a.clinic_id = p_clinic and a.type in ('consulta', 'retorno'))" "where x.active"
mut "filtro sem trava de acesso" "$L" "if not private.ag_report_can_view(p_clinic) then" "if false then"
mut "recepção vê receita" "$S" "'revenue_cents', case when v_vals then t.revenue end" "'revenue_cents', t.revenue"
mut "recepção vê pagamento" "$R" "case when v_vals then b.payment_method end as payment_method" "b.payment_method as payment_method"
mut "taxa conta quem veio 3 vezes só" "$S" "count(*) filter (where n >= 2) as voltaram" "count(*) filter (where n >= 3) as voltaram"
mut "falta conta como consulta" "$S" "select * from b where situation = 'realizada' or" "select * from b where situation in ('realizada','faltou') or"
mut "outros entram no relatório" "$L" "and a.type in ('consulta', 'retorno')
     and a.starts_at" "and a.starts_at"
mut "tabela por serviço conta falta como consulta" "$S" "as name, count(*) as total, count(*) filter (where situation = 'realizada' or (situation in ('agendada','confirmada','em_consulta') and not upcoming)) as consultas" "as name, count(*) as total, count(*) as consultas"
mut "sem dado vira zero por cento" "$S" "case when f.pacientes > 0 then round(f.voltaram * 100.0 / f.pacientes, 1) end" "coalesce(round(f.voltaram * 100.0 / nullif(f.pacientes, 0), 1), 0)"
mut "e-mail ligado por padrão" "$R" "where p.enabled and private" "where private" "enabled boolean not null default false" "enabled boolean not null default true"
mut "e-mail para quem não é mais admin" "$R" "and private.ag_report_is_admin(p.clinic_id, pr.profile_id)" ""
mut "unificar muda a receita" "$I" "coalesce(a.price_cents, up.price_cents, f.default_price_cents)
    from" "a.price_cents
    from"
mut "desfazer atropela mudança" "$I" "and a.clinic_id = p_clinic and a.service_id = m.to_id;" "and a.clinic_id = p_clinic;"
mut "importa duplicado" "$I" "when o.already or o.nth > 1 then 'repetido'" "when o.nth > 1 then 'repetido'"
mut "importada com origem do painel envia" "$I" "'importacao',
           (e ->> 'service_id')" "'painel',
           (e ->> 'service_id')"
mut "régua sai de consulta importada" "$I" "and not (x.step_key in ('d1', 'd15', 'r180')" "and not (x.step_key in ('nada')"
mut "paciente da planilha recebe campanha" "$I" "or exists (select 1 from public.ag_history_import_items h where h.kind = 'patient' and h.target_id = p_patient)))" "))"
mut "prévia grava" "$I" "if not coalesce(p_apply, false) or (v_out" "if (v_out"
