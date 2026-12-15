-- Quadro #3016: GIFs que a equipe da Dra. Juliana mandou em 15/12 (gifs-exercicios-vertexa.zip, 11 GIFs 4:3, 4 fases).
-- 5 exercícios novos do #3016 e 2 de mobilidade/equilíbrio ganham animação; 3 do #2777 marcados para atenção trocam pela versão nova
-- (caminho .v2: o bucket guarda em cache por 1 ano). Do Smith vieram 2 versões: entrou a 'quatro posições' (barra desce no peito).
-- Reversão: os valores de antes estão em cada comentário 'antes:'.
-- antes: costas_puxada-articulada gif=None webp=None
update public.exercise_library set media_gif = 'biblioteca-4x3/costas_puxada-articulada.gif', media_webp = 'biblioteca-4x3/costas_puxada-articulada.webp' where id = 'costas_puxada-articulada';
-- antes: costas_puxada-unilateral-na-polia gif=None webp=None
update public.exercise_library set media_gif = 'biblioteca-4x3/costas_puxada-unilateral-na-polia.gif', media_webp = 'biblioteca-4x3/costas_puxada-unilateral-na-polia.webp' where id = 'costas_puxada-unilateral-na-polia';
-- antes: costas_remada-baixa-pegada-aberta gif=None webp=None
update public.exercise_library set media_gif = 'biblioteca-4x3/costas_remada-baixa-pegada-aberta.gif', media_webp = 'biblioteca-4x3/costas_remada-baixa-pegada-aberta.webp' where id = 'costas_remada-baixa-pegada-aberta';
-- antes: mobilidade_circulos-ombro gif=None webp=None
update public.exercise_library set media_gif = 'biblioteca-4x3/mobilidade_circulos-ombro.gif', media_webp = 'biblioteca-4x3/mobilidade_circulos-ombro.webp' where id = 'mobilidade_circulos-ombro';
-- antes: equilibrio_caminhada-calcanhar-ponta gif=None webp=None
update public.exercise_library set media_gif = 'biblioteca-4x3/equilibrio_caminhada-calcanhar-ponta.gif', media_webp = 'biblioteca-4x3/equilibrio_caminhada-calcanhar-ponta.webp' where id = 'equilibrio_caminhada-calcanhar-ponta';
-- antes: ombro_elevacao-frontal-na-polia gif=None webp=None
update public.exercise_library set media_gif = 'biblioteca-4x3/ombro_elevacao-frontal-na-polia.gif', media_webp = 'biblioteca-4x3/ombro_elevacao-frontal-na-polia.webp' where id = 'ombro_elevacao-frontal-na-polia';
-- antes: ombro_elevacao-lateral-na-maquina gif=None webp=None
update public.exercise_library set media_gif = 'biblioteca-4x3/ombro_elevacao-lateral-na-maquina.gif', media_webp = 'biblioteca-4x3/ombro_elevacao-lateral-na-maquina.webp' where id = 'ombro_elevacao-lateral-na-maquina';
-- antes: peito_supino-inclinado-com-halteres gif=biblioteca-4x3/peito_supino-inclinado-com-halteres.gif webp=biblioteca-4x3/peito_supino-inclinado-com-halteres.webp
update public.exercise_library set media_gif = 'biblioteca-4x3/peito_supino-inclinado-com-halteres.v2.gif', media_webp = 'biblioteca-4x3/peito_supino-inclinado-com-halteres.v2.webp' where id = 'peito_supino-inclinado-com-halteres';
-- antes: peito_supino-inclinado-no-smith gif=biblioteca-4x3/peito_supino-inclinado-no-smith.gif webp=biblioteca-4x3/peito_supino-inclinado-no-smith.webp
update public.exercise_library set media_gif = 'biblioteca-4x3/peito_supino-inclinado-no-smith.v2.gif', media_webp = 'biblioteca-4x3/peito_supino-inclinado-no-smith.v2.webp' where id = 'peito_supino-inclinado-no-smith';
-- antes: costas_encolhimento-com-halteres gif=biblioteca-4x3/costas_encolhimento-com-halteres.gif webp=biblioteca-4x3/costas_encolhimento-com-halteres.webp
update public.exercise_library set media_gif = 'biblioteca-4x3/costas_encolhimento-com-halteres.v2.gif', media_webp = 'biblioteca-4x3/costas_encolhimento-com-halteres.v2.webp' where id = 'costas_encolhimento-com-halteres';
insert into public.schema_migration_log (version, filename, description, session)
values ('20261215130000', '20261215130000_c3016_gifs_da_equipe.sql',
  'Quadro #3016: 10 GIFs mandados pela equipe da cliente em 15/12', 'C3016')
on conflict (version) do nothing;
insert into supabase_migrations.schema_migrations(version, name) values ('20261215130000','c3016_gifs_da_equipe') on conflict do nothing;
