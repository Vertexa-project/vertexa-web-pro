# WhatsApp (API oficial da Meta) — caixa + CRM do primeiro atendimento (Quadro #2577)

Dentro do Vertexa: **Relacionamento › WhatsApp** (caixa, conversa, quadro por etapas) e **Configurações › WhatsApp** (tutorial + conexão).

## Quem vê o quê
- **Plano**: só o plano de maior `sort_order` ativo em `private.billing_plans` (hoje `apex`), pelo contrato ativo da clínica
  (`private.billing_commercial_contracts`). Liberação manual (clínica de teste/cortesia): `private.wa_crm_grants`, escrita só por
  `public.platform_set_whatsapp_crm_grant(clinic, true, 'motivo')` (admin da plataforma). Clínica fora do plano: tela com aviso de upgrade, o
  banco recusa tudo com `WA_PLAN_REQUIRED` e o webhook descarta (`no_plan`).
- **Papel**: admin da clínica, Gestor e Recepção atendem; só o admin configura. Financeiro, Estoque e clínico sem esses papéis não veem a aba e o banco recusa (`WA_FORBIDDEN`).
- A migração libera a clínica de nome «Clínica QA» / «Clínica Teste Hefesto» (se existir). Conferir depois de aplicar:
  `select c.name, g.reason from private.wa_crm_grants g join public.clinics c on c.id = g.clinic_id;` — se faltar, rodar `platform_set_whatsapp_crm_grant` pela plataforma.

## Publicar (nada disso foi feito pelo cartão 2577)
1. Migração `supabase/migrations/20261210120000_c2577_whatsapp_crm.sql` (idempotente). Depois, executar a prova num banco com a migração:
   `psql "$DB" -v ON_ERROR_STOP=1 -At -f scripts/c2577-proof.sql` (begin/rollback; cria clínicas e usuários de teste dentro da transação e desfaz).
2. Funções (config.toml já declara): `supabase functions deploy whatsapp-webhook` (**verify_jwt=false**) e `supabase functions deploy whatsapp-admin` (**verify_jwt=true**).
   Não há secret novo: a Graph API usa o token de cada clínica, guardado em `private.wa_secrets`.
3. Teste de fechado: `GET …/functions/v1/whatsapp-webhook?hub.mode=subscribe&hub.verify_token=errado&hub.challenge=1` → **403**; POST sem nenhum App Secret gravado → **503**.

## Segredos
App Secret, token e Verify Token ficam em `private.wa_secrets` (RLS ligada, nenhum grant ao navegador). A tela só recebe os 4 últimos.
Gravação por RPC só do admin da clínica (`wa_save_connection`); a leitura dos segredos é só do `service_role` (`wa_server_secrets`).

## Caminho de uma mensagem
Meta → `whatsapp-webhook`: confere o Verify Token (GET) ou `X-Hub-Signature-256` com o App Secret da clínica dona do `phone_number_id`
(número desconhecido: 200 e descartado; clínica sem segredo: 503; assinatura errada: 401) → `wa_ingest_inbound` (dedupe por wamid na PK,
lead por telefone-chave, mensagem, prévia e não lidas numa transação) → 200. Mídia: baixada depois da resposta para o bucket privado `wa-media`; a tela abre por link assinado de 5 min.
Recibos: `wa_apply_status` guarda por wamid (sent < delivered < read; failed só se ainda não entregue) e aplica à mensagem, mesmo se chegarem antes do wamid do envio.

## Envio
Tela → `whatsapp-admin` (`send`) → `wa_send_prepare` (como o usuário: papel + plano + janela de 24 h; texto > 4096 vira peças; `request_id` idempotente) →
despacho: só quem consegue `pending→sending` chama a Meta; ambíguo (rede/5xx/sem wamid) vira `uncertain` e **nunca** é reenviado sozinho; recusa definitiva vira `failed` (botão «Tentar de novo»).
Fora da janela: só modelo aprovado da WABA (listado ao vivo na Meta, com variáveis).

## Provas locais (Postgres descartável, sem produção)
- `scripts/c2577-sql-proof.sh` — stubs + migração (aplicada duas vezes) + `scripts/c2577-proof.sql`.
- `scripts/c2577-mutation.sh` — 8 mutantes da migração, todos precisam derrubar a prova.
- `scripts/c2577-simulate-local.sh` — handler real do webhook + banco real, POST assinado com App Secret de teste.
- Contra um webhook publicado: `deno run --allow-net --allow-env scripts/c2577-simulate-inbound.ts --url … --phone-number-id … --app-secret …` (telefone de teste só com DDD 00).
- `npx vitest run supabase/functions/_shared/whatsapp src/pages/WhatsApp* src/lib/domain/whatsapp.test.ts src/lib/api/whatsapp.test.ts`.

## Fora desta entrega
Resposta por IA, mensagens de mídia enviadas pela clínica, modelos com mídia/botões, cadastro de telefone no paciente, agendamento automático (a etapa «Agendou» é manual), tempo real por SSE (hoje atualiza a cada 5–8 s).
