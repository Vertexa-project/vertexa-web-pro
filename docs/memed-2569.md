# Memed dentro do Vertexa (Quadro #2569) — como ligar

Estado: homologação da Memed (chaves públicas da documentação). Nada publicado, nenhuma migration aplicada, nenhum secret gravado.

## Peças
- `supabase/migrations/20261217130000_c2569_memed.sql` (nova, idempotente): `doc_provider_ready` passa a aceitar `memed`; tabela `professional_memed_profile` (CPF, nascimento, UF do conselho); RPCs `memed_profile_get/save`, `memed_prescriber_context`, `memed_invalidate_prescription`; bucket privado `memed-prescriptions`.
- Edge function `memed-prescriber` (`verify_jwt = true`): ações `token`, `register`, `delete`, `pdf`. Regra em `supabase/functions/_shared/memed/`.
- Front: `MemedPrescribeButton` (no lugar de «Novo documento» quando a clínica está em `memed`), `src/lib/memed/loader.ts` (script único), «Abrir PDF da Memed» no documento.
- Provas: `scripts/c2569-sql-proof.sh` (Postgres local), `npx vitest run supabase/functions/_shared/memed src/lib/memed src/components/documents`, `scripts/c2569-memed-homologacao.mjs` (Memed real, prescritor fictício).

## Ligar (homologação)
1. Aplicar a migration no banco (fora deste cartão).
2. Secrets da função: `MEMED_API_KEY`, `MEMED_SECRET_KEY`, `MEMED_ENV=homologacao` (vazio = homologação). Opcionais: `MEMED_CNES` (CNES da clínica; a Memed exige em novos onboardings), `MEMED_ALLOWED_BOARDS` (ex.: `CRM` ou `CRM,CRN`; vazio = qualquer conselho que a Memed reconheça).
3. Publicar a função `memed-prescriber` (com `verify_jwt`).
4. Ligar na clínica: `select public.doc_set_provider('<clinic_id>', 'memed', 'motivo')` (Owner/Admin). Voltar ao demo: `... 'demo'`.
5. Cada profissional informa CPF, nascimento e UF do conselho na primeira vez (a própria tela pede) e precisa de registro em «Seus dados nos documentos».
Produção: `MEMED_ENV=producao` + chaves de produção (só depois da autorização da Memed).
