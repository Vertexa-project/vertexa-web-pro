-- Quadro #3016 (D204): a Cadeira adutora nova aparecia com ícone na Biblioteca, mas o app do paciente mostrava a animação
-- antiga empacotada no app (assets/exercises/Cadeira adutora.gif, material da cliente). Mesma animação vai para a biblioteca,
-- para web e app mostrarem igual. Músculo: glúteo/abdutores não servem; fica sem músculo primário (lista não tem adutores).
-- Reversão: update ... set media_webp = null, media_gif = null where id = 'adutores_cadeira-adutora'.
update public.exercise_library
   set media_webp = 'biblioteca-4x3/adutores_cadeira-adutora.webp',
       media_gif  = 'biblioteca-4x3/adutores_cadeira-adutora.gif'
 where id = 'adutores_cadeira-adutora';
insert into public.schema_migration_log (version, filename, description, session)
values ('20261214170000', '20261214170000_c3016_cadeira_adutora_animacao.sql',
  'Quadro #3016 D204: Cadeira adutora com a animação que o app já mostrava', 'C3016')
on conflict (version) do nothing;
insert into supabase_migrations.schema_migrations(version, name) values ('20261214170000','c3016_cadeira_adutora_animacao') on conflict do nothing;
