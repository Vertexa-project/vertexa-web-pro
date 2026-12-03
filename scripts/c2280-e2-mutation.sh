#!/usr/bin/env bash
# Mutação da prova SQL da Entrega 2 (Selos e Medalhas): cada mutante quebra UMA regra da migration e a prova TEM que falhar.
# Uso: scripts/c2280-e2-mutation.sh  (sai com erro se algum mutante sobreviver)
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SRC="$ROOT/supabase/migrations/20261203110000_c2280_e2_selos_medalhas.sql"
T="$(mktemp -d /var/tmp/dizevolv-ops/mut-c2280e2-XXXXXX)"; trap 'rm -rf "$T"' EXIT
SURV=0
run() { # nome, trecho original, trecho mutante
  python3 - "$SRC" "$T/m.sql" "$2" "$3" <<'PY'
import sys
s=open(sys.argv[1]).read()
assert sys.argv[3] in s, "trecho do mutante não encontrado: "+sys.argv[3]
open(sys.argv[2],'w').write(s.replace(sys.argv[3], sys.argv[4], 1))
PY
  [ $? -eq 0 ] || { echo "MUTANTE INVÁLIDO: $1"; SURV=1; return; }
  OUT="$(MIGRATION="$T/m.sql" "$ROOT/scripts/c2280-e2-sql-proof.sh" "${PORT:-55491}" 2>&1)"; RC=$?
  if [ $RC -eq 0 ]; then echo "SOBREVIVEU  $1"; SURV=1; else echo "MORTO       $1 -> $(echo "$OUT" | grep -E 'FALHA|ERROR' | head -2 | cut -c1-150 | tr '\n' ' ')"; fi
}
run "sem idempotência: medalha sem ON CONFLICT" "on conflict (patient_id, key, nivel) do nothing
    returning key, nivel, bonus_meters, conquistado_em" "returning key, nivel, bonus_meters, conquistado_em"
run "claim não chama a concessão" "v_aw := private.expedition_award(v_pat);" "null;"
run "bônus fura o teto: altitude de dias soma o bônus (Mil Metros usa a altitude total)" "(m->>'altitude_days')::int >= 1000)" "((m->>'altitude_days')::int + (m->>'altitude_bonus')::int) >= 1000)"
run "Sequência 7 dias vira 6" "('sequencia-7',  (m->>'streak')::int >= 7)" "('sequencia-7',  (m->>'streak')::int >= 6)"
run "bônus do nível Altitude vira +200 (sequencia-30)" "('medalha','sequencia-30',2,300,true)" "('medalha','sequencia-30',2,200,true)"
run "Quatro Estações: verão termina em 19/3 (limite errado)" "md < 321 then" "md < 320 then"
run "RLS aberta: paciente lê conquista dos outros" "using (patient_id = (select private.current_patient_id()));
" "using (true);
"
run "visto de um paciente marca o do outro (sem filtro de paciente)" "where a.patient_id = v_pat and a.key = any (p_keys)" "where a.key = any (p_keys)"
run "anon executa my_achievements" "grant execute on function public.claim_expedition_day(uuid), public.my_achievements(), public.mark_achievements_seen(text[]) to authenticated;" "grant execute on function public.claim_expedition_day(uuid), public.my_achievements(), public.mark_achievements_seen(text[]) to authenticated, anon;"
run "ordem da resposta: medalhas antes dos selos" "'items', v_selo || v_med" "'items', v_med || v_selo"
run "Recomeço: parada mínima de 14 vira 10 dias" "private.brt_date(e.created_at) >= v_start - 14 and" "private.brt_date(e.created_at) >= v_start - 10 and"
run "Prato em Dia: 80% vira 60%" "having count(distinct ml.meal_id) * 5 >= v_meals * 4" "having count(distinct ml.meal_id) * 5 >= v_meals * 3"
run "Madrugador: antes das 7h vira antes das 8h" "(count(*) filter (where s.h < 7))" "(count(*) filter (where s.h < 8))"
run "treino repetido no mesmo dia conta em dobro" "group by private.brt_date(e.created_at), coalesce(e.payload->>'workoutId', e.id::text)) s" "group by e.id) s"
run "treino 'started' conta como concluído" "and e.payload->>'action' = 'completed'" ""
run "retorno atrasado conta como no prazo" "private.brt_date(cm.done_at) <= cm.due_on" "true"
run "Everest cai de 8.848 para 8.000" "v_alt >= 8848" "v_alt >= 8000"
run "Everest ignora o bônus (só dias)" "v_alt := private.expedition_altitude(p_patient);" "v_alt := private.expedition_altitude_days(p_patient);"
run "selo de expedição sem data da conclusão (usa agora)" "select 'exp-' || slug, coalesce(at, now()), true" "select 'exp-' || slug, now(), true"
exit $SURV
