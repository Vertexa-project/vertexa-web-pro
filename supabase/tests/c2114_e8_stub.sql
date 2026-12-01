-- Stub MÍNIMO para a prova SQL da Entrega 8 (Quadro #2114) num Postgres LOCAL descartável. NÃO vai para produção.
-- profiles.email (existe no banco real), role service_role (Supabase), chat_channels/chat_messages (simplificadas; sender_role é enum no banco real) e um paciente SEM conta no app.
do $$ begin if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin; end if; end $$;
grant usage on schema public to service_role;
alter table public.profiles add column email text;
update public.profiles set email = 'mariana@exemplo.test' where id = '00000000-0000-0000-0000-0000000000c1';
update public.profiles set email = 'zelia@exemplo.test' where id = '00000000-0000-0000-0000-0000000000c3';
-- Paulo (c2) fica SEM e-mail de propósito.
create type public.user_role as enum ('patient','professional','admin');
create table public.chat_channels (id uuid primary key default gen_random_uuid(), patient_id uuid unique references public.patients(id) on delete cascade);
create table public.chat_messages (id uuid primary key default gen_random_uuid(), channel_id uuid references public.chat_channels(id) on delete cascade,
  sender_profile_id uuid references public.profiles(id), sender_role public.user_role not null, body text not null, created_at timestamptz default now());
insert into public.patients (id, profile_id, clinic_id) values ('00000000-0000-0000-0000-0000000000f4', null, '00000000-0000-0000-0000-00000000ca01');
