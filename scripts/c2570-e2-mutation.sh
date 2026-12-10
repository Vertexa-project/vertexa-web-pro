#!/usr/bin/env bash
# Mutação da prova SQL da Entrega 2 do cartão 2570: cada mutante quebra UMA regra da migração e a prova TEM que falhar.
# Uso: scripts/c2570-e2-mutation.sh  (PORT=<porta>; ONLY=<texto> roda só os mutantes cujo nome contém o texto). Sai com erro se algum mutante sobreviver.
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
mkdir -p /var/tmp/dizevolv-ops
exec python3 - "$ROOT" <<'PY'
import os, subprocess, sys, tempfile
root = sys.argv[1]
src = open(f"{root}/supabase/migrations/20261210100000_c2570_e2_agenda.sql").read()
port = int(os.environ.get("PORT", "55961")); only = os.environ.get("ONLY", "")
M = [
 ("situação nova não ajusta o status antigo", [("else new.status := private.ag_status_of(new.situation); end if;\n    v_changed := true;", "end if;\n    v_changed := true;"), ("    if new.situation is distinct from old.situation then new.status := private.ag_status_of(new.situation);\n", "    if false then null;\n")]),
 ("status antigo não vira situação", [("elsif new.status is distinct from old.status then new.situation := private.ag_sit_of(new.status, old.situation, v_by); end if;", "end if;")]),
 ("desmarcado perde quem cancelou", [("when 'desmarcado' then case when p_by = 'paciente' then 'cancelada_paciente' else 'cancelada_profissional' end", "when 'desmarcado' then 'cancelada_profissional'")]),
 ("migração do dado antigo ignora o cancelamento do paciente", [("case when canceled_by = 'paciente' then 'cancelada_paciente' else 'cancelada_profissional' end\n                               else 'confirmada' end", "'cancelada_profissional'\n                               else 'confirmada' end")]),
 ("faltou vira desmarcado para o status antigo", [("else 'confirmado' end\n$$;\ncreate or replace function private.ag_sit_of", "else 'confirmado' end\n$$;\ncreate or replace function private.ag_sit_of".replace("else 'confirmado'", "else 'confirmado'")), ("when 'agendada' then 'pendente' when 'cancelada_profissional'", "when 'faltou' then 'desmarcado' when 'agendada' then 'pendente' when 'cancelada_profissional'")]),
 ("paciente confirma e continua agendada", [("new.patient_confirmed_at is not null and old.patient_confirmed_at is null and new.situation = 'agendada'", "false")]),
 ("histórico não registra a mudança", [("if tg_op = 'INSERT' or new.situation is distinct from old.situation then\n    begin\n      insert into public.ag_situation_log", "if false then\n    begin\n      insert into public.ag_situation_log")]),
 ("local de outra clínica na consulta", [("and not exists (select 1 from public.clinic_units u where u.id = new.unit_id and u.clinic_id = new.clinic_id) then\n    raise exception 'INVALID_UNIT'", "and false then\n    raise exception 'INVALID_UNIT'")]),
 ("painel forja aceite de orientação", [("if not v_ws then new.notice_accepted_at := null; new.notice_accepted_text := null; end if;", "")]),
 ("Financeiro muda situação (qualquer um)", [("if not private.ag_can_touch(a.clinic_id, a.patient_id, a.professional_id) then raise exception 'forbidden' using errcode = '42501'; end if;\n  if p_situation = 'faltou'", "if p_situation = 'faltou'")]),
 ("médico mexe na consulta de outro", [("or (p_patient is not null and private.is_common_professional_of_patient(p_patient))\n          or (p_pro is not null and private.owns_professional(p_pro)))", "or private.is_clinic_staff(p_clinic))")]),
 ("faltou antes da hora", [("if p_situation = 'faltou' and a.starts_at > now() then", "if false then")]),
 ("reativar cancelada em conflito", [("exception when exclusion_violation then\n    perform set_config('vertexa.situation_note', '', true);\n    raise exception 'SLOT_UNAVAILABLE' using errcode = '22023';\n  end;", "exception when exclusion_violation then\n    perform set_config('vertexa.situation_note', '', true);\n  end;")]),
 ("Financeiro vê a lista de espera", [("or exists (select 1 from public.professionals pr where pr.clinic_id = p_clinic and pr.profile_id = private.current_profile_id() and private.ag_is_clinical(pr.id)))", "or exists (select 1 from public.professionals pr where pr.clinic_id = p_clinic and pr.profile_id = private.current_profile_id()))")]),
 ("médico vê lista de paciente que não é dele", [("     and ((select private.ag_can_manage(p_clinic)) or private.is_common_professional_of_patient(w.patient_id))) x", "     ) x"), ("   where w.clinic_id = p_clinic and (p_status is null or p_status = 'todos' or w.status = p_status)\n     and ((select private.ag_can_manage(p_clinic)) or private.is_common_professional_of_patient(w.patient_id))), '[]'::jsonb);", "   where w.clinic_id = p_clinic and (p_status is null or p_status = 'todos' or w.status = p_status)), '[]'::jsonb);")]),
 ("paciente repetido na espera", [("coalesce(unit_id, '00000000-0000-0000-0000-000000000000'::uuid)) where status = 'aguardando';", "coalesce(unit_id, '00000000-0000-0000-0000-000000000000'::uuid)) where status = 'aguardando' and false;")]),
 ("espera traz item de outro serviço", [("and (p_service is null or w.service_id is null or w.service_id = p_service)", "")]),
 ("espera traz item de outro local", [("and (p_unit is null or w.unit_id is null or w.unit_id = p_unit)", "")]),
 ("quem combina com o dia não vem primeiro", [("order by x.fits desc, x.created_at limit", "order by x.created_at limit"), ("jsonb_agg(y.j order by y.fits desc, y.created_at)", "jsonb_agg(y.j order by y.created_at)")]),
 ("marcar da lista sem conferir conflito", [("  if exists (select 1 from public.appointments a where a.professional_id = p_professional and a.status <> 'desmarcado' and a.type <> 'previsao_retorno' and a.starts_at < v_end and coalesce(a.ends_at, a.starts_at + interval '30 minutes') > p_starts_at) then\n    raise exception 'SLOT_UNAVAILABLE' using errcode = '22023';\n  end if;\n  insert into public.appointments (clinic_id, patient_id, professional_id, title, starts_at, ends_at, notes, type, situation", "  insert into public.appointments (clinic_id, patient_id, professional_id, title, starts_at, ends_at, notes, type, situation")]),
 ("marcar da lista duas vezes", [("  if w.status <> 'aguardando' then raise exception 'WAITLIST_CLOSED' using errcode = '22023'; end if;\n  if p_starts_at is null", "  if p_starts_at is null")]),
 ("item da lista não fecha ao marcar", [("update public.ag_waitlist set status = 'marcado', appointment_id = v_id, updated_at = now() where id = w.id;", "")]),
 ("excluir item de outra clínica", [("if not private.ag_can_waitlist(w.clinic_id) or not (private.ag_can_manage(w.clinic_id) or private.is_common_professional_of_patient(w.patient_id)) then raise exception 'forbidden' using errcode = '42501'; end if;\n  delete", "delete")]),
 ("lista de espera aberta para leitura direta", [("execute format('revoke all on public.%I from anon, authenticated', t);\n  end loop;\nend $$;\n\n-- ───────────────────────── 4)", "execute format('grant select on public.%I to authenticated', t);\n  end loop;\nend $$;\n\n-- ───────────────────────── 4)")]),
 ("local sem marcação online aparece para o paciente", [("   where x.u is not null and (p_unit is null or x.u = p_unit)\n     and (not p_rules or exists (select 1 from public.clinic_units un2 where un2.id = x.u and un2.online_booking))", "   where x.u is not null and (p_unit is null or x.u = p_unit)")]),
 ("local sem marcação online listado no app", [("where u.clinic_id = v_clinic and u.is_active and u.online_booking)", "where u.clinic_id = v_clinic and u.is_active)")]),
 ("reserva sem aceitar a orientação", [("if v_notice is not null and not coalesce(p_accept_notice, false) then", "if false then")]),
 ("aceite não é gravado", [("case when v_notice is not null then now() end, v_notice)", "null, null)")]),
 ("orientação do local não vale sobre a da clínica", [("select coalesce(un.patient_notice, c.patient_notice) into v_notice", "select coalesce(c.patient_notice, un.patient_notice) into v_notice")]),
 ("Financeiro cadastra orientação", [("create or replace function public.ag_set_notice(p_clinic uuid, p_text text) returns void\nlanguage plpgsql security definer set search_path = '' as $$\nbegin\n  if not private.ag_can_manage(p_clinic) then raise exception 'forbidden' using errcode = '42501'; end if;", "create or replace function public.ag_set_notice(p_clinic uuid, p_text text) returns void\nlanguage plpgsql security definer set search_path = '' as $$\nbegin")]),
 ("Financeiro cria local", [("  if not private.ag_can_manage(p_clinic) then raise exception 'forbidden' using errcode = '42501'; end if;\n  if v_name = ''", "  if v_name = ''")]),
 ("unidade principal desativa", [("if u.is_primary and not v_active then raise exception 'PRIMARY_UNIT_CANNOT_BE_DEACTIVATED' using errcode = '22023'; end if;", "")]),
 ("local não vai para o registro de auditoria", [("perform private.fin_log(p_clinic, u.id, 'unit', u.id, 'create', null, to_jsonb(u), null);", "")]),
]
def run(path):
    env = dict(os.environ, MIGRATION=path, SKIP_E7="1", SKIP_SVC="1")
    r = subprocess.run([f"{root}/scripts/c2570-e2-sql-proof.sh", str(port)], env=env, capture_output=True, text=True)
    return r.returncode
surv = 0; n = 0
for name, pairs in M:
    if only and only not in name: continue
    n += 1; s = src; bad = None
    for p in pairs:
        if p[0] not in s: bad = p[0]; break
        s = s.replace(p[0], p[1], 1)
    if bad is not None: print(f"MUTANTE INVÁLIDO  {name}: trecho não encontrado: {bad[:70]!r}"); surv = 1; continue
    with tempfile.NamedTemporaryFile("w", suffix=".sql", dir="/var/tmp/dizevolv-ops", delete=False) as f: f.write(s); path = f.name
    code = run(path); os.unlink(path)
    if code == 0: print(f"SOBREVIVEU        {name}"); surv = 1
    else: print(f"morto             {name}")
print(f"{n} mutantes; {'HÁ SOBREVIVENTES' if surv else 'todos mortos'}")
sys.exit(surv)
PY
