#!/usr/bin/env bash
# Mutação da prova SQL da Entrega 7 do cartão 2055 (agenda com autoagendamento): cada mutante quebra UMA regra da migration e a prova TEM que falhar.
# Mutante com CONC roda também a concorrência real (várias sessões). Um mutante pode trocar 2 trechos quando a regra é checada em dois lugares (defesa em profundidade).
# Uso: scripts/c2055-e7-mutation.sh  (PORT=<porta> troca a porta; ONLY=<texto> roda só os mutantes cujo nome contém o texto). Sai com erro se algum mutante sobreviver.
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
mkdir -p /var/tmp/dizevolv-ops
exec python3 - "$ROOT" <<'PY'
import os, subprocess, sys, tempfile
root = sys.argv[1]
src = open(f"{root}/supabase/migrations/20261204170000_c2055_e7_autoagenda.sql").read()
port = os.environ.get("PORT", "55953"); only = os.environ.get("ONLY", "")
CONC = "CONC"
BOOK_OFF = "  if not c.self_booking_enabled then raise exception 'SELF_BOOKING_OFF' using errcode = '42501'; end if;"
M = [  # (nome, [(original, mutante[, n-ésima ocorrência]), ...], flags)
 ("autoagendamento nasce ligado", [("self_booking_enabled boolean not null default false", "self_booking_enabled boolean not null default true"), ("coalesce(s.self_booking_enabled, false)", "coalesce(s.self_booking_enabled, true)")], ""),
 ("desligado reserva", [(BOOK_OFF, "")], ""),
 ("clínica suspensa reserva", [("if not private.clinic_is_operational(o_clinic) then raise exception 'CLINIC_SUSPENDED'", "if false then raise exception 'CLINIC_SUSPENDED'")], ""),
 ("reserva sem conferir a agenda nem a restrição", [("  if exists (select 1 from public.appointments a where a.professional_id = p_pro and a.status <> 'desmarcado' and a.type <> 'previsao_retorno'", "  if false and exists (select 1 from public.appointments a where a.professional_id = p_pro and a.status <> 'desmarcado' and a.type <> 'previsao_retorno'"),
    ("where (origin in ('paciente','pedido') and status <> 'desmarcado' and ends_at is not null and professional_id is not null)", "where (false)")], ""),
 ("sem lock e sem restrição (corrida real)", [("    perform pg_advisory_xact_lock(hashtextextended('ag:' || k::text, 0));\n    u := private.ag_free_unit", "    u := private.ag_free_unit"),
    ("where (origin in ('paciente','pedido') and status <> 'desmarcado' and ends_at is not null and professional_id is not null)", "where (false)")], CONC),
 ("compromisso do painel não ocupa horário", [("  if exists (select 1 from public.appointments a where a.professional_id = p_pro and a.status <> 'desmarcado' and a.type <> 'previsao_retorno'\n                and (p_ignore is null or a.id <> p_ignore)", "  if exists (select 1 from public.appointments a where a.professional_id = p_pro and a.status <> 'desmarcado' and a.type <> 'previsao_retorno' and a.origin <> 'painel'\n                and (p_ignore is null or a.id <> p_ignore)")], ""),
 ("previsão de retorno ocupa horário", [("a.status <> 'desmarcado' and a.type <> 'previsao_retorno'\n                and (p_ignore", "a.status <> 'desmarcado'\n                and (p_ignore")], ""),
 ("consulta desmarcada continua ocupando o horário", [("a.professional_id = p_pro and a.status <> 'desmarcado' and a.type <> 'previsao_retorno'\n                and (p_ignore", "a.professional_id = p_pro and a.type <> 'previsao_retorno'\n                and (p_ignore")], ""),
 ("horário bloqueado aparece", [("  if exists (select 1 from public.ag_blocks k where k.clinic_id = p_clinic and (k.professional_id = p_pro or k.professional_id is null) and k.starts_at < v_end and k.ends_at > p_start) then return null; end if;", "")], ""),
 ("feriado da clínica (sem profissional) ignorado", [("(k.professional_id = p_pro or k.professional_id is null) and k.starts_at < v_end", "k.professional_id = p_pro and k.starts_at < v_end")], ""),
 ("antecedência mínima ignorada", [("if p_rules and (p_start < now() + make_interval(hours => c.min_notice_hours) or", "if p_rules and (false or")], ""),
 ("janela máxima ignorada", [("or private.brt_date(p_start) > private.brt_date(now()) + c.max_window_days) then return null; end if;", "or false) then return null; end if;")], ""),
 ("passado aceito (trava de passado e antecedência juntas)", [("or p_start <= now() then return null; end if;\n  v_end", "or p_start <= now() - interval '10 years' then return null; end if;\n  v_end"), ("if p_rules and (p_start < now() + make_interval(hours => c.min_notice_hours) or", "if p_rules and (false or")], ""),
 ("fora da grade aceito", [("             and (not p_rules or ((extract(epoch from (v_ls::time - b.start_time)) / 60)::int % c.slot_step_min) = 0)   -- paciente só reserva horário da grade\n", "")], ""),
 ("duração ignorada (só o começo)", [("v_end := p_start + make_interval(mins => p_dur);", "v_end := p_start + interval '1 minute';"), ("v_le := v_ls + make_interval(mins => p_dur);", "v_le := v_ls + interval '1 minute';")], ""),
 ("faixa do profissional: fim ignorado", [("and b.start_time <= v_ls::time and b.end_time >= v_le::time", "and b.start_time <= v_ls::time")], ""),
 ("fuso UTC em vez de São Paulo", [("v_ls := p_start at time zone 'America/Sao_Paulo';", "v_ls := p_start at time zone 'UTC';")], ""),
 ("reserva da clínica 'confirmar pela Recepção' nasce confirmada", [("  v_status := case when c.confirm_mode = 'auto' then 'confirmado' else 'pendente' end;\n  perform set_config('vertexa.ag_write', '1', true);\n  begin\n    insert", "  v_status := 'confirmado';\n  perform set_config('vertexa.ag_write', '1', true);\n  begin\n    insert")], ""),
 ("remarcar volta confirmada sem a clínica", [("  v_status := case when c.confirm_mode = 'auto' then 'confirmado' else 'pendente' end;\n  perform set_config('vertexa.ag_write', '1', true);\n  begin\n    update", "  v_status := 'confirmado';\n  perform set_config('vertexa.ag_write', '1', true);\n  begin\n    update")], ""),
 ("serviço não reservável online é aceito", [("where fs.id = p_service and fs.clinic_id = v_clinic and fs.is_active and a.online_enabled;", "where fs.id = p_service and fs.clinic_id = v_clinic and fs.is_active;")], ""),
 ("serviço de outra clínica", [("where fs.id = p_service and fs.clinic_id = v_clinic and fs.is_active and a.online_enabled;", "where fs.id = p_service and fs.is_active and a.online_enabled;")], ""),
 ("paciente reserva para outro (paciente não vem da sessão)", [("select pt.id, pt.clinic_id into o_patient, o_clinic from public.patients pt where pt.profile_id = private.current_profile_id() limit 1;", "select pt.id, pt.clinic_id into o_patient, o_clinic from public.patients pt order by pt.id limit 1;")], ""),
 ("limite de reservas ativas", [(">= 5 then\n    raise exception 'TOO_MANY_BOOKINGS'", ">= 500 then\n    raise exception 'TOO_MANY_BOOKINGS'")], ""),
 ("lista de minhas consultas traz de outros pacientes", [("where a.patient_id = v_patient and a.type in ('consulta','retorno') and a.starts_at >= now() - interval '30 days'", "where a.clinic_id = v_clinic and a.type in ('consulta','retorno') and a.starts_at >= now() - interval '30 days'")], ""),
 ("cancelar a consulta de outro paciente", [("select * into a from public.appointments where id = p_id and patient_id = v_patient and clinic_id = v_clinic for update;", "select * into a from public.appointments where id = p_id and clinic_id = v_clinic for update;")], ""),
 ("cancelar sem respeitar o prazo", [("  if a.starts_at < now() + make_interval(hours => c.cancel_notice_hours) then raise exception 'TOO_LATE' using errcode = '22023'; end if;\n  perform set_config('vertexa.ag_write', '1', true);\n  update public.appointments set status = 'desmarcado'", "  perform set_config('vertexa.ag_write', '1', true);\n  update public.appointments set status = 'desmarcado'")], ""),
 ("remarcar sem respeitar o prazo", [("  if a.starts_at < now() + make_interval(hours => c.cancel_notice_hours) then raise exception 'TOO_LATE' using errcode = '22023'; end if;\n  v_dur", "  v_dur")], ""),
 ("remarcar com o autoagendamento desligado", [(BOOK_OFF + "\n  select * into a", "  select * into a")], ""),
 ("cancelar não cancela o lembrete", [("  update public.ag_reminders set status = 'cancelled', cancel_reason = 'Consulta desmarcada', updated_at = now() where appointment_id = p_id and status in ('scheduled','failed');\nend $$;", "end $$;"),
    ("  if p_appt.patient_id is null or p_appt.status = 'desmarcado' or p_appt.type", "  if p_appt.patient_id is null or p_appt.type")], ""),
 ("remarcar não recalcula o lembrete", [("set due_at = excluded.due_at, patient_id", "set due_at = public.ag_reminders.due_at, patient_id")], ""),
 ("lembrete com antecedência fixa", [("v_due := p_appt.starts_at - make_interval(hours => c.reminder_hours);", "v_due := p_appt.starts_at - make_interval(hours => 24);")], ""),
 ("remarcar não limpa a confirmação de presença", [("if new.starts_at is distinct from old.starts_at or new.professional_id is distinct from old.professional_id then new.patient_confirmed_at := null; end if;", ""),
    ("status = v_status, patient_confirmed_at = null where id = p_id;", "status = v_status where id = p_id;")], ""),
 ("confirmar a presença de outro paciente", [("   where id = p_id and patient_id = v_patient and clinic_id = v_clinic and status <> 'desmarcado'", "   where id = p_id and clinic_id = v_clinic and status <> 'desmarcado'")], ""),
 ("confirmar presença de consulta cancelada", [("and status <> 'desmarcado' and type in ('consulta','retorno') and starts_at > now();", ";")], ""),
 ("lembrete reenviado", [("where m.status in ('scheduled','failed') and m.due_at <= now()", "where m.status in ('scheduled','failed','sent') and m.due_at <= now()")], ""),
 ("lembrete enviado com o aviso desligado", [("       and coalesce((select s.reminder_enabled from public.ag_settings s where s.clinic_id = m.clinic_id), false)\n", ""), (" or not c.reminder_enabled then\n    update public.ag_reminders", " then\n    update public.ag_reminders")], ""),
 ("origem 'paciente' falsificável pelo painel", [("    if new.origin in ('paciente','pedido') and coalesce(current_setting('vertexa.ag_write', true), '') <> '1' then new.origin := 'painel'; end if;\n    if new.status", "    if new.status")], ""),
 ("cancelamento pela equipe registrado como paciente", [("case when coalesce(current_setting('vertexa.ag_write', true), '') = '1' then 'paciente' else 'equipe' end", "'paciente'")], ""),
 ("restrição de conflito trata faixas encostadas como conflito", [("tstzrange(starts_at, ends_at, '[)')", "tstzrange(starts_at, ends_at, '[]')")], ""),
 ("Financeiro opera a agenda", [("private.fin_has_role(p_clinic, array['gestor','recepcao'])", "private.fin_has_role(p_clinic, array['gestor','recepcao','financeiro'])")], ""),
 ("RLS: leitura da agenda aberta", [("using ( private.ag_can_manage(clinic_id) );\ndrop policy if exists appointments_insert_ag", "using ( true );\ndrop policy if exists appointments_insert_ag")], ""),
 ("RLS: criação na agenda aberta", [("for insert to authenticated with check ( private.ag_can_manage(clinic_id) );", "for insert to authenticated with check ( true );")], ""),
 ("profissional configura a agenda de outro", [("return private.ag_can_manage(v_clinic) or private.owns_professional(p_pro);", "return private.ag_can_manage(v_clinic) or private.is_clinic_staff(v_clinic);")], ""),
 ("Recepção conta como profissional que atende", [("and not exists (select 1 from public.clinic_staff_roles r where r.professional_id = pr.id and r.role in ('recepcao','financeiro','estoquista')))", "and true)")], ""),
 ("unidade de outra clínica nas faixas", [("if v_u is not null and not exists (select 1 from public.clinic_units un where un.id = v_u and un.clinic_id = v_clinic and un.is_active) then raise exception 'INVALID_UNIT'", "if false then raise exception 'INVALID_UNIT'")], ""),
 ("faixas sobrepostas aceitas", [("(x.s, x.e) <> (y.s, y.e) and x.s < y.e and y.s < x.e)", "false)")], ""),
 ("tabelas da agenda abertas ao paciente", [("execute format('revoke all on public.%I from anon, authenticated', t);", "execute format('grant select on public.%I to authenticated', t);")], ""),
 ("recusar sem motivo", [("if v_reason is null or char_length(v_reason) < 3 then raise exception 'REASON_REQUIRED'", "if false then raise exception 'REASON_REQUIRED'")], ""),
 ("admin de outra clínica marca o pedido", [("  if not private.ag_can_manage(r.clinic_id) then raise exception 'forbidden' using errcode = '42501'; end if;\n  if r.status <> 'aberto' then raise exception 'REQUEST_CLOSED' using errcode = '22023'; end if;\n  if p_starts_at", "  if r.status <> 'aberto' then raise exception 'REQUEST_CLOSED' using errcode = '22023'; end if;\n  if p_starts_at")], ""),
 ("pedido tratado pode ser tratado de novo", [("  if r.status <> 'aberto' then raise exception 'REQUEST_CLOSED' using errcode = '22023'; end if;\n  if v_reason", "  if v_reason")], ""),
 ("limite de pedidos abertos", [(">= 3 then raise exception 'TOO_MANY_REQUESTS'", ">= 300 then raise exception 'TOO_MANY_REQUESTS'")], ""),
 ("pedido marcado não avisa o paciente", [("  perform private.ag_notify(r.patient_id, 'Consulta marcada', 'A clínica marcou sua consulta para ' || private.ag_when(p_starts_at) || '. Veja em Minhas consultas.');\n", "")], ""),
 ("recusa não avisa o paciente com o motivo", [("  perform private.ag_notify(r.patient_id, 'Pedido de consulta', 'A clínica não conseguiu atender seu pedido de consulta. Motivo: ' || v_reason);\n", "")], ""),
 ("pedido marcado sem origem 'pedido'", [("'confirmado', 'pedido', v_svc, v_unit)", "'confirmado', 'painel', v_svc, v_unit)")], ""),
 ("disparo de lembretes por quem não opera a agenda", [("    if p_clinic is null or not private.ag_can_manage(p_clinic) then raise exception 'forbidden' using errcode = '42501'; end if;\n  elsif", "    null;\n  elsif")], ""),
 ("pedido ao outro paciente cancelável", [("update public.ag_requests set status = 'cancelado', handled_at = now() where id = p_id and patient_id = v_patient and status = 'aberto';", "update public.ag_requests set status = 'cancelado', handled_at = now() where id = p_id and status = 'aberto';")], ""),
]
def apply(s, pairs):
    for p in pairs:
        a, b = p[0], p[1]
        if a not in s: return None, a
        s = s.replace(a, b, 1)
    return s, None
surv = 0; n = 0
for name, pairs, flag in M:
    if only and only not in name: continue
    n += 1
    s, bad = apply(src, pairs)
    if s is None: print(f"MUTANTE INVÁLIDO  {name}: trecho não encontrado: {bad[:70]!r}"); surv = 1; continue
    with tempfile.NamedTemporaryFile("w", suffix=".sql", dir="/var/tmp/dizevolv-ops", delete=False) as f: f.write(s); path = f.name
    env = dict(os.environ, SKIP_REG="1", MIGRATION=path)
    if flag != CONC: env["SKIP_CONC"] = "1"
    r = subprocess.run([f"{root}/scripts/c2055-e7-sql-proof.sh", port], capture_output=True, text=True, env=env)
    os.unlink(path)
    out = r.stdout + r.stderr
    if r.returncode == 0: print(f"SOBREVIVEU  {name}"); surv = 1
    else:
        why = [l for l in out.splitlines() if "=>" in l or "falhou" in l or "ERROR" in l or "FALHA" in l or "concorr" in l.lower()][:2]
        print(f"MORTO       {name} -> {' | '.join(w[:110] for w in why)}")
print(f"{n} mutantes, {'SOBREVIVENTES!' if surv else 'todos mortos'}")
sys.exit(surv)
PY
