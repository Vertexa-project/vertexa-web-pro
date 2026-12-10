#!/usr/bin/env bash
# Prova SQL da Entrega 2 do cartão 2570 (agenda completa) num Postgres LOCAL descartável (nunca produção).
# Aplica fin_local_stub + FIN-E1 + a3_stub + stub E7 + A1 + a migração E7, semeia dados ANTIGOS de agenda (status confirmado/pendente/desmarcado),
# aplica a migração da E2 DUAS vezes (idempotência) e roda scripts/c2570-e2-proof.sql (begin..rollback). Depois repete a prova SQL da E7
# inteira em cima da migração nova (a agenda e a autoagenda antigas têm que continuar passando). SKIP_E7=1 pula a repetição da E7.
# Uso: scripts/c2570-e2-sql-proof.sh [porta]. MIGRATION=<arquivo> troca a migração da E2 (para testes de mutação).
set -euo pipefail
PORT="${1:-55871}"
BIN="$(dirname "$(ls /usr/lib/postgresql/*/bin/initdb | sort -V | tail -1)")"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
D="/var/tmp/dizevolv-ops/pg-c2570e2-$$"
mkdir -p "$D" && chown postgres "$D"
cleanup() { su postgres -s /bin/bash -c "$BIN/pg_ctl -D $D/data -m immediate stop >/dev/null 2>&1 || true"; rm -rf "$D"; }
trap cleanup EXIT
if ss -ltn | grep -q ":$PORT "; then echo "porta $PORT ocupada" >&2; exit 2; fi
su postgres -s /bin/bash -c "$BIN/initdb -D $D/data -A trust -U postgres >/dev/null && $BIN/pg_ctl -D $D/data -o '-p $PORT -k $D -c listen_addresses=127.0.0.1 -c max_connections=60' -l $D/log -w start >/dev/null"
P=(psql -h 127.0.0.1 -p "$PORT" -U postgres -q -v ON_ERROR_STOP=1)
"${P[@]}" -c "create database e2" >/dev/null
M="$ROOT/supabase/migrations"; T="$ROOT/supabase/tests"; S="$ROOT/scripts"
MIG="${MIGRATION:-$M/20261210100000_c2570_e2_agenda.sql}"
export PGOPTIONS="-c client_min_messages=warning"
for f in "$T/fin_local_stub.sql" "$M/20261113100000_fin_e1_base.sql" "$T/a3_stub.sql" "$T/c2055_e7_stub.sql" "$M/20261124100000_auto_a1_pre_consulta.sql" "$M/20261204170000_c2055_e7_autoagenda.sql" "$S/c2570-e2-legacy-seed.sql" "$MIG" "$MIG"; do
  "${P[@]}" -d e2 -f "$f" >/dev/null 2>"$D/err" || { echo "falhou aplicar $f" >&2; cat "$D/err" >&2; exit 1; }
done
OUT="$(psql -h 127.0.0.1 -p "$PORT" -U postgres -d e2 -q -At -v ON_ERROR_STOP=1 -F '|' -f "${PROOF:-$S/c2570-e2-proof.sql}" 2>&1)" || true
echo "$OUT" | grep -E "FALHA|=>|ERROR|CONTEXT|WARNING|^[0-9]+\|[0-9]+\$" | head -${TAILN:-30} || true
if echo "$OUT" | tail -1 | grep -q '|0$'; then echo "PROVA SQL OK (C2570 E2): $(echo "$OUT" | tail -1 | cut -d'|' -f1) asserções; migração aplicada 2x sobre dados antigos"; else echo "PROVA SQL COM FALHAS" >&2; echo "$OUT" | tail -5 >&2; exit 1; fi
if [ -z "${SKIP_SVC:-}" ]; then
  # script de serviços da Dra. Juliana: roda DUAS vezes numa clínica de teste com esse nome e não pode duplicar nada
  cat > "$D/svc_seed.sql" <<'SQL'
do $$ declare p uuid; c uuid; begin
  insert into public.profiles (auth_user_id, full_name) values (gen_random_uuid(), 'Dra Juliana Teste') returning id into p;
  insert into public.clinics (name, owner_profile_id) values ('Dra Juliana Santiago', p) returning id into c;
  insert into public.professionals (profile_id, clinic_id, clinic_role) values (p, c, 'admin');
end $$;
SQL
  "${P[@]}" -d e2 -f "$D/svc_seed.sql" >/dev/null
  "${P[@]}" -d e2 -f "$S/c2570-e2-servicos-juliana.sql" >/dev/null 2>"$D/err" || { echo "script de serviços falhou" >&2; cat "$D/err" >&2; exit 1; }
  "${P[@]}" -d e2 -f "$S/c2570-e2-servicos-juliana.sql" >/dev/null 2>"$D/err" || { echo "script de serviços falhou na 2ª rodada" >&2; cat "$D/err" >&2; exit 1; }
  cat > "$D/svc_check.sql" <<'SQL'
select (select count(*) from public.clinic_units u join public.clinics c on c.id = u.clinic_id where c.name = 'Dra Juliana Santiago' and not u.is_primary)
  || '|' || (select count(*) from public.clinic_units u join public.clinics c on c.id = u.clinic_id where c.name = 'Dra Juliana Santiago' and u.is_telemedicine and u.name = 'Telemedicina')
  || '|' || (select count(*) from public.clinic_units u join public.clinics c on c.id = u.clinic_id where c.name = 'Dra Juliana Santiago' and not u.online_booking and u.address like 'Rua Salvador 120%')
  || '|' || (select count(*) from public.fin_services s join public.clinics c on c.id = s.clinic_id where c.name = 'Dra Juliana Santiago')
  || '|' || (select count(*) from public.fin_services s join public.clinics c on c.id = s.clinic_id join public.ag_services a on a.service_id = s.id where c.name = 'Dra Juliana Santiago' and a.duration_min = 60)
  || '|' || (select string_agg(s.default_price_cents::text, ',' order by s.name) from public.fin_services s join public.clinics c on c.id = s.clinic_id where c.name = 'Dra Juliana Santiago')
  || '|' || (select count(*) from public.ag_service_professionals sp join public.clinics c on c.id = sp.clinic_id where c.name = 'Dra Juliana Santiago');
SQL
  GOT="$(psql -h 127.0.0.1 -p "$PORT" -U postgres -d e2 -q -At -f "$D/svc_check.sql")"
  if [ "$GOT" = "3|1|1|3|3|70000,70000,0|3" ]; then echo "SCRIPT DE SERVIÇOS OK: 3 locais e 3 serviços, rodado 2x sem duplicar ($GOT)"; else echo "SCRIPT DE SERVIÇOS COM DIFERENÇA: $GOT" >&2; exit 1; fi
fi
if [ -z "${SKIP_E7:-}" ]; then
  # regressão: a prova da E7 inteira, com a migração nova já aplicada por cima
  "${P[@]}" -c "create database e7r" >/dev/null
  for f in "$T/fin_local_stub.sql" "$M/20261113100000_fin_e1_base.sql" "$T/a3_stub.sql" "$T/c2055_e7_stub.sql" "$M/20261124100000_auto_a1_pre_consulta.sql" "$M/20261204170000_c2055_e7_autoagenda.sql" "$MIG"; do
    "${P[@]}" -d e7r -f "$f" >/dev/null 2>"$D/err" || { echo "falhou aplicar $f (e7r)" >&2; cat "$D/err" >&2; exit 1; }
  done
  O7="$(psql -h 127.0.0.1 -p "$PORT" -U postgres -d e7r -q -At -v ON_ERROR_STOP=1 -F '|' -f "$T/c2055_e7_autoagenda.test.sql" 2>&1)" || true
  echo "$O7" | grep -E 'FALHA|=>|ERROR|CONTEXT' | head -20 || true
  if echo "$O7" | tail -1 | grep -q '|0$'; then echo "REGRESSÃO E7 OK: $(echo "$O7" | tail -1 | cut -d'|' -f1) asserções da autoagenda passam com a migração da E2"; else echo "REGRESSÃO DA E7 COM FALHAS" >&2; exit 1; fi
fi
