-- =====================================================================================
-- Quadro #2570 · Entrega 2 — Locais e serviços da Dra. Juliana Santiago (como estão na Doctoralia).
-- NÃO APLICADO. Rodar só depois da migração 20261210100000_c2570_e2_agenda.sql (precisa das colunas endereço/teleconsulta/marcação online da unidade).
-- Rodar no SQL do projeto como dono do banco (postgres), de uma vez só. Idempotente: pode rodar de novo; o que já existe (pelo nome) não é duplicado
-- nem sobrescrito, então uma edição feita depois na tela não se perde.
--
-- Cria na clínica "Dra Juliana Santiago":
--   Locais:   Telemedicina (teleconsulta, marcação online sim) · Consultório Júliana Santiago (Rua Jaír Martins Mil Homens 500, São José do Rio Preto, online sim)
--             · Edifício Vieiralves Business Center (Rua Salvador 120, Manaus, online não)
--   Serviços: Consulta Clínica Médica 60 min R$ 700 · Consulta Medicina Esportiva 60 min R$ 700 · Consulta de Retorno 60 min R$ 0
-- Os serviços nascem com duração de 60 min e SEM marcação pelo app (a autoagenda é desligada por padrão); quem atende é a dona da clínica, se ela tiver cadastro
-- de profissional ativo. Para o paciente marcar pelo app: Configurações › Agenda online.
-- Reversão: desativar o serviço no Financeiro › Cadastros e o local em Agenda › Locais (nada é apagado).
-- =====================================================================================
begin;

do $$
declare
  v_clinic uuid; v_n int; v_pro uuid; v_owner uuid; r record; v_svc uuid; v_made_units int := 0; v_made_svcs int := 0;
begin
  select count(*) into v_n from public.clinics where lower(btrim(name)) = 'dra juliana santiago';
  if v_n <> 1 then
    raise exception 'Esperava 1 clínica chamada "Dra Juliana Santiago" e achei % — nada foi criado.', v_n;
  end if;
  select id, owner_profile_id into v_clinic, v_owner from public.clinics where lower(btrim(name)) = 'dra juliana santiago';

  -- 1) Locais (unidades da clínica)
  for r in select * from (values
      ('Telemedicina', null::text, true, true),
      ('Consultório Júliana Santiago', 'Rua Jaír Martins Mil Homens 500, São José do Rio Preto', false, true),
      ('Edifício Vieiralves Business Center', 'Rua Salvador 120, Manaus', false, false)
    ) as t(name, address, is_tele, online) loop
    if not exists (select 1 from public.clinic_units u where u.clinic_id = v_clinic and lower(btrim(u.name)) = lower(btrim(r.name))) then
      insert into public.clinic_units (clinic_id, name, is_active, is_primary, address, is_telemedicine, online_booking)
      values (v_clinic, r.name, true, false, r.address, r.is_tele, r.online);
      v_made_units := v_made_units + 1;
    end if;
  end loop;

  -- 2) Serviços (preço em centavos) com 60 minutos
  select pr.id into v_pro from public.professionals pr
   where pr.clinic_id = v_clinic and pr.profile_id = v_owner and coalesce(pr.status, 'active') = 'active' limit 1;
  for r in select * from (values
      ('Consulta Clínica Médica', 70000),
      ('Consulta Medicina Esportiva', 70000),
      ('Consulta de Retorno', 0)
    ) as t(name, price_cents) loop
    select s.id into v_svc from public.fin_services s where s.clinic_id = v_clinic and lower(btrim(s.name)) = lower(btrim(r.name));
    if v_svc is null then
      insert into public.fin_services (clinic_id, name, category, default_price_cents) values (v_clinic, r.name, 'consulta', r.price_cents) returning id into v_svc;
      v_made_svcs := v_made_svcs + 1;
    elsif (select default_price_cents from public.fin_services where id = v_svc) <> r.price_cents then
      raise notice 'O serviço "%" já existe com outro preço; mantive o preço atual.', r.name;
    end if;
    insert into public.ag_services (service_id, clinic_id, duration_min, online_enabled) values (v_svc, v_clinic, 60, false) on conflict (service_id) do nothing;
    if v_pro is not null then
      insert into public.ag_service_professionals (service_id, professional_id, clinic_id) values (v_svc, v_pro, v_clinic) on conflict do nothing;
    end if;
  end loop;
  if v_pro is null then raise notice 'A dona da clínica não tem cadastro de profissional ativo: os serviços ficaram sem quem atende (defina em Configurações › Agenda online).'; end if;
  raise notice 'Clínica %: % local(is) novo(s), % serviço(s) novo(s).', v_clinic, v_made_units, v_made_svcs;
end $$;

-- conferência
select u.name as local, u.address as endereco, u.is_telemedicine as teleconsulta, u.online_booking as marcacao_online, u.is_active as ativo
  from public.clinic_units u join public.clinics c on c.id = u.clinic_id where lower(btrim(c.name)) = 'dra juliana santiago' order by u.is_primary desc, u.name;
select s.name as servico, a.duration_min as minutos, s.default_price_cents / 100.0 as reais, a.online_enabled as app
  from public.fin_services s join public.clinics c on c.id = s.clinic_id left join public.ag_services a on a.service_id = s.id
 where lower(btrim(c.name)) = 'dra juliana santiago' and s.name in ('Consulta Clínica Médica', 'Consulta Medicina Esportiva', 'Consulta de Retorno') order by s.name;

commit;
