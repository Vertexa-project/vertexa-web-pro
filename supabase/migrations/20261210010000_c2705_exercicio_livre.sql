-- =====================================================================================
-- Quadro #2705 — Exercício livre: digitar no editor de treino e salvar na biblioteca da clínica.
--   · O que o editor grava NÃO muda: workout_exercises.name já é o nome digitado, library_id aceita nulo, grupo vai em muscle_groups
--     (save_workout_plan_v3 já faz tudo isso; ver a prova V3 do #2694). Não há custom_name nem custom_equipment: decisão de reaproveitar `name`.
--   · exercise_library não tinha INSERT para ninguém. Agora só entra pela RPC abaixo (SECURITY DEFINER), que cria o item DA CLÍNICA do profissional:
--       public.exercise_library_add_clinic(p_name, p_group, p_equipment) → jsonb   (um)
--       public.exercise_library_add_clinic_many(p_items jsonb) → jsonb             (vários de uma vez, uma ida ao banco: sem N+1)
--     Quem pode: profissional ATIVO com disciplina educador_fisico ou fisioterapeuta (a mesma regra do save_workout_plan) em clínica operacional.
--     Recepção, nutrição, médico, paciente e anônimo são recusados (42501). Nome vazio ou só espaços: 22023 EMPTY_NAME. Máx. 80 caracteres.
--     Sem duplicar: se já existe, na clínica ou no padrão Vertexa, nome com a MESMA chave normalizada (sem acento/caixa, abreviações c/, incl., halter,
--     sem "com/de/no…", palavras em qualquer ordem), devolve o existente com created=false.
--   · public.exercise_library_similar(p_name, p_limit): nomes parecidos (similaridade por palavras, 0–1) entre o que a pessoa enxerga; alimenta o "Você quis dizer…?".
--   · Índice único do nome passa a ser por clínica (clinic_id + nome), senão a clínica B não poderia ter o mesmo nome que a A (e saberia que a A tem).
-- Isolamento: o item da clínica só aparece para a equipe e os pacientes dela (policy exercise_library_read do #2694, intacta).
-- ADITIVA e IDEMPOTENTE. NÃO APLICAR sem ordem.
-- Reversão: drop function public.exercise_library_add_clinic(text,text,text), public.exercise_library_add_clinic_many(jsonb), public.exercise_library_similar(text,int),
--   private.exercise_name_key(text), private.exercise_name_similarity(text,text), private.exercise_clinic_writer();
--   delete from public.exercise_library where id like 'clinic\_%' escape '\'  -- (só se não houver workout_exercises.library_id apontando);
--   drop index exercise_library_name_clinic_uq; create unique index exercise_library_name_uq on public.exercise_library (lower(name));
-- =====================================================================================

-- ───────────────────────── chave de comparação de nomes (mesma regra de src/lib/domain/freeExercise.ts)
create or replace function private.exercise_name_key(p_name text) returns text language sql immutable set search_path = '' as $$
  select coalesce(string_agg(t, ' ' order by t), '') from (
    select distinct case w when 'c' then 'com' when 'incl' then 'inclinado' when 'inclin' then 'inclinado' when 'dec' then 'declinado'
                           when 'halter' then 'halteres' when 'halt' then 'halteres' when 'hal' then 'halteres' else w end as t
      from regexp_split_to_table(regexp_replace(translate(lower(coalesce(p_name, '')), 'áàâãäéèêëíìîïóòôõöúùûüçñ', 'aaaaaeeeeiiiiooooouuuucn'), '[^a-z0-9]+', ' ', 'g'), ' ') as w
     where w <> ''
  ) x
  where t not in ('com', 'de', 'da', 'do', 'das', 'dos', 'no', 'na', 'nos', 'nas', 'em', 'e', 'a', 'o', 'para')
$$;

create or replace function private.exercise_name_similarity(p_a text, p_b text) returns numeric language sql immutable set search_path = '' as $$
  with a as (select unnest(string_to_array(private.exercise_name_key(p_a), ' ')) as t),
       b as (select unnest(string_to_array(private.exercise_name_key(p_b), ' ')) as t),
       i as (select count(*) as n from a join b using (t) where t <> ''),
       u as (select count(*) as n from (select t from a where t <> '' union select t from b where t <> '') z)
  select case when (select n from u) = 0 then 0 else round((select n from i)::numeric / (select n from u), 3) end
$$;
revoke all on function private.exercise_name_key(text) from public, anon;
revoke all on function private.exercise_name_similarity(text, text) from public, anon;
grant execute on function private.exercise_name_key(text) to authenticated;
grant execute on function private.exercise_name_similarity(text, text) to authenticated;

-- ───────────────────────── nome único por clínica
drop index if exists public.exercise_library_name_uq;
create unique index if not exists exercise_library_name_clinic_uq
  on public.exercise_library (coalesce(clinic_id, '00000000-0000-0000-0000-000000000000'::uuid), lower(name));

-- ───────────────────────── quem pode criar: profissional ativo de treino, em clínica operacional (devolve a clínica)
create or replace function private.exercise_clinic_writer() returns uuid language sql stable security definer set search_path = '' as $$
  select pr.clinic_id
    from public.professionals pr
    join public.professional_disciplines pd on pd.professional_id = pr.id
   where pr.profile_id = private.current_profile_id()
     and coalesce(pr.status, 'active') = 'active'
     and pd.discipline = any (array['educador_fisico', 'fisioterapeuta'])
     and private.clinic_is_operational(pr.clinic_id)
   order by pr.id
   limit 1
$$;
revoke all on function private.exercise_clinic_writer() from public, anon;
grant execute on function private.exercise_clinic_writer() to authenticated;

-- ───────────────────────── criar (vários, uma chamada)
create or replace function public.exercise_library_add_clinic_many(p_items jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_clinic uuid := private.exercise_clinic_writer();
  v_out jsonb := '[]'::jsonb; it record; v_name text; v_key text; v_group text; v_equip text; v_ex record; v_id text; v_pkey text; v_ekey text; v_rows int;
  v_gk text; v_gl text; v_go int;
begin
  if v_clinic is null then
    raise exception 'forbidden: requires an active educador_fisico or fisioterapeuta of an operational clinic' using errcode = '42501';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) > 30 then
    raise exception 'INVALID_ITEMS' using errcode = '22023';
  end if;
  for it in select o.ord, o.value from jsonb_array_elements(p_items) with ordinality as o(value, ord) order by o.ord loop
    v_name := left(btrim(regexp_replace(coalesce(it.value->>'name', ''), '\s+', ' ', 'g')), 80);
    if v_name = '' then raise exception 'EMPTY_NAME' using errcode = '22023'; end if;
    v_name := upper(left(v_name, 1)) || substr(v_name, 2);
    v_key := private.exercise_name_key(v_name);
    if v_key = '' then raise exception 'EMPTY_NAME' using errcode = '22023'; end if;
    v_group := case when it.value->>'group' in ('Peito','Costas','Ombro','Bíceps','Tríceps','Quadríceps','Posterior','Glúteo','Panturrilha','Core','Mobilidade') then it.value->>'group' end;
    v_equip := case when it.value->>'equipment' in ('Máquina','Halter','Barra','Polia','Peso corporal','Elástico') then it.value->>'equipment' end;

    -- já existe (padrão Vertexa ou desta clínica)? devolve, sem duplicar
    select l.id, l.name into v_ex from public.exercise_library l
     where l.active and (l.clinic_id is null or l.clinic_id = v_clinic) and private.exercise_name_key(l.name) = v_key
     order by (l.clinic_id is null) desc, l.sort_order limit 1;
    if found then
      v_out := v_out || jsonb_build_object('index', it.ord - 1, 'id', v_ex.id, 'name', v_ex.name, 'created', false);
      continue;
    end if;

    select l.group_key, l.group_label, l.group_order into v_gk, v_gl, v_go from public.exercise_library l
     where l.clinic_id is null and v_group is not null and l.muscle_primary_pt = v_group order by l.sort_order limit 1;
    v_pkey := case v_group when 'Peito' then 'chest' when 'Costas' then 'lats' when 'Ombro' then 'shoulders' when 'Bíceps' then 'biceps' when 'Tríceps' then 'triceps'
                when 'Quadríceps' then 'quadriceps' when 'Posterior' then 'hamstrings' when 'Glúteo' then 'glutes' when 'Panturrilha' then 'calves' when 'Core' then 'abs' end;
    v_ekey := case v_equip when 'Máquina' then 'maquina' when 'Halter' then 'halteres' when 'Barra' then 'barra' when 'Polia' then 'polia' when 'Peso corporal' then 'peso_corporal' when 'Elástico' then 'elastico' end;
    v_id := 'clinic_' || gen_random_uuid()::text;

    insert into public.exercise_library (id, name, group_key, group_label, group_order, sort_order, aliases, media_webp, media_gif, media_mp4, active, clinic_id,
        modality, primary_muscle, equipment, muscle_groups, muscle_primary_pt, equipment_pt, is_compound)
    values (v_id, v_name, coalesce(v_gk, 'outros'), coalesce(v_gl, 'Outros'), coalesce(v_go, 90), 1000, '{}', null, null, null, true, v_clinic,
        case when v_group = 'Mobilidade' then 'mobilidade' else 'forca' end, v_pkey, v_ekey, case when v_pkey is null then '{}'::text[] else array[v_pkey] end, v_group, v_equip, false)
    on conflict do nothing;
    get diagnostics v_rows = row_count;  -- 1 = criou; 0 = alguém criou o mesmo nome ao mesmo tempo

    if v_rows = 0 then
      select l.id, l.name into v_ex from public.exercise_library l where l.clinic_id = v_clinic and lower(l.name) = lower(v_name);
      v_out := v_out || jsonb_build_object('index', it.ord - 1, 'id', v_ex.id, 'name', v_ex.name, 'created', false);
    else
      insert into public.exercise_library_versions (exercise_id, version, modality, primary_muscle, secondary_muscles, equipment, movement_pattern, mobility_regions)
      select id, classification_version, modality, primary_muscle, secondary_muscles, equipment, movement_pattern, mobility_regions from public.exercise_library where id = v_id;
      v_out := v_out || jsonb_build_object('index', it.ord - 1, 'id', v_id, 'name', v_name, 'created', true);
    end if;
  end loop;
  return v_out;
end $$;
revoke all on function public.exercise_library_add_clinic_many(jsonb) from public, anon;
grant execute on function public.exercise_library_add_clinic_many(jsonb) to authenticated;

create or replace function public.exercise_library_add_clinic(p_name text, p_group text default null, p_equipment text default null) returns jsonb
language sql security definer set search_path = '' as $$
  select (public.exercise_library_add_clinic_many(jsonb_build_array(jsonb_build_object('name', p_name, 'group', p_group, 'equipment', p_equipment))))->0
$$;
revoke all on function public.exercise_library_add_clinic(text, text, text) from public, anon;
grant execute on function public.exercise_library_add_clinic(text, text, text) to authenticated;

-- ───────────────────────── "Você quis dizer…?": parecidos entre o que a pessoa enxerga (padrão Vertexa + a própria clínica)
create or replace function public.exercise_library_similar(p_name text, p_limit int default 3) returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'score', s.score) order by s.score desc, s.name), '[]'::jsonb)
    from (select l.id, l.name, private.exercise_name_similarity(p_name, l.name) as score
            from public.exercise_library l
           where l.active and private.current_profile_id() is not null and (l.clinic_id is null or private.exercise_library_visible(l.clinic_id))
           order by 3 desc, l.name limit greatest(1, least(coalesce(p_limit, 3), 10))) s
   where s.score >= 0.5
$$;
revoke all on function public.exercise_library_similar(text, int) from public, anon;
grant execute on function public.exercise_library_similar(text, int) to authenticated;

insert into public.schema_migration_log (version, filename, description, session)
values ('20261210010000', '20261210010000_c2705_exercicio_livre.sql',
  'Quadro #2705: exercício livre. RPC exercise_library_add_clinic(_many) cria o exercício da clínica (só disciplina de treino, sem duplicar), exercise_library_similar para o "Você quis dizer…?", nome único por clínica. Aditiva.',
  'C2705')
on conflict (version) do nothing;
