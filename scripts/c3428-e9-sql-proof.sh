#!/usr/bin/env bash
# Prova SQL da Entrega 9 (#3428: C19, C20, C21) num Postgres LOCAL descartável (nunca produção). Regras de acesso vêm das
# migrações reais; cada migração nova é aplicada DUAS vezes. Uso: scripts/c3428-e9-sql-proof.sh [porta]
# MUTA=1 roda também as quebras de propósito: cada uma precisa fazer a prova falhar.
set -euo pipefail
PORT="${1:-55899}"
BIN="$(dirname "$(ls /usr/lib/postgresql/*/bin/initdb | sort -V | tail -1)")"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
D="/var/tmp/dizevolv-ops/pg-c3428e9-$$"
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
{ A="$M/20260903090000_wp_platform_02_clinic_lifecycle.sql"
  fn private.is_clinic_admin "$A"; fn private.is_clinic_staff "$A"; fn private.is_common_professional_of_patient "$A"
  fn private.secretary_clinical "$M/20261201180000_c2114_e6_secretaria_hoje.sql"
  C="$M/20261025090000_wp_campaigns_a.sql"; fn private.campaign_render "$C"; fn private.patient_last_activity_day "$C"; fn private.broadcast_recipients "$C"
  F="$M/20261222180000_c3428_e3_prontuario_desfecho.sql"; fn private.clinic_feature_on "$F"; fn public.clinic_feature_set "$F"
} > "$D/real.sql"; chmod 644 "$D/real.sql"
NEW=(20261224200000_c3428_e9_acompanhamento.sql 20261224210000_c3428_e9_regua.sql 20261224220000_c3428_e9_resumo_diario.sql 20261224270000_c3428_e9_contagem_ativos.sql 20261224280000_c3428_e9_editar_mensagem.sql 20261224300000_c3428_e9_trava_texto_dias.sql)

run() { # $1 = banco; $2 = pasta das migrações novas
  "${P[@]}" -c "drop database if exists $1" -c "create database $1 encoding 'UTF8' template template0" >/dev/null
  local files=("$ROOT/supabase/tests/c3428_e9_stub.sql" "$D/real.sql")
  for f in "${NEW[@]}"; do files+=("$2/$f" "$2/$f"); done
  for f in "${files[@]}"; do
    "${P[@]}" -d "$1" -f "$f" >/dev/null 2>"$D/err" || { echo "falhou aplicar $f" >&2; cat "$D/err" >&2; return 1; }
  done
  OUT="$("${P[@]}" -d "$1" -At -v conn="host=127.0.0.1 port=$PORT dbname=$1 user=postgres" -f "$ROOT/scripts/c3428-e9-proof.sql" 2>&1)" || { echo "$OUT" | tail -15; return 1; }
  echo "$OUT" | tail -1 | grep -q '^FIM|.*|0$'
}

if run e9 "$M"; then echo "PROVA SQL OK (C3428 E9): $(echo "$OUT" | tail -1 | cut -d'|' -f2) asserções, 0 falhas"; echo "$OUT" | grep '^TEMPO' || true
else echo "PROVA SQL COM FALHAS" >&2; echo "$OUT" | grep -E 'FALHA|ERROR|^FIM' | tail -30 >&2; exit 1; fi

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
R=${NEW[1]}
mut "limite de 2 virou 3" "$R" "return private.auto_msg_count(p_patient) < 2;" "return private.auto_msg_count(p_patient) < 3;"
mut "disparo em massa fora do limite" "$R" "where private.auto_msg_take(x.patient_id, 'disparo')" "where true"
mut "janela aberta até 23h" "$R" "if v_hour < 8 or v_hour >= 20 then return false; end if;" "if v_hour < 8 or v_hour >= 23 then return false; end if;"
mut "sem exigir consentimento" "$R" "join private.followup_consent(cl.clinic_id) c on c.patient_id = p.patient_id and c.granted" "left join private.followup_consent(cl.clinic_id) c on c.patient_id = p.patient_id"
mut "passo vencido antes de ligar" "$R" "x.due_on >= greatest(on_.since, p_today - 6)" "x.due_on >= p_today - 60"
mut "dificuldade não pausa" "$R" "if p_answer = 'com_dificuldade' then" "if false then"
mut "régua desligada ainda envia" "$R" "private.clinic_feature_on(s.clinic_id, 'followup_rules') and private.clinic_is_operational(s.clinic_id)" "private.clinic_is_operational(s.clinic_id)" \
  "where s.clinic_id = p_clinic and private.clinic_feature_on(p_clinic, 'followup_rules')" "where s.clinic_id = p_clinic"
mut "profissional vê todos" "${NEW[0]}" "where v_scope <> 'own' or c.patient_id in" "where true or c.patient_id in"
mut "financeiro vê a lista" "${NEW[0]}" "if 'recepcao' = any (v_roles) then return 'reception'; end if;
  return null;" "return 'reception';"
mut "outra clínica vê o paciente" "${NEW[0]}" "when 'all' then true when 'reception' then true" "when 'all' then true else true when 'reception' then true"
mut "importado sem login recebe" "$R" "where not x.closed and x.paused_reason is null and not x.imported_no_login" "where not x.closed and x.paused_reason is null"
mut "resumo vazio é enviado" "${NEW[2]}" "continue when c is null or coalesce((c ->> 'total')::int, 0) = 0;" "continue when c is null;"
mut "texto editado com o link trava" "${NEW[4]}" "'  v_body := private.followup_relink(p_patient, v_body);'" "'  v_body := v_body; -- followup_relink'"
mut "dias vazios viram padrão" "${NEW[5]}" "if it ? 'days' and coalesce" "if false and coalesce" "then 0 else 1 end" "then 0 else 0 end"
mut "endereço sem http passa" "${NEW[5]}" "or v ~ '\m[a-z0-9-]+\.[a-z]{2,}/\S'" "or false"
