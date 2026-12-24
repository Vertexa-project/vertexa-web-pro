-- Quadro #3428, E9: a mensagem mostrada já traz o link pronto; editar uma palavra não pode travar o envio nem o rascunho.
-- E os textos padrão deixam de afirmar "hoje" e "ontem", porque "Enviar agora" pode sair em outro dia.
create or replace function private.followup_relink(p_patient uuid, p_text text) returns text
language plpgsql volatile security definer set search_path = '' as $$
begin
  if p_text is null or position('https://' in p_text) = 0 then return p_text; end if;
  return replace(replace(replace(p_text, private.followup_link(p_patient, 'd15', 'email'), '{link}'),
    private.followup_link(p_patient, 'r0', 'app'), '{link}'), 'https://paciente.vertexa.app.br', '{link}');
end $$;
revoke all on function private.followup_relink(uuid, text) from public, anon, authenticated;

do $m$
declare d text; f text; a text := '  if char_length(v_sub) > 120 or char_length(v_body) > 500 then';
begin
  foreach f in array array['public.followup_save_draft(uuid,text,text,text)', 'public.followup_send_now(uuid,text,text)'] loop
    d := pg_get_functiondef(f::regprocedure);
    continue when position('followup_relink' in d) > 0; -- já aplicada
    if position(a in d) = 0 then raise exception '% mudou: revisar 20261224280000', f; end if;
    execute replace(d, a, '  v_body := private.followup_relink(p_patient, v_body);' || chr(10) || a);
  end loop;
  d := pg_get_functiondef('private.followup_defaults()'::regprocedure);
  if position('Ficou uma marcação em aberto' in d) > 0 then return; end if;
  if position('Hoje é a data prevista do seu retorno na {clinica}.' in d) = 0 or position('uma marcação de ontem em aberto' in d) = 0 then raise exception 'followup_defaults mudou: revisar 20261224280000'; end if;
  d := replace(d, '''Dia do seu retorno''', '''Seu retorno''');
  d := replace(d, 'Hoje é a data prevista do seu retorno na {clinica}.', 'Seu retorno na {clinica} está previsto para {data}.');
  execute replace(d, 'uma marcação de ontem em aberto', 'uma marcação em aberto');
end $m$;
