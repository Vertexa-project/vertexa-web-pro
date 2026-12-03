#!/usr/bin/env bash
# Mutação da prova SQL da Entrega 3 (Cordada): cada mutante quebra UMA regra da migration e a prova TEM que falhar.
# Um mutante pode trocar 2 trechos quando a regra é checada em dois lugares (defesa em profundidade).
# Uso: scripts/c2280-e3-mutation.sh  (sai com erro se algum mutante sobreviver)
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SRC="$ROOT/supabase/migrations/20261203130000_c2280_e3_cordada.sql"
T="$(mktemp -d /var/tmp/dizevolv-ops/mut-c2280e3-XXXXXX)"; trap 'rm -rf "$T"' EXIT
SURV=0; N=0
run() { # nome, trecho original, trecho mutante
  N=$((N+1))
  python3 - "$SRC" "$T/m.sql" "$2" "$3" "${4:-}" "${5:-}" <<'PY'
import sys
s=open(sys.argv[1]).read()
assert s.count(sys.argv[3]) >= 1, "trecho do mutante não encontrado: "+sys.argv[3]
s=s.replace(sys.argv[3], sys.argv[4], 1)
if len(sys.argv) > 6 and sys.argv[5]:   # 2º par (defesa em profundidade: a mesma regra checada em dois lugares)
    assert s.count(sys.argv[5]) >= 1, "trecho do 2º par não encontrado: "+sys.argv[5]
    s=s.replace(sys.argv[5], sys.argv[6], 1)
open(sys.argv[2],'w').write(s)
PY
  [ $? -eq 0 ] || { echo "MUTANTE INVÁLIDO: $1"; SURV=1; return; }
  OUT="$(MIGRATION="$T/m.sql" "$ROOT/scripts/c2280-e3-sql-proof.sh" "${PORT:-55493}" 2>&1)"; RC=$?
  if [ $RC -eq 0 ]; then echo "SOBREVIVEU  $1"; SURV=1; else echo "MORTO       $1 -> $(echo "$OUT" | grep -E 'FALHA|ERROR|falhou' | head -2 | cut -c1-130 | tr '\n' ' ')"; fi
}
run "limite máximo 4 vira 5" "returns int language sql immutable set search_path = '' as \$\$ select 4 \$\$" "returns int language sql immutable set search_path = '' as \$\$ select 5 \$\$"
run "mínimo 2 vira 3" "cordada_min_members() returns int language sql immutable set search_path = '' as \$\$ select 2 \$\$" "cordada_min_members() returns int language sql immutable set search_path = '' as \$\$ select 3 \$\$"
run "proteções por semana 1 vira 2" "cordada_weekly_protections() returns int language sql immutable set search_path = '' as \$\$ select 1 \$\$" "cordada_weekly_protections() returns int language sql immutable set search_path = '' as \$\$ select 2 \$\$"
run "limite de proteção semanal frouxo (> em vez de >=)" ") >= private.cordada_weekly_protections() then
    raise exception 'this week protection" ") > private.cordada_weekly_protections() then
    raise exception 'this week protection"
run "entrada aceita outra clínica" "if v_clinic is distinct from c.clinic_id then raise exception 'cordada belongs to another clinic'" "if false then raise exception 'cordada belongs to another clinic'"
run "código de outra clínica entra" "if not found or c.clinic_id <> v_clinic then raise exception 'invite not found'" "if not found then raise exception 'invite not found'"
run "prévia do código vaza outra clínica" "if not found or c.clinic_id <> v_clinic then return jsonb_build_object('found', false" "if not found then return jsonb_build_object('found', false"
run "convidar pessoa de outra clínica" "if v_t_clinic is distinct from c.clinic_id or not private.expedition_enabled(v_t_clinic) then" "if false then"
run "convite duplicado aceito (sem checar pendente)" "if v_status = 'pendente' then raise exception 'invite already sent'" "if false then raise exception 'invite already sent'"
run "convite recusado pode ser reenviado" "if v_status = 'recusado' then raise exception 'invite was declined'" "if false then raise exception 'invite was declined'"
run "aceitar duas vezes" "if i.status <> 'pendente' then raise exception 'invite already answered'" "if false then raise exception 'invite already answered'"
run "convidar quem desligou convites" "if not t.accepts_invites then raise exception" "if false then raise exception"
run "lista mostra quem desligou convites" "and cp.accepts_invites and cp.nickname is not null" "and cp.nickname is not null"
run "lista mostra outras clínicas" "where pt.clinic_id = c.clinic_id and cp.accepts_invites" "where cp.accepts_invites"
run "lista vaza id de paciente" "jsonb_build_object('handle', x.handle," "jsonb_build_object('patient_id', x.handle, 'handle', x.handle,"
run "cordada vaza id de paciente" "'role', m.role, 'is_me', m.patient_id = v_pat," "'role', m.role, 'patient_id', m.patient_id, 'is_me', m.patient_id = v_pat,"
run "código de convite aparece para todos os membros" "case when c.leader_patient_id = v_pat and c.status = 'ativa' then c.invite_code end" "c.invite_code"
run "qualquer membro convida (sem checar líder)" "perform pg_advisory_xact_lock(hashtextextended('cordada:' || p_cordada::text, 0));
  select * into c from public.cordadas x where x.id = p_cordada;
  if not found or not private.cordada_is_member(c.id) then raise exception 'not in this cordada' using errcode = '42501', hint = 'NOT_MEMBER'; end if;
  if c.leader_patient_id <> v_pat then" "perform pg_advisory_xact_lock(hashtextextended('cordada:' || p_cordada::text, 0));
  select * into c from public.cordadas x where x.id = p_cordada;
  if not found or not private.cordada_is_member(c.id) then raise exception 'not in this cordada' using errcode = '42501', hint = 'NOT_MEMBER'; end if;
  if false then"
run "quem não cumpriu segura a corda" "if private.cordada_member_state(me.id, v_day) is distinct from 'subiu' then raise" "if false then raise"
run "segura quem já subiu" "if v_tstate = 'subiu' then raise exception" "if false then raise exception"
run "dia protegido duas vezes" "if v_tstate = 'protegido' then raise exception" "if false then raise exception"
run "protege qualquer dia (não só hoje ou ontem)" "if v_day not in (v_today, v_today - 1) then" "if false then"
run "segurar a si mesmo" "if t.patient_id = v_pat then raise exception 'cannot hold your own rope'" "if false then raise exception 'cannot hold your own rope'"
run "não-membro segura a corda" "if not found or not private.cordada_is_member(c.id) then raise exception 'not in this cordada' using errcode = '42501', hint = 'NOT_MEMBER'; end if;
  if c.status <> 'ativa' then raise exception 'cordada is closed' using errcode = '22023', hint = 'CORDADA_CLOSED'; end if;
  select * into me" "if not found then raise exception 'not in this cordada' using errcode = '42501', hint = 'NOT_MEMBER'; end if;
  if c.status <> 'ativa' then raise exception 'cordada is closed' using errcode = '22023', hint = 'CORDADA_CLOSED'; end if;
  select * into me"
run "dia protegido quebra a sequência da cordada" "private.cordada_member_state(m.id, g::date) = 'nao_subiu') as ok" "private.cordada_member_state(m.id, g::date) in ('nao_subiu', 'protegido')) as ok"
run "dia protegido não conta para chegar ao cume" "+ private.expedition_protected_days(p_participant) * private.expedition_day_meters()" "+ 0"
run "dia protegido conta em dobro quando o dia é cumprido depois" "     and not exists (select 1 from public.expedition_days d where d.participant_id = pr.participant_id and d.day = pr.day)" ""
run "claim não fecha a cordada" "perform private.cordada_on_complete(v_pat, p.id);      --" "null;      --"
run "cordada de 1 pessoa conta como concluída" "if v_n >= private.cordada_min_members() and v_all then" "if v_all then"
run "Líder de Cordada sem concessão" "('lider-de-cordada', (m->>'cordadas_lideradas')::int >= 1)," "('lider-de-cordada', false),"
run "Segurou a Corda com 24 incentivos" "cordada_incentives_for_medal() returns int language sql immutable set search_path = '' as \$\$ select 25 \$\$" "cordada_incentives_for_medal() returns int language sql immutable set search_path = '' as \$\$ select 24 \$\$"
run "Guia com 4 convidados" "cordada_invites_for_guia() returns int language sql immutable set search_path = '' as \$\$ select 5 \$\$" "cordada_invites_for_guia() returns int language sql immutable set search_path = '' as \$\$ select 4 \$\$"
run "Guia conta convite recusado" "i.invited_by = p_patient and i.status = 'aceito'
                          and exists" "i.invited_by = p_patient and i.status <> 'cancelado'
                          and exists"
run "Guia conta convidado que não concluiu" "and exists (select 1 from public.expedition_participants x where x.patient_id = i.invitee_patient_id and x.status = 'concluida')));" "));"
run "incentivo repetido no mesmo dia" "unique (cordada_id, from_patient, to_patient, day),
  check (from_patient <> to_patient)" "check (from_patient <> to_patient)"
run "apelido repetido na clínica" "create unique index if not exists community_profiles_nick_per_community" "create index if not exists community_profiles_nick_per_community"
run "RLS aberta: membros de qualquer cordada" "using (patient_id = (select private.current_patient_id()));
drop policy if exists cordada_invites_select" "using (true);
drop policy if exists cordada_invites_select"
run "RLS aberta: qualquer cordada" "using (private.cordada_is_member(id));" "using (true);"
run "anon executa hold_rope" "public.my_cordadas(), public.my_cordada(uuid), public.hold_rope(uuid, uuid, date), public.send_cordada_incentive(uuid, uuid) to authenticated;" "public.my_cordadas(), public.my_cordada(uuid), public.hold_rope(uuid, uuid, date), public.send_cordada_incentive(uuid, uuid) to authenticated, anon;"
run "função privada de entrada exposta" "grant execute on function private.cordada_is_member(uuid) to authenticated;" "grant execute on function private.cordada_is_member(uuid) to authenticated; grant execute on function private.cordada_add_member(uuid, uuid, text) to authenticated;"
run "guarda da cordada não confere Expedições ligada" "if not private.expedition_enabled(v_c) then raise exception 'expeditions are not enabled for this clinic' using errcode = '42501', hint = 'EXPEDITIONS_OFF'; end if;
  return query" "if false then raise exception 'expeditions are not enabled for this clinic' using errcode = '42501', hint = 'EXPEDITIONS_OFF'; end if;
  return query"
run "cordada aceita expedição só solo (checada em 2 lugares)" "if p_mode = 'cordada' and e.mode = 'solo' then raise" "if false then raise" "if e.mode = 'solo' then raise exception 'this expedition is solo only'" "if false then raise exception 'this expedition is solo only'"
run "expedição só cordada aceita solo" "if p_mode = 'solo' and e.mode = 'cordada' then raise" "if false then raise"
run "líder sai e a liderança não passa" "update public.cordadas set leader_patient_id = v_next where id = p_cordada;" "null;"
run "quem sai continua subindo a expedição" "update public.expedition_participants set status = 'abandonada', finished_at = now() where id = m.participant_id and status = 'ativa';" "null;"
run "sair não libera a vaga" "update public.cordada_members set status = 'saiu', left_on = v_today where id = m.id;" "null;"
run "hub sem aviso de convites pendentes" "'pending_invites', (select count(*) from public.cordada_invites i join public.cordadas c on c.id = i.cordada_id where i.invitee_patient_id = v_pat and i.status = 'pendente' and c.status = 'ativa')," "'pending_invites', 0,"
run "perfil aceita avatar fora da lista" "select p is null or p = any (array['tigre','urso','lobo','aguia','raposa','coruja','leao','capivara'])" "select true"
echo "mutantes: $N"
exit $SURV
