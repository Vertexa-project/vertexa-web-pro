-- Quadro #3428 · Entrega 9 · C21: resumo diário do profissional às 7h. NÃO APLICADA. Depois de 20261224210000.
-- Calculado na hora (nenhuma tarefa gravada: some sozinha quando o paciente age). Sem pendência não envia.
-- Opção de cada profissional, desligada. Aviso no painel e, se ele marcar e a clínica tiver o e-mail ligado, um e-mail pela
-- fila que já existe (communication_log sem paciente, entregue pela rotina c2660-comm-drain). O texto só leva quantidades.
-- WhatsApp: não disponível. Aplicar não envia nada: a rotina só olha quem ligou a opção.
-- Reversão: cron.unschedule('c3428-digest'); drop function public.followup_digest(uuid), public.followup_digest_save(uuid,boolean,boolean),
--   private.followup_digest_run(), private.followup_digest_counts(uuid,uuid); drop table public.followup_digests, public.followup_digest_prefs;
--   delete from public.schema_migration_log where version = '20261224220000';

create table if not exists public.followup_digest_prefs (
  professional_id uuid primary key references public.professionals(id) on delete cascade,
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  enabled boolean not null default false,
  send_email boolean not null default true,
  updated_at timestamptz not null default now()
);
create table if not exists public.followup_digests (
  professional_id uuid not null references public.professionals(id) on delete cascade,
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  day date not null,
  counts jsonb not null,
  emailed boolean not null default false,
  created_at timestamptz not null default now(),
  primary key (professional_id, day)
);
alter table public.followup_digest_prefs enable row level security;
alter table public.followup_digests enable row level security;
revoke all on public.followup_digest_prefs, public.followup_digests from public, anon, authenticated;
create index if not exists appointments_clinic_starts_digest_idx on public.appointments (clinic_id, starts_at);

-- Mesmo alcance da lista: admin e gestor veem a clínica; profissional vê os pacientes que atende e as consultas dele.
create or replace function private.followup_digest_counts(p_clinic uuid, p_professional uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_profile uuid; v_all boolean; v_today date := private.brt_date(private.followup_now()); v_tom date; v_list record; v_exams int; v_unconfirmed int; v_open int; v_vri int; v_hard int; v_missing int; v_out jsonb;
begin
  select pr.profile_id,
         pr.clinic_role = 'admin' or exists (select 1 from public.clinics c where c.id = p_clinic and c.owner_profile_id = pr.profile_id)
           or exists (select 1 from public.clinic_staff_roles r where r.professional_id = pr.id and r.clinic_id = p_clinic and r.role = 'gestor')
    into v_profile, v_all
    from public.professionals pr where pr.id = p_professional and pr.clinic_id = p_clinic and coalesce(pr.status, 'active') = 'active';
  if v_profile is null then return null; end if;
  -- só recepção, financeiro ou estoque não recebem resumo
  if not v_all and exists (select 1 from public.clinic_staff_roles r where r.professional_id = p_professional and r.clinic_id = p_clinic and r.role in ('recepcao','financeiro','estoquista')) then return null; end if;
  v_tom := v_today + 1;
  with mine as materialized (
    select p.id as patient_id from public.patients p
     where p.clinic_id = p_clinic and (v_all or exists (select 1 from public.professional_patient_links l where l.patient_id = p.id and l.professional_id = p_professional
                                                          and coalesce(l.status, 'active') = 'active' and coalesce(l.is_external, false) = false))
  ), calc as (
    select c.patient_id, c.situation from private.followup_calc(p_clinic, v_today) c join mine m on m.patient_id = c.patient_id
  )
  select count(*) filter (where situation = 'retorno_vencido') as overdue, count(*) filter (where situation = 'sem_resposta') as silent into v_list from calc;

  select count(*) into v_exams from public.exam_order_items i
   where i.clinic_id = p_clinic and i.status = 'received' and i.analyzed_at is null and i.received_at >= private.followup_now() - interval '30 days'
     and (v_all or exists (select 1 from public.professional_patient_links l where l.patient_id = i.patient_id and l.professional_id = p_professional and coalesce(l.status, 'active') = 'active' and coalesce(l.is_external, false) = false));
  select count(*) into v_unconfirmed from public.appointments a
   where a.clinic_id = p_clinic and a.type in ('consulta','retorno') and a.situation = 'agendada' and a.patient_confirmed_at is null
     and a.starts_at >= (v_tom::timestamp at time zone 'America/Sao_Paulo') and a.starts_at < ((v_tom + 1)::timestamp at time zone 'America/Sao_Paulo')
     and (v_all or a.professional_id = p_professional);
  select count(*) into v_open from public.appointments a
   where a.clinic_id = p_clinic and a.type in ('consulta','retorno') and a.situation in ('agendada','confirmada','em_consulta') and a.origin <> 'importacao'
     and a.starts_at < (v_today::timestamp at time zone 'America/Sao_Paulo') and a.starts_at >= ((v_today - 30)::timestamp at time zone 'America/Sao_Paulo')
     and (v_all or a.professional_id = p_professional);
  select count(*) filter (where x.kind = 'vri' and x.created_at > private.followup_now() - interval '14 days'),
         count(*) filter (where x.kind = 'dificuldade'),
         count(*) filter (where x.kind = 'exame_nao_chegou' and exists (select 1 from public.exam_order_items i where i.patient_id = x.patient_id and i.status = 'pending'))
    into v_vri, v_hard, v_missing
    from public.followup_alerts x
   where x.clinic_id = p_clinic and x.resolved_at is null
     and (v_all or exists (select 1 from public.professional_patient_links l where l.patient_id = x.patient_id and l.professional_id = p_professional and coalesce(l.status, 'active') = 'active' and coalesce(l.is_external, false) = false));
  v_out := jsonb_build_object('retornos_vencidos', v_list.overdue, 'exames_para_analisar', v_exams, 'sem_resposta', v_list.silent, 'com_dificuldade', v_hard,
    'exames_nao_chegaram', v_missing, 'amanha_sem_confirmacao', v_unconfirmed, 'sem_desfecho', v_open, 'queda_de_registros', v_vri);
  return v_out || jsonb_build_object('total', (select sum(value::int) from jsonb_each_text(v_out)));
end $$;

create or replace function private.followup_digest_run() returns int language plpgsql security definer set search_path = '' as $$
declare r record; v_today date := private.brt_date(private.followup_now()); c jsonb; v_body text; v_n int := 0; v_email text; v_mail boolean; v_rows int;
begin
  for r in
    select p.professional_id, p.clinic_id, p.send_email, pf.email, pf.full_name, cl.name as clinic_name
      from public.followup_digest_prefs p
      join public.professionals pr on pr.id = p.professional_id join public.profiles pf on pf.id = pr.profile_id join public.clinics cl on cl.id = p.clinic_id
     where p.enabled and private.clinic_is_operational(p.clinic_id)
  loop
    begin
      c := private.followup_digest_counts(r.clinic_id, r.professional_id);
      continue when c is null or coalesce((c ->> 'total')::int, 0) = 0;
      v_email := nullif(lower(btrim(coalesce(r.email, ''))), '');
      v_mail := r.send_email and v_email is not null and coalesce((select s.email_enabled from public.clinic_comm_settings s where s.clinic_id = r.clinic_id), false);
      insert into public.followup_digests (professional_id, clinic_id, day, counts, emailed) values (r.professional_id, r.clinic_id, v_today, c, v_mail)
      on conflict (professional_id, day) do nothing;
      get diagnostics v_rows = row_count;
      continue when v_rows = 0;
      v_n := v_n + 1;
      if v_mail then
        select 'Olá, ' || coalesce(nullif(split_part(btrim(coalesce(r.full_name, '')), ' ', 1), ''), 'profissional') || '! O que pede ação hoje na ' || r.clinic_name || ':' || E'\n\n'
               || string_agg('• ' || x.label || ': ' || x.n, E'\n' order by x.ord) || E'\n\nVeja no painel: https://app.vertexa.app.br/acompanhamento'
          into v_body
          from (select l.ord, l.label, (c ->> l.key)::int as n from (values
                  (1, 'retornos_vencidos', 'Retornos vencidos'), (2, 'exames_para_analisar', 'Exames esperando análise'), (3, 'sem_resposta', 'Pacientes sem resposta'),
                  (4, 'com_dificuldade', 'Pediram ajuda'), (5, 'exames_nao_chegaram', 'Exames que não chegaram'), (6, 'amanha_sem_confirmacao', 'Consultas de amanhã sem confirmação'),
                  (7, 'sem_desfecho', 'Consultas sem desfecho'), (8, 'queda_de_registros', 'Queda de registros no app')) as l(ord, key, label)) x
         where x.n > 0;
        insert into public.communication_log (clinic_id, patient_id, channel, source, subject, body, to_email, status, administrative)
        values (r.clinic_id, null, 'email', 'auto', 'Resumo do dia', left(v_body, 2000), v_email, 'pending', false);
      end if;
    exception when others then
      raise warning 'resumo diario: profissional % ignorado: %', r.professional_id, sqlerrm;
    end;
  end loop;
  return v_n;
end $$;

-- preferência e resumo de hoje do próprio profissional
create or replace function public.followup_digest(p_clinic uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_prof uuid; c jsonb; v_pref public.followup_digest_prefs;
begin
  select pr.id into v_prof from public.professionals pr where pr.clinic_id = p_clinic and pr.profile_id = private.current_profile_id() and coalesce(pr.status, 'active') = 'active' limit 1;
  if v_prof is null or private.followup_scope(p_clinic) is null or private.followup_scope(p_clinic) = 'reception' then
    return jsonb_build_object('available', false);
  end if;
  select * into v_pref from public.followup_digest_prefs where professional_id = v_prof;
  if coalesce(v_pref.enabled, false) then c := private.followup_digest_counts(p_clinic, v_prof); end if;
  return jsonb_build_object('available', true, 'enabled', coalesce(v_pref.enabled, false), 'send_email', coalesce(v_pref.send_email, true),
    'email_enabled', coalesce((select s.email_enabled from public.clinic_comm_settings s where s.clinic_id = p_clinic), false), 'counts', c);
end $$;

create or replace function public.followup_digest_save(p_clinic uuid, p_enabled boolean, p_send_email boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare v_prof uuid;
begin
  select pr.id into v_prof from public.professionals pr where pr.clinic_id = p_clinic and pr.profile_id = private.current_profile_id() and coalesce(pr.status, 'active') = 'active' limit 1;
  if v_prof is null or coalesce(private.followup_scope(p_clinic), 'reception') = 'reception' then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  insert into public.followup_digest_prefs (professional_id, clinic_id, enabled, send_email) values (v_prof, p_clinic, coalesce(p_enabled, false), coalesce(p_send_email, true))
  on conflict (professional_id) do update set enabled = excluded.enabled, send_email = excluded.send_email, updated_at = now();
end $$;

revoke all on function private.followup_digest_counts(uuid, uuid), private.followup_digest_run() from public, anon, authenticated;
revoke all on function public.followup_digest(uuid), public.followup_digest_save(uuid, boolean, boolean) from public, anon;
grant execute on function public.followup_digest(uuid), public.followup_digest_save(uuid, boolean, boolean) to authenticated;

do $cron$
begin
  if to_regclass('cron.job') is not null then
    perform cron.schedule('c3428-digest', '0 10 * * *', 'select private.followup_digest_run();');   -- 7h de Brasília
  end if;
end $cron$;

insert into public.schema_migration_log (version, filename, description, session)
values ('20261224220000', '20261224220000_c3428_e9_resumo_diario.sql', 'Quadro #3428 E9 C21: resumo diario do profissional as 7h, desligado por padrao.', 'C3428-E9')
on conflict (version) do nothing;
