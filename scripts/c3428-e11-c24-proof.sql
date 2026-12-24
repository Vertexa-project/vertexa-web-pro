-- Prova da 20261224250000: roda no banco com pb_get, clínica e ag_msg_settings, dentro de transação, sempre com rollback.
do $$
declare c uuid := '0772a4aa-bf03-482b-8512-ea6557f06a04'; v_slug text; j jsonb; n int;
begin
  insert into public.ag_msg_settings (clinic_id, review_url) values (c, 'https://g.page/r/x/review') on conflict (clinic_id) do update set review_url = excluded.review_url;
  select public_slug into v_slug from public.ag_settings where clinic_id = c;
  if v_slug is null then raise exception 'FALHA: clínica de teste sem endereço'; end if;
  update public.ag_settings set public_booking_enabled = false where clinic_id = c;
  j := public.pb_get(v_slug);
  if (j ->> 'available')::boolean or j ? 'clinic' or j ? 'review_url' or j ? 'professionals' then raise exception 'FALHA: página desligada entrega dado %', j; end if;
  update public.ag_settings set public_booking_enabled = true where clinic_id = c;
  j := public.pb_get(v_slug);
  if not (j ->> 'available')::boolean or j #>> '{clinic,name}' is null or not (j -> 'clinic' ? 'logo_path') or not (j -> 'clinic' ? 'color') then raise exception 'FALHA: marca ausente %', j; end if;
  if j ->> 'review_url' is distinct from 'https://g.page/r/x/review' then raise exception 'FALHA: avaliação'; end if;
  if not (j ? 'units' and j ? 'services' and j ? 'rules' and j ? 'notice') then raise exception 'FALHA: perdeu campo antigo'; end if;
  if jsonb_typeof(j -> 'professionals') <> 'array' then raise exception 'FALHA: profissionais'; end if;
  select count(*) into n from jsonb_array_elements(j -> 'professionals') p, jsonb_object_keys(p) k where k not in ('name','type','registry');
  if n > 0 then raise exception 'FALHA: dado a mais do profissional'; end if;
  if j::text ~* '@|profile_id|professional_id' then raise exception 'FALHA: e-mail ou id na resposta pública'; end if;
  if has_function_privilege('anon', 'private.pb_brand(uuid)', 'execute') then raise exception 'FALHA: pb_brand aberta'; end if;
  if not has_function_privilege('anon', 'public.pb_get(text)', 'execute') then raise exception 'FALHA: pb_get fechada'; end if;
  raise notice 'C24 OK: % profissionais', jsonb_array_length(j -> 'professionals');
end $$;
