-- Quadro #2695 (D181, achado do revisor): "Encolhimento com halteres" e "Remada alta com barra" apareciam no Trocar de puxadas
-- (padrão puxar_vertical). Remada alta é elevação do ombro (abdução); encolhimento não tem troca equivalente na biblioteca.
-- Reversão: update public.exercise_library set swap_pattern = 'puxar_vertical' where name in ('Encolhimento com halteres','Remada alta com barra');
update public.exercise_library set swap_pattern = 'abducao_ombro' where name = 'Remada alta com barra' and swap_pattern = 'puxar_vertical';
update public.exercise_library set swap_pattern = null where name = 'Encolhimento com halteres' and swap_pattern = 'puxar_vertical';
