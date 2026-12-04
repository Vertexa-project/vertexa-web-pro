#!/usr/bin/env bash
# Mutação da prova SQL da Entrega 5 do cartão 2055 (modelos de prontuário): cada mutante quebra UMA regra da migration e a prova TEM que falhar.
# Um mutante pode trocar 2 trechos quando a regra é checada em dois lugares (defesa em profundidade: RPC e gatilho/RLS).
# Uso: scripts/c2055-e5-mutation.sh  (sai com erro se algum mutante sobreviver)
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SRC="$ROOT/supabase/migrations/20261204140000_c2055_e5_prontuario_modelos.sql"
T="$(mktemp -d /var/tmp/dizevolv-ops/mut-c2055e5-XXXXXX)"; trap 'rm -rf "$T"' EXIT
SURV=0; N=0
run() { # nome, trecho original, trecho mutante, [2º trecho original, 2º trecho mutante]
  N=$((N+1))
  python3 - "$SRC" "$T/m.sql" "$2" "$3" "${4:-}" "${5:-}" <<'PY'
import sys
s=open(sys.argv[1]).read()
assert s.count(sys.argv[3]) >= 1, "trecho do mutante não encontrado: "+sys.argv[3]
s=s.replace(sys.argv[3], sys.argv[4], 1)
if len(sys.argv) > 6 and sys.argv[5]:
    assert s.count(sys.argv[5]) >= 1, "trecho do 2º par não encontrado: "+sys.argv[5]
    s=s.replace(sys.argv[5], sys.argv[6], 1)
open(sys.argv[2],'w').write(s)
PY
  [ $? -eq 0 ] || { echo "MUTANTE INVÁLIDO: $1"; SURV=1; return; }
  OUT="$(SKIP_REG=1 MIGRATION="$T/m.sql" "$ROOT/scripts/c2055-e5-sql-proof.sh" "${PORT:-55933}" 2>&1)"; RC=$?
  if [ $RC -eq 0 ]; then echo "SOBREVIVEU  $1"; SURV=1; else echo "MORTO       $1 -> $(echo "$OUT" | grep -E 'FALHA|ERROR|falhou' | head -2 | cut -c1-130 | tr '\n' ' ')"; fi
}
run "achado/hipótese/plano pode ser marcado como reaproveitável" "if v_reuse and v_nat <> 'relato' then" "if false then"
run "o retorno traz tudo que tem valor (sem olhar o que o modelo marcou)" "       and (f -> 'reuse') = 'true'::jsonb
       and coalesce(f ->> 'nature', private.tpl_default_nature(s ->> 'id')) = 'relato'
       and btrim(coalesce(pf ->> 'value', '')) <> ''" "       and btrim(coalesce(pf ->> 'value', '')) <> ''"
run "o retorno ignora a natureza que o campo tinha na consulta anterior" "and coalesce(pff ->> 'nature', private.tpl_default_nature(ps ->> 'id')) = 'relato')" "and true)"
run "modelo antigo sem natureza: exame físico deixa de ser achado" "('exame_fisico', 'exames_trazidos', 'exames')" "('exames_trazidos', 'exames')"
run "consulta de demonstração vira última consulta" "e.patient_id = p_patient and e.status = 'finalizado' and not e.is_demo order by e.finalized_at desc limit 1;
  v_kind" "e.patient_id = p_patient and e.status = 'finalizado' order by e.finalized_at desc limit 1;
  v_kind"
run "reaproveitar vale também na consulta inicial e no vazio" "if coalesce(p_reuse, false) and (v_kind <> 'retorno' or coalesce(p_blank, false))" "if false"
run "o tipo nunca vira retorno sozinho" "v_kind := coalesce(p_kind, case when v_prev.id is not null then 'retorno' else 'inicial' end);" "v_kind := coalesce(p_kind, 'inicial');"
run "o que veio perde a marca de trazido" "'locked', false, 'by', 'carried'" "'locked', false, 'by', 'manual'"
run "o que veio perde a data e a consulta de origem" "jsonb_build_object('encounter_id', p_prev.id, 'date', p_prev.finalized_at)" "jsonb_build_object('x', 1)"
run "a origem original some quando o trazido é trazido de novo" "coalesce(pf -> 'carried_from', jsonb_build_object(" "coalesce(null::jsonb, jsonb_build_object("
run "o reaproveitamento não deixa rastro no histórico do prontuário" "if v_carried <> '{}'::jsonb then" "if false then"
run "papel administrativo com vínculo acessa o prontuário" "not private.tpl_blocked_role(pt.clinic_id, pr.id)
           and exists" "true
           and exists"
run "Gestor com vínculo acessa o prontuário" "r.role in ('recepcao', 'financeiro', 'estoquista', 'gestor'))
\$\$;

create or replace function private.tpl_no_desk_role" "r.role in ('recepcao', 'financeiro', 'estoquista'))
\$\$;

create or replace function private.tpl_no_desk_role"
run "abrir atendimento sem checar o acesso ao paciente" "  if not private.clinical_can_access_patient(p_patient) then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  select clinic_id into v_clinic from public.patients where id = p_patient;
  v_prof := private.clinical_current_professional(v_clinic);
  if v_prof is null then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  if p_kind is not null" "  select clinic_id into v_clinic from public.patients where id = p_patient;
  v_prof := private.clinical_current_professional(v_clinic);
  if v_prof is null then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  if p_kind is not null"
run "Recepção e Financeiro veem modelos" "r.role in ('recepcao', 'financeiro', 'estoquista'))
\$\$;

-- profissional" "r.role in ('estoquista'))
\$\$;

-- profissional"
run "Gestor não cria modelo institucional" "and r.clinic_id = p_clinic and r.role = 'gestor'" "and r.clinic_id = p_clinic and r.role = 'zzz'"
run "qualquer um que lê o institucional também edita" "when p_scope = 'institutional' then private.tpl_is_manager(p_clinic)
    else p_owner is not null and p_owner = private.tpl_my_prof(p_clinic)" "when p_scope = 'institutional' then private.tpl_reads_institutional(p_clinic)
    else p_owner is not null and p_owner = private.tpl_my_prof(p_clinic)"
run "modelo pessoal visível a todos" "else p_owner is not null and p_owner = private.tpl_my_prof(p_clinic)
  end
\$\$;

-- escreve" "else true
  end
\$\$;

-- escreve"
run "institucional de outra clínica visível" "when p_scope = 'institutional' then private.tpl_reads_institutional(p_clinic)
    else p_owner is not null and p_owner = private.tpl_my_prof(p_clinic)
  end
\$\$;

-- escreve" "when p_scope = 'institutional' then private.tpl_reads_platform()
    else p_owner is not null and p_owner = private.tpl_my_prof(p_clinic)
  end
\$\$;

-- escreve"
run "lista de modelos sem filtro de quem pode ler" "     and private.tpl_can_read(t.clinic_id, t.scope, t.owner_professional_id)
     and (p_include_archived" "     and (p_include_archived"
run "tabela de modelos legível por qualquer profissional" "using (private.tpl_can_read(clinic_id, scope, owner_professional_id));" "using (true);"
run "tabela de versões legível por todos" "using (private.tpl_can_read_id(template_id));" "using (true);"
run "histórico de versões sem checar quem vê o modelo" "where v.template_id = p_id and private.tpl_can_read_id(p_id)" "where v.template_id = p_id"
run "Padrão Vertexa editável (RPC e permissão)" "if t.clinic_id is null then raise exception 'PLATFORM_READONLY' using errcode = '42501'; end if;
  if not private.tpl_can_write(t.clinic_id, t.scope, t.owner_professional_id) then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  if t.archived_at is not null then raise exception 'TEMPLATE_ARCHIVED' using errcode = '22023'; end if;
  if (t.name" "if (t.name" "when p_clinic is null then false
    when p_scope = 'institutional' then private.tpl_is_manager(p_clinic)" "when p_clinic is null then true
    when p_scope = 'institutional' then private.tpl_is_manager(p_clinic)"
run "editar não sobe a versão" "version = v_ver, updated_by = v_prof" "version = t.version, updated_by = v_prof"
run "editar o modelo reescreve o prontuário já aberto" "  return t.id;
end \$\$;

create or replace function public.clinical_template_duplicate" "  update public.clinical_encounters set template_snapshot = template_snapshot || jsonb_build_object('sections', v_sections, 'version', v_ver) where template_id = t.id;
  return t.id;
end \$\$;

create or replace function public.clinical_template_duplicate"
run "editar sem mudar nada também cria versão" "is not distinct from (v_name, v_desc, v_disc, p_kind, v_sections) then return t.id; end if;" "is not distinct from (v_name, v_desc, v_disc, p_kind, v_sections) and false then return t.id; end if;"
run "modelo editado continua padrão ao trocar de especialidade" "is_default = case when t.discipline is distinct from v_disc or t.kind is distinct from p_kind then false else t.is_default end" "is_default = t.is_default"
run "modelo usado pode ser apagado (RPC e gatilho)" "if exists (select 1 from public.clinical_encounters e where e.template_id = t.id) then raise exception 'TEMPLATE_IN_USE'" "if false then raise exception 'TEMPLATE_IN_USE'" "if exists (select 1 from public.clinical_encounters e where e.template_id = old.id) then" "if false then"
run "quem não pode editar apaga o institucional" "if not private.tpl_can_write(t.clinic_id, t.scope, t.owner_professional_id) then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  if exists (select 1 from public.clinical_encounters e where e.template_id = t.id) then raise exception 'TEMPLATE_IN_USE'" "if exists (select 1 from public.clinical_encounters e where e.template_id = t.id) then raise exception 'TEMPLATE_IN_USE'"
run "quem não pode editar arquiva o institucional" "if not private.tpl_can_write(t.clinic_id, t.scope, t.owner_professional_id) then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  update public.clinical_templates
     set archived_at" "update public.clinical_templates
     set archived_at"
run "quem não pode editar define o padrão da clínica" "if not private.tpl_can_write(t.clinic_id, t.scope, t.owner_professional_id) then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  if t.archived_at is not null then raise exception 'TEMPLATE_ARCHIVED' using errcode = '22023'; end if;
  if coalesce(p_default, true) then" "if t.archived_at is not null then raise exception 'TEMPLATE_ARCHIVED' using errcode = '22023'; end if;
  if coalesce(p_default, true) then"
run "arquivar não tira o padrão" "is_default = case when coalesce(p_archived, true) then false else is_default end," "is_default = is_default,"
run "modelo arquivado ainda abre atendimento" "where t.id = p_template and t.archived_at is null and" "where t.id = p_template and"
run "modelo arquivado vira padrão" "  if t.archived_at is not null then raise exception 'TEMPLATE_ARCHIVED' using errcode = '22023'; end if;
  if coalesce(p_default, true) then" "  if coalesce(p_default, true) then"
run "novo padrão não tira o anterior" "where o.is_default and o.id <> t.id and o.clinic_id = t.clinic_id" "where false and o.id <> t.id and o.clinic_id = t.clinic_id"
run "padrão ignora a especialidade do profissional" "and (t.discipline is null or exists (select 1 from public.professional_disciplines d where d.professional_id = p_prof and d.discipline = t.discipline))" "and true"
run "padrão da Vertexa vence o da clínica e o pessoal" "order by case when t.scope = 'personal' then 0 when t.clinic_id is not null then 1 else 2 end,
            case when t.discipline is null then 1 else 0 end, t.id" "order by case when t.scope = 'personal' then 2 when t.clinic_id is not null then 1 else 0 end,
            case when t.discipline is null then 1 else 0 end, t.id"
run "número aceita texto" "if btrim(v_val) !~ '^-?[0-9]{1,12}([.,][0-9]{1,6})?\$' then" "if false then"
run "sim/não aceita qualquer valor" "if btrim(v_val) not in ('Sim', 'Não') then" "if false then"
run "escolha aceita opção que não existe" "if not jsonb_exists(coalesce(v_field -> 'options', '[]'::jsonb), btrim(v_val)) then" "if false then"
run "escolha com uma opção só" "jsonb_array_length(f -> 'options') not between 2 and 12" "jsonb_array_length(f -> 'options') not between 1 and 12"
run "unidade em campo de texto" "if v_unit is not null and (v_type <> 'number' or length(v_unit) > 12)" "if v_unit is not null and (false or length(v_unit) > 12)"
run "usuário cria seção de sistema" "if coalesce(s -> 'system', 'false'::jsonb) <> 'false'::jsonb then raise exception 'INVALID_SECTIONS' using errcode = '22023', hint = 'SECTION_SYSTEM'; end if;" "if false then raise exception 'INVALID_SECTIONS' using errcode = '22023', hint = 'SECTION_SYSTEM'; end if;"
run "seção repetida aceita" "if (s ->> 'id') = any (sids) then" "if false then"
run "duplicar copia a seção de sistema" "where coalesce(s -> 'system', 'false'::jsonb) = 'false'::jsonb));" "where true));"
run "duplicar perde a natureza do campo (tudo vira relato)" "v_nat := coalesce(f ->> 'nature', private.tpl_default_nature(s ->> 'id'));" "v_nat := coalesce(f ->> 'nature', 'relato');"
run "começar vazio sem o campo de texto livre" "'fields', jsonb_build_array(jsonb_build_object('id', 'texto', 'label', 'Texto livre', 'type', 'text', 'nature', 'relato', 'reuse', false))" "'fields', jsonb_build_array()"
run "função de modelo sem search_path fixo" "create or replace function public.clinical_template_save(p_id uuid, p_scope text, p_name text, p_description text, p_discipline text, p_kind text, p_sections jsonb)
returns uuid language plpgsql security definer set search_path = '' as" "create or replace function public.clinical_template_save(p_id uuid, p_scope text, p_name text, p_description text, p_discipline text, p_kind text, p_sections jsonb)
returns uuid language plpgsql security definer as"
run "reaproveitamento chamável pelo usuário" "execute 'revoke all on function private.tpl_carry_fields(jsonb, public.clinical_encounters) from public, anon, authenticated';" "null;"
run "anon executa a RPC de modelos" "execute format('revoke all on function public.%s from public, anon', f);" "execute format('revoke all on function public.%s from public', f);"
echo "---"; echo "$N mutantes"
[ "$SURV" -eq 0 ] && echo "TODOS OS MUTANTES MORRERAM" || { echo "HÁ MUTANTE VIVO OU INVÁLIDO" >&2; exit 1; }
