-- Dados ANTIGOS, semeados antes da migração nova, para provar o preenchimento do telefone.
do $$ declare c uuid; o uuid; p uuid; i uuid; k text; begin
  insert into public.profiles (auth_user_id, full_name) values (gen_random_uuid(), 'Dono antigo') returning id into o;
  insert into public.clinics (name, owner_profile_id) values ('Antiga', o) returning id into c;
  foreach k in array array['importado','pedido','nao_verificado','removido'] loop
    insert into public.profiles (full_name, status) values (k, case when k = 'removido' then 'inactive' end) returning id into p;
    insert into public.patients (profile_id, clinic_id) values (p, c) returning id into i;
    if k in ('importado','removido') then insert into public.patient_import_origin values (i, c, '92 91111-0000', '92911110000', '52998224725'); end if;
    if k <> 'nao_verificado' then insert into public.ag_public_requests (clinic_id, patient_id, phone) values (c, i, '(92) 92222-0000');
    else insert into public.ag_public_requests (clinic_id, patient_id, phone, linked_existing, status) values (c, i, '92933330000', true, 'cadastrado'); end if;
  end loop;
end $$;
