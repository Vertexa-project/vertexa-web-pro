#!/usr/bin/env bash
# Concorrência REAL da reserva (Entrega 7 do cartão 2055): várias sessões psql, transações separadas e commitadas, largando juntas numa barreira (advisory lock).
# Cenário 1: 8 pacientes disputam o MESMO horário de UM profissional → exatamente 1 reserva e 7 "SLOT_UNAVAILABLE".
# Cenário 2: 6 pacientes disputam o mesmo horário com "qualquer um" e 2 profissionais livres → exatamente 2 reservas (uma por profissional).
# Cenário 3: cancelamento libera: depois da disputa, quem ganhou cancela e a próxima reserva do horário passa.
# Uso: PORT=<porta> supabase/tests/c2055_e7_concurrency.sh (o banco e7 já com a migration; os dados criados aqui são commitados no banco descartável).
set -uo pipefail
PORT="${PORT:?porta}"
PSQL=(psql -h 127.0.0.1 -p "$PORT" -U postgres -d e7 -q -At -v ON_ERROR_STOP=1)
export PGOPTIONS="-c client_min_messages=warning"
"${PSQL[@]}" <<'SQL'
do $t$
declare c uuid; p1 uuid; p2 uuid; pf uuid; v_id uuid; s uuid; i int; pr uuid;
begin
  insert into public.profiles (id, auth_user_id, full_name) values ('00000000-0000-0000-0000-0000000e7001', '00000000-0000-0000-0000-0000000e7001', 'Dono Conc') on conflict do nothing;
  insert into public.clinics (id, name, owner_profile_id) values ('00000000-0000-0000-0000-0000000e7c01', 'Clínica Conc', '00000000-0000-0000-0000-0000000e7001') returning id into c;
  foreach i in array array[1,2] loop
    insert into public.profiles (id, auth_user_id, full_name) values (('00000000-0000-0000-0000-0000000e710' || i)::uuid, ('00000000-0000-0000-0000-0000000e710' || i)::uuid, 'Prof Conc ' || i);
    insert into public.professionals (id, profile_id, clinic_id) values (('00000000-0000-0000-0000-0000000e720' || i)::uuid, ('00000000-0000-0000-0000-0000000e710' || i)::uuid, c);
    insert into public.ag_availability (clinic_id, professional_id, weekday, start_time, end_time) select c, ('00000000-0000-0000-0000-0000000e720' || i)::uuid, d, '08:00', '18:00' from generate_series(1,7) d;
  end loop;
  for i in 1..8 loop
    insert into public.profiles (id, auth_user_id, full_name) values (('00000000-0000-0000-0000-0000000e730' || i)::uuid, ('00000000-0000-0000-0000-0000000e730' || i)::uuid, 'Paciente Conc ' || i);
    insert into public.patients (id, profile_id, clinic_id) values (('00000000-0000-0000-0000-0000000e740' || i)::uuid, ('00000000-0000-0000-0000-0000000e730' || i)::uuid, c);
  end loop;
  insert into public.fin_services (id, clinic_id, name, category, default_price_cents) values ('00000000-0000-0000-0000-0000000e7a01', c, 'Consulta Conc', 'consulta', 100);
  insert into public.ag_services (service_id, clinic_id, duration_min, online_enabled) values ('00000000-0000-0000-0000-0000000e7a01', c, 30, true);
  insert into public.ag_service_professionals (service_id, professional_id, clinic_id) values ('00000000-0000-0000-0000-0000000e7a01', '00000000-0000-0000-0000-0000000e7201', c), ('00000000-0000-0000-0000-0000000e7a01', '00000000-0000-0000-0000-0000000e7202', c);
  insert into public.ag_settings (clinic_id, self_booking_enabled, confirm_mode, reminder_enabled) values (c, true, 'auto', true);
end $t$;
SQL
[ $? -eq 0 ] || { echo "concorrência: falhou montar os dados" >&2; exit 1; }
SLOT="$("${PSQL[@]}" -c "select to_char(((private.brt_date(now()) + 5) + time '10:00') at time zone 'America/Sao_Paulo', 'YYYY-MM-DD\"T\"HH24:MI:SSOF')")"
SVC=00000000-0000-0000-0000-0000000e7a01

barrier_run() {  # $1 = n de sessões, $2 = profissional ('null' ou uuid entre aspas simples), $3 = prefixo do arquivo
  local n="$1" pro="$2" out="$3"
  rm -f "$out".*
  "${PSQL[@]}" -c "select 1" >/dev/null
  # a sessão-barreira segura o lock; os trabalhadores esperam pelo lock compartilhado e largam juntos
  ( "${PSQL[@]}" -c "select pg_advisory_lock(7777777); select pg_sleep(2.5); select pg_advisory_unlock(7777777)" >/dev/null ) &
  sleep 0.4
  for i in $(seq 1 "$n"); do
    (
      sub="00000000-0000-0000-0000-0000000e730$i"
      "${PSQL[@]}" -c "select pg_advisory_lock_shared(7777777); select pg_advisory_unlock_shared(7777777);" >/dev/null 2>&1
      psql -h 127.0.0.1 -p "$PORT" -U postgres -d e7 -q -At -c "
        set role authenticated; select set_config('request.jwt.claims', json_build_object('sub','$sub','role','authenticated')::text, false);
        select 'OK ' || (public.my_agenda_book('$SVC', $pro, '$SLOT'::timestamptz) ->> 'professional_id');" > "$out.$i" 2> "$out.$i.err"
    ) &
  done
  wait
}
count_ok() { cat "$1".[0-9]* 2>/dev/null | grep -c '^OK'; }
count_taken() { cat "$1".*.err 2>/dev/null | grep -c 'SLOT_UNAVAILABLE'; }

T="$(mktemp -d /var/tmp/dizevolv-ops/conc-XXXXXX)"; trap 'rm -rf "$T"' EXIT
FAIL=0
# cenário 1 — um profissional, 8 disputando
barrier_run 8 "'00000000-0000-0000-0000-0000000e7201'" "$T/c1"
OK1=$(count_ok "$T/c1"); TK1=$(count_taken "$T/c1")
ACT1=$("${PSQL[@]}" -c "select count(*) from public.appointments where professional_id = '00000000-0000-0000-0000-0000000e7201' and starts_at = '$SLOT'::timestamptz and status <> 'desmarcado'")
echo "concorrência 1 (8 sessões, 1 profissional): reservas=$OK1 recusadas=$TK1 no banco=$ACT1"
[ "$OK1" = 1 ] && [ "$TK1" = 7 ] && [ "$ACT1" = 1 ] || { echo "FALHA cenário 1" >&2; cat "$T"/c1.*.err | head -5 >&2; FAIL=1; }
# cenário 3 — quem ganhou cancela, o horário volta
WIN=$(grep -l '^OK' "$T"/c1.[0-9]* | head -1 | sed 's/.*c1\.//')
sub="00000000-0000-0000-0000-0000000e730$WIN"
APPT=$("${PSQL[@]}" -c "select id from public.appointments where professional_id = '00000000-0000-0000-0000-0000000e7201' and starts_at = '$SLOT'::timestamptz and status <> 'desmarcado'")
CAN=$(psql -h 127.0.0.1 -p "$PORT" -U postgres -d e7 -q -At -c "set role authenticated; select set_config('request.jwt.claims', json_build_object('sub','$sub','role','authenticated')::text, false); select public.my_agenda_cancel('$APPT'); select 'cancelado'" 2>&1 | tail -1)
# o cancelamento é pelo prazo de 24 h: o horário está a 5 dias, passa
LOSER=$([ "$WIN" = 8 ] && echo 7 || echo 8)
RE=$(psql -h 127.0.0.1 -p "$PORT" -U postgres -d e7 -q -At -c "set role authenticated; select set_config('request.jwt.claims', json_build_object('sub','00000000-0000-0000-0000-0000000e730$LOSER','role','authenticated')::text, false); select 'OK ' || (public.my_agenda_book('$SVC', '00000000-0000-0000-0000-0000000e7201', '$SLOT'::timestamptz) ->> 'status')" 2>&1 | tail -1)
echo "concorrência 3 (cancelar libera): $CAN; nova reserva do mesmo horário: $RE"
[ "$CAN" = cancelado ] && [ "$RE" = "OK confirmado" ] || { echo "FALHA cenário 3" >&2; FAIL=1; }
# cenário 2 — "qualquer um" com 2 profissionais, 6 disputando (o horário já tem o profissional 1 ocupado pela nova reserva do cenário 3: usa outro horário)
SLOT="$("${PSQL[@]}" -c "select to_char(((private.brt_date(now()) + 6) + time '10:00') at time zone 'America/Sao_Paulo', 'YYYY-MM-DD\"T\"HH24:MI:SSOF')")"
barrier_run 6 "null" "$T/c2"
OK2=$(count_ok "$T/c2"); TK2=$(count_taken "$T/c2")
PROS=$(cat "$T"/c2.[0-9]* | grep '^OK' | sort -u | wc -l)
ACT2=$("${PSQL[@]}" -c "select count(*) from public.appointments where starts_at = '$SLOT'::timestamptz and status <> 'desmarcado' and clinic_id = '00000000-0000-0000-0000-0000000e7c01'")
echo "concorrência 2 (6 sessões, 'qualquer um', 2 profissionais): reservas=$OK2 recusadas=$TK2 profissionais distintos=$PROS no banco=$ACT2"
[ "$OK2" = 2 ] && [ "$TK2" = 4 ] && [ "$PROS" = 2 ] && [ "$ACT2" = 2 ] || { echo "FALHA cenário 2" >&2; cat "$T"/c2.*.err | head -5 >&2; FAIL=1; }
[ "$FAIL" = 0 ] && echo "CONCORRÊNCIA OK (C2055 E7)" || exit 1
