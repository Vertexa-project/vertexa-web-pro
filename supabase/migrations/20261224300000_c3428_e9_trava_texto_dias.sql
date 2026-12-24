-- Quadro #3428, E9 (D319): trava de dado de saúde e de endereço mais completa; dias vazios não viram 0;
-- texto padrão não afirma "ainda não foi marcado" a quem tem retorno; agenda acha o paciente pelo código (Recepção).
create or replace function private.followup_check_text(p_text text) returns void language plpgsql immutable set search_path = '' as $$
declare m text[]; v text;
begin
  for m in select regexp_matches(coalesce(p_text, ''), '\{([^{}]*)\}', 'g') loop
    if not (m[1] = any (array['nome', 'data', 'clinica', 'link'])) then raise exception 'INVALID_VARIABLE' using errcode = '22023', detail = m[1]; end if;
  end loop;
  v := translate(lower(regexp_replace(coalesce(p_text, ''), '\{[^{}]*\}', ' ', 'g')), 'áàâãäéèêëíìîïóòôõöúùûüç', 'aaaaaeeeeiiiiooooouuuuc');
  -- endereço com ou sem http: qualquer "nome.xx/..." e as terminações comuns ("nome.com.br")
  if v ~ '(://|https?:|www\.)' or v ~ '\m[a-z0-9-]+\.[a-z]{2,}/\S'
     or v ~ '\m[a-z0-9-]{2,}\.(com|net|org|br|app|io|ly|gl|co|info|link|site|online|store|shop|dev|page|bio|xyz|gov|edu|club|live|digital|med|blog|tech|click|top)\M' then
    raise exception 'LINK_NOT_ALLOWED' using errcode = '22023';
  end if;
  if v ~ '\m(cid|diagnostic\w*|hipotese\w*|resultado\w*|laudo\w*|dose|doses|dosagem|dosagens|posologia|mg|mcg|ml|medicament\w*|medicac\w*|remedio\w*|injec\w*|injet\w*|comprimido\w*|capsula\w*|ampola\w*)\M'
     or v ~ '\m(hemograma\w*|hemoglobina|glicemi\w*|glicose|glicad\w*|colesterol|triglicer\w*|hdl|ldl|tsh|creatinina|ferritina|vitamina\w*|cortisol|testosterona|estradiol|progesterona|insulin\w*|psa|imc|hormon\w*)\M'
     or v ~ '\m(diabet\w*|hipertens\w*|hipotens\w*|pressao (alta|baixa|arterial)|obes\w*|sobrepeso|anemi\w*|cancer\w*|tumor\w*|nodulo\w*|cisto\w*|hepatit\w*|esteatose|tireoid\w*|hipotireoid\w*|hipertireoid\w*|cardiopat\w*|arritmi\w*|infart\w*|avc|trombos\w*|depress\w*|ansiedade|bipolar|hiv|sifilis|gravidez|gravida\w*|gestante\w*|gestac\w*|aborto|menopausa|doenca\w*|sintoma\w*|infecc\w*|alergi\w*|asma|hemorroid\w*|cirurgi\w*)\M'
     or v ~ '\m(ozempic|wegovy|mounjaro|saxenda|rybelsus|puran|metformina|levotiroxina|sibutramina|sertralina|dipirona|antibiotic\w*|anticoncepcion\w*|\w{2,}(glutida|patida|statina|sartana|prazol|cilina|micina|oxetina|olol))\M'
     -- valor de exame ou medida: "82 kg", "12 por 8", "deu 180"
     or v ~ '\d\s*(kg|g|ui|mmhg|bpm|kcal|cm)\M' or v ~ '\m\d{1,3}\s*(x|por)\s*\d{1,3}\M' or v ~ '\m(deu|subiu|baixou|caiu|pesou|peso)\M.{0,15}\d' then
    raise exception 'CLINICAL_TERM' using errcode = '22023';
  end if;
end $$;

-- a caixa mostra link e nome da clínica prontos: voltam a ser marcador antes da conferência (nome da clínica não é dado de saúde do paciente)
create or replace function private.followup_relink(p_patient uuid, p_text text) returns text
language plpgsql volatile security definer set search_path = '' as $$
declare v text := p_text; v_name text;
begin
  if v is null then return null; end if;
  if position('https://' in v) > 0 then
    v := replace(replace(replace(v, private.followup_link(p_patient, 'd15', 'email'), '{link}'), private.followup_link(p_patient, 'r0', 'app'), '{link}'), 'https://paciente.vertexa.app.br', '{link}');
  end if;
  select btrim(c.name) into v_name from public.patients p join public.clinics c on c.id = p.clinic_id where p.id = p_patient;
  if char_length(v_name) >= 4 then v := replace(v, v_name, '{clinica}'); end if;
  return v;
end $$;
revoke all on function private.followup_relink(uuid, text) from public, anon, authenticated;

create or replace function private.followup_has_return(p_patient uuid, p_clinic uuid, p_today date) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select x.next_appt_at is not null or x.return_on > p_today from private.followup_calc(p_clinic, p_today, p_patient) x), false)
$$;
revoke all on function private.followup_has_return(uuid, uuid, date) from public, anon, authenticated;

do $m$
declare d text; f text;
  a text := '  v_body := private.followup_relink(p_patient, v_body);';
  k text := '  select * into k from private.followup_step_cfg(v_clinic) c where c.step_key = coalesce(n.step_key, ''r15'');';
  z text := '      v_days := coalesce((it ->> ''days'')::int, d.days);';
  r text := 'if v_days not between 0 and 365 then';
begin
  foreach f in array array['public.followup_save_draft(uuid,text,text,text)', 'public.followup_send_now(uuid,text,text)'] loop
    d := pg_get_functiondef(f::regprocedure);
    continue when position('v_sub := private.followup_relink' in d) > 0;
    if position(a in d) = 0 then raise exception '% mudou: revisar 20261224300000', f; end if;
    execute replace(d, a, a || ' v_sub := private.followup_relink(p_patient, v_sub);');
  end loop;
  foreach f in array array['public.followup_rules_detail(uuid)', 'public.followup_send_now(uuid,text,text)'] loop
    d := pg_get_functiondef(f::regprocedure);
    continue when position('followup_has_return' in d) > 0;
    if position(k in d) = 0 then raise exception '% mudou: revisar 20261224300000', f; end if;
    execute replace(d, k, k || $t$
  -- sem passo previsto e com retorno pela frente: não dizer que falta marcar
  if n.step_key is null and private.followup_has_return(p_patient, v_clinic, v_today) then
    k.subject := 'Recado da clínica'; k.body := 'Olá, {nome}! Aqui é da {clinica}. Se precisar de um horário, é por aqui: {link}';
  end if;$t$);
  end loop;
  d := pg_get_functiondef('public.followup_config_save(uuid,boolean,jsonb)'::regprocedure);
  if position('dias vazios' in d) = 0 then
    if position(z in d) = 0 or position(r in d) = 0 then raise exception 'followup_config_save mudou: revisar 20261224300000'; end if;
    d := replace(d, z, $t$      -- dias vazios não viram 0 nem o padrão; 0 só no dia do retorno
      if it ? 'days' and coalesce(it ->> 'days', '') !~ '^[0-9]{1,3}$' then raise exception 'INVALID_DAYS' using errcode = '22023'; end if;
$t$ || z);
    execute replace(d, r, 'if v_days not between (case when d.step_key = ''r0'' then 0 else 1 end) and 365 then');
  end if;
end $m$;

-- a busca da agenda também acha pelo código do paciente (Agendar vindo do Acompanhamento e do WhatsApp); mesma regra de acesso
create or replace function public.ag_search_patients(p_clinic uuid, p_query text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_q text := translate(lower(btrim(coalesce(p_query, ''))), 'áàâãäéêëíïóôõöúüç', 'aaaaaeeeiioooouuc'); v_digits text; v_id uuid;
begin
  if not private.ag_can_schedule(p_clinic) then raise exception 'forbidden' using errcode = '42501'; end if;
  if char_length(v_q) < 2 then return '[]'::jsonb; end if;
  if v_q ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then v_id := v_q::uuid; end if;
  v_digits := case when v_q ~ '^[0-9\s()+.-]+$' then regexp_replace(v_q, '\D', '', 'g') else '' end;
  return coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'name', x.full_name, 'phone', x.phone) order by x.full_name)
    from (select m.id, m.full_name, m.phone
            from (select pt.id, pr.full_name, pt.phone
                    from public.patients pt join public.profiles pr on pr.id = pt.profile_id
                   where pt.clinic_id = p_clinic and coalesce(pr.status, '') <> 'inactive'
                     and case when v_id is not null then pt.id = v_id
                              when char_length(v_digits) >= 4 then coalesce(pt.phone_key, '') like '%' || v_digits || '%'
                              else (select bool_and(strpos(translate(lower(pr.full_name), 'áàâãäéêëíïóôõöúüç', 'aaaaaeeeiioooouuc'), w) > 0)
                                      from regexp_split_to_table(v_q, '\s+') w) end
                  offset 0) m
           where private.secretary_can_see_patient(m.id)
           order by m.full_name limit 8) x), '[]'::jsonb);
end $$;
