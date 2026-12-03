#!/usr/bin/env bash
# Mutação da prova SQL da Entrega 4 (Mural): cada mutante quebra UMA regra da migration e a prova TEM que falhar.
# Um mutante pode trocar 2 trechos quando a regra é checada em dois lugares (defesa em profundidade).
# Uso: scripts/c2280-e4-mutation.sh  (sai com erro se algum mutante sobreviver)
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SRC="$ROOT/supabase/migrations/20261203140000_c2280_e4_mural.sql"
T="$(mktemp -d /var/tmp/dizevolv-ops/mut-c2280e4-XXXXXX)"; trap 'rm -rf "$T"' EXIT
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
  OUT="$(MIGRATION="$T/m.sql" "$ROOT/scripts/c2280-e4-sql-proof.sh" "${PORT:-55495}" 2>&1)"; RC=$?
  if [ $RC -eq 0 ]; then echo "SOBREVIVEU  $1"; SURV=1; else echo "MORTO       $1 -> $(echo "$OUT" | grep -E 'FALHA|ERROR|falhou' | head -2 | cut -c1-130 | tr '\n' ' ')"; fi
}
run "limite de caracteres 500 vira 600 (constante)" "private.mural_max_chars() returns int language sql immutable set search_path = '' as \$\$ select 500 \$\$" "private.mural_max_chars() returns int language sql immutable set search_path = '' as \$\$ select 600 \$\$"
run "sem checagem de tamanho" "if char_length(v_body) > private.mural_max_chars() then raise exception 'message is too long' using errcode = '22023', hint = 'BODY_TOO_LONG'; end if;" "null;"
run "mensagem vazia aceita" "if v_body = '' then raise exception 'message is empty' using errcode = '22023', hint = 'BODY_EMPTY'; end if;" "null;"
run "limiar de denúncia 3 vira 2" "mural_report_threshold() returns int language sql immutable set search_path = '' as \$\$ select 3 \$\$" "mural_report_threshold() returns int language sql immutable set search_path = '' as \$\$ select 2 \$\$"
run "limiar de denúncia 3 vira 4" "mural_report_threshold() returns int language sql immutable set search_path = '' as \$\$ select 3 \$\$" "mural_report_threshold() returns int language sql immutable set search_path = '' as \$\$ select 4 \$\$"
run "limiar frouxo (> em vez de >=)" "if v_open >= private.mural_report_threshold() then" "if v_open > private.mural_report_threshold() then"
run "limite por minuto 5 vira 50" "mural_posts_per_minute() returns int language sql immutable set search_path = '' as \$\$ select 5 \$\$" "mural_posts_per_minute() returns int language sql immutable set search_path = '' as \$\$ select 50 \$\$"
run "limite por minuto sem checagem" "if v_n >= private.mural_posts_per_minute() then raise exception 'too many messages, wait a minute' using errcode = '54000', hint = 'RATE_LIMIT'; end if;" "null;"
run "limite por minuto frouxo (> em vez de >=)" "if v_n >= private.mural_posts_per_minute() then" "if v_n > private.mural_posts_per_minute() then"
run "janela do limite vira 1 hora" "p.created_at > clock_timestamp() - interval '1 minute'" "p.created_at > clock_timestamp() - interval '1 hour'"
run "filtro sem e-mail" "select p_text ~* '[a-z0-9._%+-]+@[a-z0-9.-]+\\.[a-z]{2,}'
      or p_text ~* '(https?://|www\\.)'" "select false
      or p_text ~* '(https?://|www\\.)'"
run "filtro sem link" "or p_text ~* '(https?://|www\\.)'" "or false"
run "filtro sem telefone" "or p_text ~ '(^|[^0-9])(\\+?55[ .-]?)?\\(?[1-9][0-9]\\)?[ .-]?9?[0-9]{4}[ .-]?[0-9]{4}([^0-9]|\$)'" "or false"
run "filtro pega qualquer número de 4 dígitos (falso positivo)" "[ .-]?9?[0-9]{4}[ .-]?[0-9]{4}([^0-9]|\$)'" "[ .-]?9?[0-9]{4}[ .-]?[0-9]{0,4}([^0-9]|\$)'"
run "filtro de PII não é chamado" "if private.mural_has_pii(v_body) then raise exception 'message has personal data' using errcode = '22023', hint = 'BODY_PII'; end if;" "null;"
run "não-membro lê/posta no mural da cordada" "if p_cordada is null or not exists (select 1 from public.cordada_members m join public.cordadas c on c.id = m.cordada_id" "if p_cordada is null or not exists (select 1 from public.cordada_members m join public.cordadas c on c.id = m.cordada_id
        where true or m.cordada_id = p_cordada) and not exists (select 1 from public.cordada_members m join public.cordadas c on c.id = m.cordada_id"
run "membro que saiu continua lendo" "where m.cordada_id = p_cordada and m.patient_id = v_pat and m.status = 'ativo' and c.clinic_id = v_clinic) then
      raise exception 'not in this cordada'" "where m.cordada_id = p_cordada and m.patient_id = v_pat and c.clinic_id = v_clinic) then
      raise exception 'not in this cordada'"
run "cordada de outra clínica acessível" "where m.cordada_id = p_cordada and m.patient_id = v_pat and m.status = 'ativo' and c.clinic_id = v_clinic) then" "where m.cordada_id = p_cordada and m.patient_id = v_pat and m.status = 'ativo') then"
run "lista sem filtro de clínica (nem na visibilidade)" "where p.clinic_id = v_clinic and p.scope = p_scope and p.cordada_id is not distinct from p_cordada" "where p.scope = p_scope and p.cordada_id is not distinct from p_cordada" "where p.id = p_post and p.clinic_id = p_clinic and p.status = 'ativa'" "where p.id = p_post and p.status = 'ativa'"
run "visível sem checar clínica" "where p.id = p_post and p.clinic_id = p_clinic and p.status = 'ativa'" "where p.id = p_post and p.status = 'ativa'"
run "visível sem checar membro da cordada" "and (p.scope = 'comunidade' or exists (select 1 from public.cordada_members m where m.cordada_id = p.cordada_id and m.patient_id = p_pat and m.status = 'ativo'))" "and true"
run "quem denunciou ainda vê a mensagem" "and not exists (select 1 from public.mural_reports r where r.post_id = p.id and r.reporter_patient = p_pat))
\$\$;" "and true)
\$\$;"
run "mensagem em revisão continua visível" "where p.id = p_post and p.clinic_id = p_clinic and p.status = 'ativa'" "where p.id = p_post and p.clinic_id = p_clinic and p.status in ('ativa','em_revisao')"
run "mensagem removida continua visível" "where p.id = p_post and p.clinic_id = p_clinic and p.status = 'ativa'" "where p.id = p_post and p.clinic_id = p_clinic and p.status <> 'em_revisao'"
run "ordem do mural invertida (mais antigas primeiro)" "order by p.created_at desc, p.id desc limit v_lim + 1) x;" "order by p.created_at asc, p.id asc limit v_lim + 1) x;"
run "cursor ignorado (repete a página 1)" "and (p_before_at is null or (p.created_at, p.id) < (p_before_at, coalesce(p_before_id, 'ffffffff-ffff-ffff-ffff-ffffffffffff'::uuid)))" "and true"
run "limite de página sem teto" "v_lim int := least(greatest(coalesce(p_limit, 20), 1), 50);" "v_lim int := greatest(coalesce(p_limit, 20), 1);"
run "has_more sempre falso" "v_more := cardinality(v_ids) > v_lim;" "v_more := false;"
run "autor vaza id de paciente" "jsonb_build_object('handle', cp.handle, 'nickname', cp.nickname, 'avatar_key', cp.avatar_key)" "jsonb_build_object('patient_id', p.author_patient, 'handle', cp.handle, 'nickname', cp.nickname, 'avatar_key', cp.avatar_key)"
run "autor vaza nome real" "jsonb_build_object('handle', cp.handle, 'nickname', cp.nickname, 'avatar_key', cp.avatar_key)" "jsonb_build_object('handle', cp.handle, 'nickname', cp.nickname, 'avatar_key', cp.avatar_key, 'full_name', (select pf.full_name from public.patients pt join public.profiles pf on pf.id = pt.profile_id where pt.id = p.author_patient))"
run "moderação vaza id de paciente" "'author_nickname', x.nickname," "'author_nickname', x.nickname, 'author_patient', x.author_patient,"
run "RLS do mural lê mensagens de todos" "using (author_patient = (select private.current_patient_id()));
drop policy if exists mural_reactions_select" "using (true);
drop policy if exists mural_reactions_select"
run "paciente ganha insert direto" "grant select on public.mural_posts, public.mural_reactions, public.mural_reports, public.mural_reads, public.mural_moderation_log to authenticated;" "grant select, insert on public.mural_posts, public.mural_reactions, public.mural_reports, public.mural_reads, public.mural_moderation_log to authenticated;"
run "anon executa mural_list" "revoke all on function public.mural_post(text, uuid, text), public.mural_list(text, uuid, timestamptz, uuid, int)," "revoke all on function public.mural_post(text, uuid, text),"
run "reação aceita tipo fora do conjunto" "if p_kind is null or not (p_kind = any (private.mural_reaction_kinds())) then raise exception 'unknown reaction' using errcode = '22023', hint = 'REACTION_INVALID'; end if;" "null;"
run "reação não desliga (sempre liga)" "  if exists (select 1 from public.mural_reactions r where r.post_id = p_post and r.patient_id = v_pat and r.kind = p_kind) then
    delete from public.mural_reactions r where r.post_id = p_post and r.patient_id = v_pat and r.kind = p_kind; v_on := false;
  else" "  if false then
    null;
  else"
run "reação duplicada derruba a chamada em vez de desligar" "  if exists (select 1 from public.mural_reactions r where r.post_id = p_post and r.patient_id = v_pat and r.kind = p_kind) then" "  if exists (select 1 from public.mural_reactions r where r.post_id = p_post and r.patient_id = v_pat and r.kind = p_kind and false) then"
run "reação de tipo diferente apaga a anterior" "    insert into public.mural_reactions (post_id, patient_id, kind) values (p_post, v_pat, p_kind); v_on := true;" "    delete from public.mural_reactions r where r.post_id = p_post and r.patient_id = v_pat;
    insert into public.mural_reactions (post_id, patient_id, kind) values (p_post, v_pat, p_kind); v_on := true;"
run "reage sem poder ver a mensagem" "if not private.mural_post_visible(p_post, v_pat, v_clinic) then raise exception 'message not found' using errcode = 'P0002', hint = 'POST_NOT_FOUND'; end if;
  perform pg_advisory_xact_lock(hashtextextended('mural-react:'" "if false then raise exception 'message not found' using errcode = 'P0002', hint = 'POST_NOT_FOUND'; end if;
  perform pg_advisory_xact_lock(hashtextextended('mural-react:'"
run "apagar mensagem de outro" "if p.author_patient <> v_pat then raise exception 'only the author deletes' using errcode = '42501', hint = 'NOT_AUTHOR'; end if;" "null;"
run "apagar de outra clínica" "select * into p from public.mural_posts x where x.id = p_post and x.clinic_id = v_clinic for update;" "select * into p from public.mural_posts x where x.id = p_post for update;"
run "apagar não apaga (só diz que apagou)" "update public.mural_posts set status = 'removida', removed_by = 'autor', removed_at = now() where id = p.id;
  update public.mural_reports set resolved_at = now() where post_id = p.id and resolved_at is null;
  return jsonb_build_object('post_id', p.id, 'deleted', true);" "return jsonb_build_object('post_id', p.id, 'deleted', true);"
run "denunciar a própria mensagem" "if v_author = v_pat then raise exception 'cannot report your own message' using errcode = '22023', hint = 'OWN_POST'; end if;" "null;"
run "motivo da denúncia sem validação" "if p_reason is null or not (p_reason = any (private.mural_report_reasons())) then raise exception 'unknown reason' using errcode = '22023', hint = 'REASON_INVALID'; end if;" "null;"
run "denúncia não esconde para todos no limiar" "update public.mural_posts set status = 'em_revisao' where id = p_post and status = 'ativa'; v_hidden := true;" "v_hidden := true;"
run "limiar conta denúncias já resolvidas" "select count(*)::int into v_open from public.mural_reports r where r.post_id = p_post and r.resolved_at is null;
  if v_open >=" "select count(*)::int into v_open from public.mural_reports r where r.post_id = p_post;
  if v_open >="
run "denúncia de qualquer um (sem checar visibilidade)" "if not private.mural_post_visible(p_post, v_pat, v_clinic) then raise exception 'message not found' using errcode = 'P0002', hint = 'POST_NOT_FOUND'; end if;
  select p.author_patient into v_author" "if false then raise exception 'message not found' using errcode = 'P0002', hint = 'POST_NOT_FOUND'; end if;
  select p.author_patient into v_author"
run "Recepção modera (papel administrativo conta como clínico)" "and r.role not in ('recepcao','financeiro','estoquista'))))" "and r.role not in ('estoquista'))))"
run "Financeiro modera" "and r.role not in ('recepcao','financeiro','estoquista'))))" "and r.role not in ('recepcao','estoquista'))))"
run "quem tem papel administrativo passa como clínico" "         and (not exists (select 1 from public.clinic_staff_roles r where r.professional_id = pr.id and r.clinic_id = p_clinic)
              or exists" "         and (true
              or exists"
run "equipe de outra clínica modera (profissional sem filtro de clínica)" "where pr.clinic_id = p_clinic and pr.profile_id = private.current_profile_id() and coalesce(pr.status, 'active') = 'active'
         and (not exists" "where pr.profile_id = private.current_profile_id() and coalesce(pr.status, 'active') = 'active'
         and (not exists"
run "qualquer paciente é equipe" "select p_clinic is not null and (
    private.is_clinic_admin(p_clinic)" "select p_clinic is not null and (
    true or private.is_clinic_admin(p_clinic)"
run "lista da equipe sem gate" "create or replace function public.mural_reported_list(p_clinic uuid) returns jsonb language plpgsql stable security definer set search_path = '' as \$\$
begin
  if not private.mural_staff(p_clinic) then raise exception 'not allowed to moderate' using errcode = '42501', hint = 'NOT_STAFF'; end if;" "create or replace function public.mural_reported_list(p_clinic uuid) returns jsonb language plpgsql stable security definer set search_path = '' as \$\$
begin
  if false then raise exception 'not allowed to moderate' using errcode = '42501', hint = 'NOT_STAFF'; end if;"
run "moderar sem gate de equipe" "begin
  if not private.mural_staff(p_clinic) then raise exception 'not allowed to moderate' using errcode = '42501', hint = 'NOT_STAFF'; end if;
  if p_action is null" "begin
  if false then raise exception 'not allowed to moderate' using errcode = '42501', hint = 'NOT_STAFF'; end if;
  if p_action is null"
run "lista da equipe de todas as clínicas" "where p.clinic_id = p_clinic and p.status <> 'removida'
             and exists" "where p.status <> 'removida'
             and exists"
run "moderar mensagem de outra clínica" "select * into p from public.mural_posts x where x.id = p_post and x.clinic_id = p_clinic for update;" "select * into p from public.mural_posts x where x.id = p_post for update;"
run "lista da equipe mostra também removidas" "where p.clinic_id = p_clinic and p.status <> 'removida'
             and exists" "where p.clinic_id = p_clinic
             and exists"
run "lista da equipe conta denúncias já resolvidas" "(select count(*)::int from public.mural_reports r where r.post_id = p.id and r.resolved_at is null) as n," "(select count(*)::int from public.mural_reports r where r.post_id = p.id) as n,"
run "lista da equipe sem motivos" "(select jsonb_agg(jsonb_build_object('reason', g.reason, 'count', g.c) order by g.c desc, g.reason)" "(select jsonb_agg(jsonb_build_object('reason', 'outro', 'count', g.c) order by g.c desc, g.reason)"
run "manter não zera as denúncias" "  update public.mural_reports set resolved_at = now() where post_id = p.id and resolved_at is null;
  insert into public.mural_moderation_log" "  insert into public.mural_moderation_log"
run "manter deixa a mensagem em revisão" "    update public.mural_posts set status = 'ativa' where id = p.id;
  else" "    update public.mural_posts set status = 'em_revisao' where id = p.id;
  else"
run "remover não grava quem removeu" "status = 'removida', removed_by = 'equipe', removed_by_profile = v_by, removed_at = now() where id = p.id;" "status = 'removida', removed_by = 'equipe', removed_by_profile = null, removed_at = now() where id = p.id;"
run "remover só marca, não some" "status = 'removida', removed_by = 'equipe', removed_by_profile = v_by, removed_at = now() where id = p.id;" "status = 'ativa', removed_by = null, removed_by_profile = null, removed_at = null where id = p.id;"
run "remover vira manter" "  if p_action = 'manter' then
    update" "  if true then
    update"
run "moderação sem registro" "  insert into public.mural_moderation_log (post_id, clinic_id, action, by_profile, open_reports) values (p.id, p_clinic, p_action, v_by, v_open);
" "  null;
"
run "moderar mensagem sem denúncia aberta" "if v_open = 0 then raise exception 'message has no open reports' using errcode = '22023', hint = 'NOT_REPORTED'; end if;" "null;"
run "contador conta as próprias mensagens" "and p.status = 'ativa' and p.author_patient <> v_pat and p.created_at > v_since" "and p.status = 'ativa' and p.created_at > v_since"
run "contador conta as denunciadas por mim" "where p.clinic_id = v_clinic and p.scope = 'comunidade' and p.status = 'ativa' and p.author_patient <> v_pat and p.created_at > v_since
     and not exists (select 1 from public.mural_reports r where r.post_id = p.id and r.reporter_patient = v_pat);" "where p.clinic_id = v_clinic and p.scope = 'comunidade' and p.status = 'ativa' and p.author_patient <> v_pat and p.created_at > v_since;"
run "contador da comunidade de outra clínica" "where p.clinic_id = v_clinic and p.scope = 'comunidade' and p.status = 'ativa'" "where p.scope = 'comunidade' and p.status = 'ativa'"
run "marcar como lido não grava" "  insert into public.mural_reads (patient_id, scope, cordada_id, last_read_at) values (v_pat, p_scope, p_cordada, clock_timestamp())
    on conflict (patient_id, scope, coalesce(cordada_id, '00000000-0000-0000-0000-000000000000'::uuid)) do update set last_read_at = excluded.last_read_at;
  return jsonb_build_object('scope', p_scope" "  return jsonb_build_object('scope', p_scope"
run "contador da cordada ignora a leitura" "and p.created_at > coalesce(rd.last_read_at, m.created_at)" "and p.created_at > m.created_at"
run "contador total errado" "'total', v_comm + coalesce(" "'total', coalesce("
run "postar ignora Expedições desligada (guard)" "select g.patient_id, g.clinic_id into v_pat, v_clinic from private.cordada_guard() g;
  if p_scope is null" "select pt.id, pt.clinic_id into v_pat, v_clinic from public.patients pt where pt.profile_id = private.current_profile_id();
  if p_scope is null"
run "cordada encerrada aceita mensagem" "if p_scope = 'cordada' and (select c.status from public.cordadas c where c.id = p_cordada) <> 'ativa' then" "if false then"
run "mensagem sem trim" "v_body text := btrim(coalesce(p_body, ''))" "v_body text := coalesce(p_body, '')"
run "log da moderação legível por qualquer um" "using (private.mural_staff(clinic_id));" "using (true);"
run "moderação do log de outra clínica legível pela equipe de qualquer clínica" "create policy mural_moderation_log_select on public.mural_moderation_log for select to authenticated using (private.mural_staff(clinic_id));" "create policy mural_moderation_log_select on public.mural_moderation_log for select to authenticated using (private.mural_staff((select c.id from public.clinics c limit 1)));"
echo "mutantes: $N"
exit $SURV
