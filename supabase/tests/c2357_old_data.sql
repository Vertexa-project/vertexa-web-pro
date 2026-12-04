-- Dados ANTIGOS (antes da migration 20261204180000): 8 keys do perfil e 8 da comunidade, gravados com as regras de hoje. Só local.
insert into public.profiles (id, auth_user_id, full_name, status, avatar_kind, avatar_key, avatar_bg)
select ('00000000-0000-0000-0000-00000000b0' || lpad(i::text, 2, '0'))::uuid, gen_random_uuid(), 'Antigo ' || k, 'active', 'avatar', k, '#E6F6EE'
from unnest(array['raposa','tigre','panda','coruja','coala','leao','pinguim','sapo']) with ordinality as t(k, i);
insert into public.patients (id, profile_id, clinic_id)
select ('00000000-0000-0000-0000-00000000c0' || lpad(i::text, 2, '0'))::uuid, ('00000000-0000-0000-0000-00000000b0' || lpad(i::text, 2, '0'))::uuid, '0772a4aa-bf03-482b-8512-ea6557f06a04'
from generate_series(1, 8) i;
insert into public.community_profiles (patient_id, community_id, avatar_key)
select ('00000000-0000-0000-0000-00000000c0' || lpad(i::text, 2, '0'))::uuid, null, (array['tigre','urso','lobo','aguia','raposa','coruja','leao','capivara'])[i]
from generate_series(1, 8) i;
