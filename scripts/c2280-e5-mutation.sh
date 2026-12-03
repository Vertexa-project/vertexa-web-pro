#!/usr/bin/env bash
# Mutação da prova SQL da Entrega 5 (painel): cada mutante quebra UMA regra da migration E5 e a prova TEM que falhar (E5 + regressão E4..E1 rodam juntas).
# Roda os mutantes em paralelo (JOBS, padrão 4), cada um num Postgres próprio e porta própria. Sai com erro se algum mutante sobreviver ou for inválido.
# Uso: scripts/c2280-e5-mutation.sh   (JOBS=4 BASE_PORT=55610)
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
export ROOT JOBS="${JOBS:-4}" BASE_PORT="${BASE_PORT:-55610}"
mkdir -p /var/tmp/dizevolv-ops
exec python3 - <<'PY'
import os, subprocess, tempfile, shutil, sys
from concurrent.futures import ThreadPoolExecutor
ROOT = os.environ["ROOT"]; SRC = f"{ROOT}/supabase/migrations/20261203150000_c2280_e5_painel.sql"
BASE = int(os.environ["BASE_PORT"]); JOBS = int(os.environ["JOBS"])
S = open(SRC).read()
STAFF_CHECK = "if not private.expedition_staff(p_clinic) then raise exception 'not allowed to manage expeditions' using errcode = '42501', hint = 'NOT_STAFF'; end if;"
FOLLOW_CHECK = "if not private.expedition_staff(p_clinic) then raise exception 'not allowed to follow expeditions' using errcode = '42501', hint = 'NOT_STAFF'; end if;"
NOOP = "if false then raise exception 'x'; end if;"
M = []  # (nome, [(original, mutante), ...])
def m(name, *pairs): M.append((name, list(pairs)))

m("duração mínima 21 vira 7", ("private.expedition_clinic_min_days() returns int language sql immutable set search_path = '' as $$ select 21 $$", "private.expedition_clinic_min_days() returns int language sql immutable set search_path = '' as $$ select 7 $$"))
m("duração máxima 30 vira 60", ("private.expedition_clinic_max_days() returns int language sql immutable set search_path = '' as $$ select 30 $$", "private.expedition_clinic_max_days() returns int language sql immutable set search_path = '' as $$ select 60 $$"))
m("limite inferior da duração sem checagem", ("v_days < private.expedition_clinic_min_days() or", "false or"))
m("limite superior da duração sem checagem", ("or v_days > private.expedition_clinic_max_days()", "or false"))
m("fim antes do início aceito", ("if p_end < p_start then", "if false then"))
m("datas opcionais", ("if p_start is null or p_end is null then raise", "if false then raise"))
m("início no passado aceito (criar e editar)", ("if p_check_start and p_start < v_today then", "if false then"))
m("edição não revalida início", ("p_mode, p_start is distinct from e.window_start);", "p_mode, false);"))
m("título mínimo 3 vira 1", ("char_length(btrim(p_title)) < 3", "char_length(btrim(p_title)) < 1"))
m("título sem limite máximo", ("or char_length(btrim(p_title)) > private.expedition_title_max()", ""))
m("descrição sem limite", ("if p_description is not null and char_length(btrim(p_description)) > private.expedition_description_max() then", "if false then"))
m("capa sem validação", ("if not private.expedition_cover_ok(p_clinic, nullif(btrim(coalesce(p_cover, '')), '')) then", "if false then"))
m("capa aceita http", ("'^https://[^[:space:]", "'^https?://[^[:space:]"))
m("capa aceita data: e javascript:", ("'^https://[^[:space:]", "'^(https://|data:|javascript:)[^[:space:]"))
m("capa do bucket de outra clínica aceita", ("or p_url like '%/storage/v1/object/public/expedition-covers/' || p_clinic::text || '/%'", "or true"))
m("modo sem validação", ("if p_mode is null or p_mode not in ('solo', 'cordada', 'ambos') then", "if false then"))
m("meta não é dias × 100 (criar)", ("p_mode, v_days * private.expedition_day_meters(),", "p_mode, v_days * 50,"))
m("meta não recalcula ao editar", ("goal_meters = v_days * private.expedition_day_meters(),", "goal_meters = e.goal_meters,"))
m("expedição criada vira do catálogo (clinic_id nulo)", ("values (p_clinic, v_slug,", "values (null, v_slug,"))
m("tipo da expedição criada errado", ("'clinica', v_days", "'sempre', v_days"))
m("expedição da clínica sem prioridade (sort 500)", ("nullif(btrim(coalesce(p_description, '')), ''), v_cover, 5)", "nullif(btrim(coalesce(p_description, '')), ''), v_cover, 500)"))
m("título não é aparado", ("btrim(p_title), 'clinica'", "p_title, 'clinica'"))
m("slug sem sufixo único", ("|| '-' || substr(md5(gen_random_uuid()::text), 1, 6)", ""))
m("criar sem checar equipe", (STAFF_CHECK, NOOP))
m("editar sem checar equipe", ("declare e public.expeditions%rowtype; v_has boolean; v_days int; v_cover text := nullif(btrim(coalesce(p_cover_url, '')), '');\nbegin\n  " + STAFF_CHECK,
                               "declare e public.expeditions%rowtype; v_has boolean; v_days int; v_cover text := nullif(btrim(coalesce(p_cover_url, '')), '');\nbegin\n  " + NOOP))
m("editar sem trava por inscritos", ("if v_has and (p_start is distinct from e.window_start or p_end is distinct from e.window_end or p_mode is distinct from e.mode) then", "if false then"))
m("trava ignora mudança de modo", ("or p_mode is distinct from e.mode) then", ") then"))
m("trava ignora mudança do fim", ("or p_end is distinct from e.window_end", ""))
m("editar acha expedição de outra clínica", ("x.id = p_expedition and x.clinic_id = p_clinic for update;", "x.id = p_expedition for update;"))
m("arquivar acha expedição de outra clínica/catálogo", ("x.clinic_id = p_clinic for update;\n  if not found then raise exception 'expedition not found' using errcode = 'P0002', hint = 'NOT_FOUND'; end if;\n  update public.expeditions set is_active",
                                                       "true for update;\n  if not found then raise exception 'expedition not found' using errcode = 'P0002', hint = 'NOT_FOUND'; end if;\n  update public.expeditions set is_active"))
m("arquivar apaga a expedição", ("update public.expeditions set is_active = not p_archived where id = e.id;", "delete from public.expeditions where id = e.id and p_archived;"))
m("arquivar/restaurar invertido", ("set is_active = not p_archived", "set is_active = p_archived"))
m("arquivar sem checar equipe", ("begin\n  " + STAFF_CHECK + "\n  if p_archived is null", "begin\n  " + NOOP + "\n  if p_archived is null"))
m("lista sem checar equipe", ("begin\n  " + STAFF_CHECK + "\n  select coalesce(s.enabled", "begin\n  " + NOOP + "\n  select coalesce(s.enabled"))
m("equipe = qualquer membro (Recepção e Financeiro entram)", ("select private.mural_staff(p_clinic)", "select private.is_clinic_member(p_clinic)"))
m("ligar sem checar admin", ("if not private.is_clinic_admin(p_clinic) then raise exception 'only the clinic admin", "if false then raise exception 'only the clinic admin"))
m("ligar aberto a toda a equipe (não só admin)", ("if not private.is_clinic_admin(p_clinic) then raise exception 'only the clinic admin", "if not private.expedition_staff(p_clinic) then raise exception 'only the clinic admin"))
m("desligar não desliga", ("enabled = excluded.enabled,", "enabled = true,"))
m("religar perde a data original", ("coalesce(public.clinic_expedition_settings.enabled_at, now())", "now()"))
m("ligar não garante a comunidade da clínica", ("if p_enabled then perform private.ensure_clinic_community(p_clinic); end if;", ""))
m("ligar/desligar sem registro", ("perform private.expedition_log(p_clinic, null, case when p_enabled", "perform null::int; -- case when p_enabled"))
m("lista mostra expedições de todas as clínicas", ("where e.clinic_id = p_clinic or (e.clinic_id is null and e.is_active)\n  )", "where true\n  )"))
m("lista sem a trava por inscritos", ("'locked', x.enrolled > 0 or exists (select 1 from public.expedition_participants q where q.expedition_id = x.id)", "'locked', false"))
m("acompanhamento sem checar equipe", (FOLLOW_CHECK, NOOP))
m("meta coletiva sem checar equipe", ("begin\n  " + FOLLOW_CHECK + "\n  return private.collective_progress", "begin\n  " + NOOP + "\n  return private.collective_progress"))
m("acompanhamento soma pacientes de outras clínicas", ("join public.patients pt on pt.id = p.patient_id and pt.clinic_id = p_clinic join public.expeditions e on e.id = p.expedition_id\n  ), pc as", "join public.patients pt on pt.id = p.patient_id join public.expeditions e on e.id = p.expedition_id\n  ), pc as"))
m("janela de 7 dias vira 3", ("filter (where d.day >= v_today - 6))::int as d7", "filter (where d.day >= v_today - 2))::int as d7"))
m("janela de 7 dias vira 31", ("filter (where d.day >= v_today - 6))::int as d7", "filter (where d.day >= v_today - 30))::int as d7"))
m("janela de 7 dias vira 8 dias (limite)", ("filter (where d.day >= v_today - 6))::int as d7", "filter (where d.day >= v_today - 7))::int as d7"))
m("janela de 30 dias vira 29 (limite)", ("where d.day between v_today - 29 and v_today group by pa.expedition_id", "where d.day between v_today - 28 and v_today group by pa.expedition_id"))
m("janela de 30 dias vira 31 (itens)", ("where d.day between v_today - 29 and v_today group by pa.expedition_id", "where d.day between v_today - 30 and v_today group by pa.expedition_id"))
m("janela de 30 dias vira 31 (totais)", ("where d.day between v_today - 29 and v_today\n  )\n  select jsonb_build_object('patients'", "where d.day between v_today - 30 and v_today\n  )\n  select jsonb_build_object('patients'"))
m("totais contam o mesmo dia duas vezes", ("select distinct d.patient_id, d.day from part pa", "select d.patient_id, d.day from part pa"))
m("subida velha não encerrada conta como ativa", ("(p.status = 'ativa' and private.expedition_anchor(e.window_start, p.started_on) + e.duration_days - 1 >= v_today) as live\n      from public.expedition_participants p join public.patients pt on pt.id = p.patient_id and pt.clinic_id = p_clinic join public.expeditions e on e.id = p.expedition_id\n  ), pc as",
                                          "(p.status = 'ativa') as live\n      from public.expedition_participants p join public.patients pt on pt.id = p.patient_id and pt.clinic_id = p_clinic join public.expeditions e on e.id = p.expedition_id\n  ), pc as"))
m("concluídos contam os ativos", ("count(distinct patient_id) filter (where status = 'concluida')::int as completed", "count(distinct patient_id) filter (where status = 'ativa')::int as completed"))
m("meta coletiva soma pacientes de outras clínicas", ("join public.patients pt on pt.id = d.patient_id and pt.clinic_id = p_clinic\n   where d.day >= v_start", "join public.patients pt on pt.id = d.patient_id\n   where d.day >= v_start"))
m("meta coletiva sem início do mês", ("where d.day >= v_start and d.day < (v_start + interval '1 month')::date and d.meters > 0;", "where d.day < (v_start + interval '1 month')::date and d.meters > 0;"))
m("meta coletiva sem fim do mês", ("where d.day >= v_start and d.day < (v_start + interval '1 month')::date and d.meters > 0;", "where d.day >= v_start and d.meters > 0;"))
m("meta coletiva ignora a meta do catálogo", ("v_goal := coalesce(v_goal, 8848);", "v_goal := 8848;"))
m("meta coletiva bate só acima da meta (> em vez de >=)", ("if (v_prog->>'meters')::int >= (v_prog->>'goal')::int and", "if (v_prog->>'meters')::int > (v_prog->>'goal')::int and"))
m("selo sai para quem contribui depois do cruzamento", ("and (v_prog->>'meters')::int - new.meters < (v_prog->>'goal')::int then", "then"))
m("selo vai também para pacientes de outra clínica", ("join public.patients pt on pt.id = d.patient_id and pt.clinic_id = v_clinic\n     where", "join public.patients pt on pt.id = d.patient_id\n     where"))
m("selo errado (outra chave)", ("select distinct d.patient_id, 'selo', 'exp-cume-coletivo', 0", "select distinct d.patient_id, 'selo', 'marco-everest', 0"))
m("gatilho do selo não dispara", ("create trigger expedition_days_collective after insert on", "create trigger expedition_days_collective after delete on"))
m("paciente vê a meta mesmo com a clínica desligada", ("if not private.expedition_enabled(v_clinic) then return jsonb_build_object('enabled', false); end if;\n  select coalesce(sum(d.meters)", "select coalesce(sum(d.meters)"))
m("meus metros somam os de todos", ("where d.patient_id = v_pat and d.day >= date_trunc", "where d.day >= date_trunc"))
m("registro do painel legível por qualquer um", ("using (private.expedition_staff(clinic_id))", "using (true)"))
m("capa: qualquer logado envia", ("with check (bucket_id = 'expedition-covers' and private.expedition_staff(private.storage_object_clinic(name)))", "with check (bucket_id = 'expedition-covers')"))
m("capa: qualquer profissional envia em qualquer pasta", ("with check (bucket_id = 'expedition-covers' and private.expedition_staff(private.storage_object_clinic(name)))", "with check (bucket_id = 'expedition-covers' and exists (select 1 from public.professionals pr where pr.profile_id = private.current_profile_id()))"))
m("bucket de capas privado", ("values ('expedition-covers', 'expedition-covers', true,", "values ('expedition-covers', 'expedition-covers', false,"))
m("bucket de capas com 20 MB", ("2097152, array['image/jpeg','image/png','image/webp'])\non conflict", "20971520, array['image/jpeg','image/png','image/webp'])\non conflict"))
m("função privada exposta ao paciente", ("grant execute on function private.expedition_staff(uuid) to authenticated;", "grant execute on function private.expedition_staff(uuid) to authenticated; grant execute on function private.collective_progress(uuid, date) to authenticated;"))

def run(i_mut):
    i, (name, pairs) = i_mut
    t = tempfile.mkdtemp(prefix="mut-c2280e5-", dir="/var/tmp/dizevolv-ops")
    try:
        s = S
        for a, b in pairs:
            if s.count(a) < 1: return (name, "INVALIDO", "trecho não encontrado: " + a[:70])
            s = s.replace(a, b, 1)
        open(f"{t}/m.sql", "w").write(s)
        env = dict(os.environ, MIGRATION=f"{t}/m.sql")
        r = subprocess.run([f"{ROOT}/scripts/c2280-e5-sql-proof.sh", str(BASE + i)], env=env, capture_output=True, text=True)
        out = r.stdout + r.stderr
        if r.returncode == 0: return (name, "SOBREVIVEU", "")
        why = " ".join([l for l in out.splitlines() if "FALHA" in l or "ERROR" in l or "falhou" in l][:2])[:140]
        return (name, "MORTO", why)
    finally:
        shutil.rmtree(t, ignore_errors=True)

bad = 0
with ThreadPoolExecutor(JOBS) as ex:
    for name, st, why in ex.map(run, enumerate(M)):
        print(f"{st:11} {name} {('-> ' + why) if why else ''}", flush=True)
        if st != "MORTO": bad += 1
print(f"\n{len(M)} mutantes; {len(M) - bad} mortos; {bad} sobreviventes/inválidos")
sys.exit(1 if bad else 0)
PY
