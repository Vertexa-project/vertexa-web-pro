-- Quadro #3017 · Entrega 4: aba «Novidades» do app do paciente. A clínica publica avisos pelo painel; o paciente lê só os da PRÓPRIA clínica.
-- ADITIVA: só cria tabela, função e policies novas. Nada existente muda.
--
-- Quem escreve (padrão do projeto, o mesmo do mural): private.mural_staff(clínica) = admin/dono, gestor e profissional clínico ATIVO da clínica.
-- Recepção, Financeiro e Estoque (papéis sozinhos) NÃO publicam: é a mesma regra de Moderação do mural e de «Expedições» no painel.
-- Quem lê: a equipe acima lê tudo da clínica (inclusive arquivados e agendados); o paciente lê só publicados, não arquivados e da clínica dele.
--
-- ROLLBACK (comentado; só rodar se nada do app/painel depender):
--   drop table if exists public.clinic_announcements;
--   drop function if exists private.announcement_patient_clinic();
--   drop function if exists private.tg_clinic_announcements_guard();
--   delete from public.schema_migration_log where version = '20261215160000';

create or replace function private.announcement_patient_clinic() returns uuid language sql stable security definer set search_path = '' as $$
  select pt.clinic_id from public.patients pt where pt.id = private.current_patient_id()
$$;
revoke all on function private.announcement_patient_clinic() from public, anon;
grant execute on function private.announcement_patient_clinic() to authenticated;

create table if not exists public.clinic_announcements (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  title text not null,
  body text not null,
  pinned boolean not null default false,
  published_at timestamptz not null default now(),
  author_profile_id uuid references public.profiles(id) on delete set null,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint clinic_announcements_title_chk check (char_length(btrim(title)) between 1 and 120),
  constraint clinic_announcements_body_chk check (char_length(btrim(body)) between 1 and 2000)
);
comment on table public.clinic_announcements is 'Quadro #3017 E4: avisos da clínica na aba Novidades do app do paciente. Arquivar = archived_at (não há delete pela API).';

-- Lista do app e do painel: da clínica, mais novos primeiro (fixados vêm antes na própria consulta).
create index if not exists clinic_announcements_clinic_published_idx on public.clinic_announcements (clinic_id, published_at desc);

-- Autor e carimbos vêm do servidor; clínica e autor não mudam depois de criados.
create or replace function private.tg_clinic_announcements_guard() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.author_profile_id := private.current_profile_id();
    new.created_at := now();
    new.updated_at := now();
    new.title := btrim(new.title);
    new.body := btrim(new.body);
  else
    if new.clinic_id is distinct from old.clinic_id then raise exception 'announcement clinic cannot change' using errcode = '42501', hint = 'CLINIC_LOCKED'; end if;
    new.author_profile_id := old.author_profile_id;
    new.created_at := old.created_at;
    new.updated_at := now();
    new.title := btrim(new.title);
    new.body := btrim(new.body);
  end if;
  return new;
end $$;
revoke all on function private.tg_clinic_announcements_guard() from public, anon, authenticated;
drop trigger if exists clinic_announcements_guard on public.clinic_announcements;
create trigger clinic_announcements_guard before insert or update on public.clinic_announcements for each row execute function private.tg_clinic_announcements_guard();

alter table public.clinic_announcements enable row level security;
revoke all on public.clinic_announcements from anon, authenticated;
grant select on public.clinic_announcements to authenticated;
grant insert (clinic_id, title, body, pinned, published_at) on public.clinic_announcements to authenticated;
grant update (title, body, pinned, published_at, archived_at) on public.clinic_announcements to authenticated;

drop policy if exists clinic_announcements_staff_select on public.clinic_announcements;
create policy clinic_announcements_staff_select on public.clinic_announcements for select to authenticated using (private.mural_staff(clinic_id));
drop policy if exists clinic_announcements_patient_select on public.clinic_announcements;
create policy clinic_announcements_patient_select on public.clinic_announcements for select to authenticated using (
  clinic_id = (select private.announcement_patient_clinic()) and archived_at is null and published_at <= now() and private.clinic_is_operational(clinic_id));
drop policy if exists clinic_announcements_staff_insert on public.clinic_announcements;
create policy clinic_announcements_staff_insert on public.clinic_announcements for insert to authenticated with check (private.mural_staff(clinic_id));
drop policy if exists clinic_announcements_staff_update on public.clinic_announcements;
create policy clinic_announcements_staff_update on public.clinic_announcements for update to authenticated using (private.mural_staff(clinic_id)) with check (private.mural_staff(clinic_id));

insert into public.schema_migration_log (version, filename, description, session)
values ('20261215160000','20261215160000_c3017_e4_novidades_do_app.sql','C3017-E4: avisos da clínica para a aba Novidades do app (clinic_announcements), RLS por clínica; equipe clínica/gestão escreve, paciente lê só publicados da própria clínica.','C3017-E4');
