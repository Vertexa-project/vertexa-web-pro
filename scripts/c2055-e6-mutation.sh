#!/usr/bin/env bash
# Mutação da prova SQL da Entrega 6 do cartão 2055 (medicamentos e aplicações): cada mutante quebra UMA regra da migration e a prova TEM que falhar.
# Um mutante pode trocar 2 trechos quando a regra é checada em dois lugares (defesa em profundidade). Sai com erro se algum mutante sobreviver.
# Uso: scripts/c2055-e6-mutation.sh  (PORT=<porta> troca a porta; ONLY=<texto> roda só os mutantes cujo nome contém o texto)
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
mkdir -p /var/tmp/dizevolv-ops
exec python3 - "$ROOT" <<'PY'
import os, subprocess, sys, tempfile
root = sys.argv[1]
src = open(f"{root}/supabase/migrations/20261204150000_c2055_e6_medicamentos.sql").read()
port = os.environ.get("PORT", "55933"); only = os.environ.get("ONLY", "")
M = [  # (nome, [(original, mutante), ...])
 ("suspender não cancela as aplicações futuras", [("case when coalesce(p_end, false) then 'Tratamento encerrado: ' else 'Medicamento suspenso: ' end || v_reason, null, true);", "case when coalesce(p_end, false) then 'Tratamento encerrado: ' else 'Medicamento suspenso: ' end || v_reason, 'infinity'::date, true);")]),
 ("cancelar aplicação não cancela os avisos", [("    perform private.med_cancel_reminders(r.id, p_reason);\n    v_n := v_n + 1;", "    v_n := v_n + 1;")]),
 ("mudança de intervalo cancela também o passado", [("private.med_cancel_planned(it.id, 'Intervalo alterado', v_today, true)", "private.med_cancel_planned(it.id, 'Intervalo alterado', null, true)")]),
 ("mudança de intervalo sem confirmação", [("if not coalesce(p_confirm, false) then raise exception 'CONFIRM_REQUIRED'", "if false then raise exception 'CONFIRM_REQUIRED'")]),
 ("mudança de intervalo apaga também as realizadas", [("where item_id = p_item and status = 'planned' and scheduled_on >= coalesce(p_from, '-infinity'::date)", "where item_id = p_item and status in ('planned','done') and scheduled_on >= coalesce(p_from, '-infinity'::date)")]),
 ("iniciar medicamento que já existe duplica", [("if it.id is not null and it.status = 'active' then raise exception 'ITEM_EXISTS'", "if false then raise exception 'ITEM_EXISTS'")]),
 ("alterar com os mesmos valores cria versão repetida", [("if it.status = 'active' and cur.id is not null and (cur.dose", "if false and (cur.dose")]),
 ("manter cria versão", [("select * into v from public.med_prescription_versions where id = it.current_version_id;\n  elsif p_action = 'change'", "v := private.med_add_version(it, 'change', v_dose, v_unit, v_route, v_freq, v_from, v_to, st.id, v_note);\n  elsif p_action = 'change'")]),
 ("relato do paciente nasce como validado", [("set report_status = 'pending', report_on = v_today", "set report_status = 'validated', report_on = v_today")]),
 ("confirmar sem dose", [("if p_dose is null or p_dose <= 0 or p_dose > 100000 then raise exception 'DOSE_REQUIRED'", "if false then raise exception 'DOSE_REQUIRED'")]),
 ("dose sem unidade no relato (unidade inferida)", [("if p_dose is not null and v_unit is null then raise exception 'UNIT_REQUIRED' using errcode = '22023'; end if;\n  if p_to is not null and p_from is not null and p_to < p_from then raise exception 'INVALID_PERIOD' using errcode = '22023'; end if;\n  v_key", "if false then raise exception 'UNIT_REQUIRED' using errcode = '22023'; end if;\n  if p_to is not null and p_from is not null and p_to < p_from then raise exception 'INVALID_PERIOD' using errcode = '22023'; end if;\n  v_key")]),
 ("lote vencido não bloqueia (nem a RPC nem a baixa por lote)", [("if l.expiry_date is not null and l.expiry_date < v_today then raise exception 'LOT_EXPIRED'", "if false then raise exception 'LOT_EXPIRED'"), ("'occurred_on', p_done_on, 'lot_id', v_lot,", "'occurred_on', p_done_on,")]),
 ("baixa de estoque em aplicação feita em casa", [("if p_place <> 'clinic' then raise exception 'STOCK_ONLY_CLINIC'", "if false then raise exception 'STOCK_ONLY_CLINIC'")]),
 ("baixa sem autorização", [("if not coalesce((p_stock ->> 'authorized')::boolean, false) then raise exception 'STOCK_NOT_AUTHORIZED'", "if false then raise exception 'STOCK_NOT_AUTHORIZED'")]),
 ("baixa sem lote", [("if v_item is null or v_unit_id is null or v_lot is null or v_qty is null or v_qty <= 0 then", "if v_item is null or v_unit_id is null or v_qty is null or v_qty <= 0 then")]),
 ("exame pendente bloqueia a confirmação", [("  if p_dose is null or p_dose <= 0 or p_dose > 100000 then raise exception 'DOSE_REQUIRED'", "  if exists (select 1 from public.med_application_exams e join public.exam_order_items x on x.id = e.exam_item_id where e.application_id = a.id and x.status = 'pending') then raise exception 'EXAM_PENDING' using errcode = '22023'; end if;\n  if p_dose is null or p_dose <= 0 or p_dose > 100000 then raise exception 'DOSE_REQUIRED'")]),
 ("exame de outro paciente vincula", [("if e.id is null or e.patient_id <> a.patient_id or e.clinic_id <> a.clinic_id then", "if e.id is null then")]),
 ("papel administrativo com vínculo grava", [("if not (private.clinical_can_access_patient(p_patient) and coalesce(private.can_write_discipline(p_patient, p_disciplines), false)) then", "if not coalesce(private.can_write_discipline(p_patient, p_disciplines), false) then")]),
 ("papel administrativo com vínculo lê a ficha", [("if not private.clinical_can_access_patient(p_patient) then raise exception 'forbidden: clinical access required' using errcode = '42501'; end if;\nend $$;\n\ncreate or replace function private.med_prescriber_disc", "if false then raise exception 'forbidden: clinical access required' using errcode = '42501'; end if;\nend $$;\n\ncreate or replace function private.med_prescriber_disc")]),
 ("RLS aberta nas tabelas", [("using ( private.clinical_can_access_patient(patient_id) )', t || '_select', t);", "using ( true )', t || '_select', t);")]),
 ("médico e nutricionista prescrevem qualquer tipo", [("case when p_kind = 'supplement' then array['nutricionista'] else array['medico'] end", "array['medico','nutricionista']")]),
 ("antecedência da tarefa fixa em 7 dias", [("a.scheduled_on - coalesce(s.pro_notice_days, 7))", "a.scheduled_on - 7)")]),
 ("falha de envio não fica registrada", [("update public.med_reminders set status = 'failed', attempts = attempts + 1, last_error = left(v_err, 300)", "update public.med_reminders set status = 'scheduled', attempts = attempts + 1, last_error = left(v_err, 300)")]),
 ("aviso já enviado é enviado de novo", [("where m.audience = 'patient' and m.status in ('scheduled','failed') and m.due_on <= v_today", "where m.audience = 'patient' and m.status in ('scheduled','failed','sent') and m.due_on <= v_today")]),
 ("reenvio sem limite", [("m.attempts < 3", "m.attempts < 99")]),
 ("aviso enviado com o lembrete desligado na clínica", [("       and coalesce((select s.patient_reminder_enabled from public.clinic_med_settings s where s.clinic_id = m.clinic_id), false)\n", "")]),
 ("reagendar recalcula as seguintes sem confirmação", [("if coalesce(p_recalc_following, false) then", "if true then")]),
 ("versão da prescrição pode ser editada", [("create trigger med_versions_immutable before update or delete on public.med_prescription_versions for each row", "create trigger med_versions_immutable before truncate on public.med_prescription_versions for each statement")]),
 ("relato original pode ser editado", [("if (new.name, new.kind, new.dose,", "if false and (new.name, new.kind, new.dose,")]),
 ("auditoria pode ser editada", [("create trigger med_audit_immutable before update or delete on public.med_audit for each row", "create trigger med_audit_immutable before truncate on public.med_audit for each statement")]),
 ("atrasada sem contar os dias", [("then v_today - a.scheduled_on else 0 end,\n             'done_on'", "then 0 else 0 end,\n             'done_on'")]),
 ("mensal vira 30 dias", [("(p_anchor + make_interval(months => p_n * k))::date", "(p_anchor + make_interval(days => 30 * p_n * k))::date")]),
 ("semanal vira 6 dias", [("p_anchor + 7 * p_n * k", "p_anchor + 6 * p_n * k")]),
 ("suspensão sem autor", [("suspended_by_profile_id = private.current_profile_id(), suspended_at = now(), updated_at = now() where id = it.id;\n  v_n", "suspended_by_profile_id = null, suspended_at = now(), updated_at = now() where id = it.id;\n  v_n")]),
 ("confirmação sem auditoria", [("a.id, 'confirmed',", "a.id, 'confirmed_x',")]),
 ("cópia da A3 repete a cada aplicação da migration", [("not exists (select 1 from public.med_items i where i.legacy_treatment_id = tr.id)", "true"), ("i.name_key = lower(btrim(regexp_replace(t.medication, '\\s+', ' ', 'g')))) then continue; end if;", "i.name_key = lower(btrim(regexp_replace(t.medication, '\\s+', ' ', 'g')))) then null; end if;")]),
 ("cartão Já apliquei da A3 grava realizada direto", [("  return public.my_report_application(p_treatment, null);", "  return (select a.id from public.med_applications a where a.id = p_treatment);")]),
 ("entrega: baixa de quantidade fixa em 1 (não a entregue)", [("p_stock_item, p_stock_unit, p_quantity, p_delivered_on,", "p_stock_item, p_stock_unit, 1, p_delivered_on,")]),
 ("entrega: item de estoque não fica guardado", [("private.med_clean(p_note, 300), p_stock_item, v_mov, private.current_profile_id())", "private.med_clean(p_note, 300), null, v_mov, private.current_profile_id())")]),
 ("entrega: movimentos da baixa não ficam guardados (apagar não estorna)", [("private.med_clean(p_note, 300), p_stock_item, v_mov, private.current_profile_id())", "private.med_clean(p_note, 300), p_stock_item, '{}'::uuid[], private.current_profile_id())")]),
 ("entrega: quantidade acima de 99", [("if p_quantity is null or p_quantity not between 1 and 99 then raise exception 'INVALID_QUANTITY'", "if p_quantity is null or p_quantity not between 1 and 999 then raise exception 'INVALID_QUANTITY'"), ("quantity integer not null check (quantity between 1 and 99),\n  note text check (note is null or char_length(note) <= 300),\n  stock_item_id uuid references public.stock_items(id) on delete set null,\n  stock_movement_ids uuid[] not null default '{}',\n  legacy_delivery_id", "quantity integer not null check (quantity between 1 and 999),\n  note text check (note is null or char_length(note) <= 300),\n  stock_item_id uuid references public.stock_items(id) on delete set null,\n  stock_movement_ids uuid[] not null default '{}',\n  legacy_delivery_id")]),
 ("entrega: data futura", [("if p_delivered_on is null or p_delivered_on > v_today or p_delivered_on < v_today - 365 then raise exception 'INVALID_DATE'", "if p_delivered_on is null then raise exception 'INVALID_DATE'")]),
 ("entrega: medicamento encerrado recebe", [("  perform private.med_require(it.patient_id, array['medico','nutricionista']);\n  if it.status <> 'active' then raise exception 'ITEM_NOT_ACTIVE' using errcode = '22023'; end if;\n  if p_quantity", "  perform private.med_require(it.patient_id, array['medico','nutricionista']);\n  if p_quantity")]),
 ("entrega: qualquer papel registra (sem regra da E6)", [("  perform private.med_require(it.patient_id, array['medico','nutricionista']);\n  if it.status <> 'active' then raise exception 'ITEM_NOT_ACTIVE' using errcode = '22023'; end if;\n  if p_quantity", "  if it.status <> 'active' then raise exception 'ITEM_NOT_ACTIVE' using errcode = '22023'; end if;\n  if p_quantity")]),
 ("entrega: qualquer papel apaga", [("  perform private.med_require(d.patient_id, array['medico','nutricionista']);\n  foreach m in array", "  foreach m in array")]),
 ("entrega: apagar não estorna a baixa", [("    perform private.stock_reverse_one(m, 'Entrega de medicação desfeita', false);\n", "    null;\n")]),
 ("entrega: apagar sem auditoria", [("'delivery_removed',", "'delivery_removed_x',")]),
 ("entrega: lançar sem auditoria", [("'delivery_recorded',", "'delivery_recorded_x',")]),
 ("entrega: ficha não traz as entregas", [("'audit', v_audit, 'deliveries', v_dels,", "'audit', v_audit, 'deliveries', '[]'::jsonb,")]),
 ("entrega: seletor de estoque sem a regra da E6", [("  perform private.med_require(p_patient, array['medico','nutricionista']);\n  return query\n    select i.id, i.name, u.id, u.name, b.qty_on_hand", "  return query\n    select i.id, i.name, u.id, u.name, b.qty_on_hand")]),
 ("entrega: portas antigas da A3 abertas", [("revoke all on function public.med_record_delivery(uuid, date, int, text, uuid, uuid), public.med_remove_entry(text, uuid) from public, anon, authenticated;", "select 1;")]),
 ("entrega: cópia da A3 repete a cada aplicação", [("on conflict (legacy_delivery_id) do nothing;", ";"), (" where not exists (select 1 from public.med_deliveries n where n.legacy_delivery_id = d.id)", " where true"), ("legacy_delivery_id uuid unique,", "legacy_delivery_id uuid,")]),
 ("entrega: cópia da A3 liga ao medicamento errado", [("(x.legacy_treatment_id = tr.id or x.name_key", "(x.legacy_treatment_id is not null or x.name_key"), ("order by (x.legacy_treatment_id = tr.id) desc nulls last limit 1", "order by x.created_at limit 1")]),
]
surv = 0; n = 0
for name, pairs in M:
    if only and only not in name: continue
    n += 1
    s = src
    ok = True
    for a, b in pairs:
        if a not in s:
            print(f"MUTANTE INVÁLIDO  {name}: trecho não encontrado: {a[:70]!r}"); ok = False; surv = 1; break
        s = s.replace(a, b, 1)
    if not ok: continue
    with tempfile.NamedTemporaryFile("w", suffix=".sql", dir="/var/tmp/dizevolv-ops", delete=False) as f: f.write(s); path = f.name
    env = dict(os.environ, SKIP_REG="1", MIGRATION=path)
    r = subprocess.run([f"{root}/scripts/c2055-e6-sql-proof.sh", port], capture_output=True, text=True, env=env)
    os.unlink(path)
    out = (r.stdout + r.stderr)
    if r.returncode == 0: print(f"SOBREVIVEU  {name}"); surv = 1
    else:
        why = [l for l in out.splitlines() if "=>" in l or "falhou" in l or "ERROR" in l][:2]
        print(f"MORTO       {name} -> {' | '.join(w[:110] for w in why)}")
print(f"{n} mutantes, {'SOBREVIVENTES!' if surv else 'todos mortos'}")
sys.exit(surv)
PY
