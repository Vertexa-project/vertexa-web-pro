# Vertexa · Especificação Mestre V2 — plano de entregas (Quadro #2114)

Fonte: `docs/escopo-v2/especificacao-v2.txt` (texto do PDF "Vertexa_Especificacao_Mestre_V2.pdf", 83 páginas, 29/11/2026).
Tipo de partida: sistema que já roda (web do profissional + app do paciente), com documento de evolução.
Onde roda (continua igual, do cliente): GitHub Vertexa-project, Supabase cdhjfyyuhmwrcuxqavib, Vercel (app.vertexa.app.br e paciente.vertexa.app.br).
Ordem: a do próprio documento (P0 antes de P1; fatia vertical importação → revisão → publicação primeiro).

## Entregas

| # | Entrega | Prioridade do documento | Depende de | Previsão (agente) |
|---|---|---|---|---|
| 1 | Importação de dieta confiável | P0 · IMP, BUG-01, BUG-02 | nada (PDFs originais da cliente só reforçam os testes) | 1 h 30 |
| 2 | Vertexa IA responde "Quem precisa de mim hoje?" igual ao painel Hoje | P0 · IA, BUG-03 | nada | 1 h 30 |
| 3 | Indicadores honestos: adesão até 100% + extras, cobertura, "sem registro", vigência de suplementos, VRI explicado | P0 · BUG-04 | regra do VRI (sigo a do documento) | 2 h |
| 4 | Relatório de evolução que prepara a consulta (dados certos: período, cobertura, PDF sem sobreposição, fotos em pares reais) | P0/P1 · BUG-05, REP | layout final vem do design (Ernani) | 2 h |
| 5 | Importação de treino (ABCD ligado à biblioteca) e de base de pacientes (planilha, duplicatas, desfazer lote) | P0/P1 · IMP, CRM | amostra da planilha/exportação real para validar | 2 h 30 |
| 6 | Secretária inteligente no Hoje: fila de exames, retornos e tarefas; tarefa por frase; exames parciais (3 de 5) | P1 · CARE | entregas 2 e 3 | 2 h 30 |
| 7 | Cronograma individual desde o cadastro (D0, D15, D30, D45, D60), pausa/alta e lembrete que some com a entrega do exame | P1 · CARE | entrega 6 | 2 h |
| 8 | Comunicação integrada: lembretes e mensagens pelo app e por e-mail, numa caixa só; WhatsApp entra quando o canal oficial chegar | P1 · MSG | chave de envio de e-mail; WhatsApp na Versão 2 (decisão de 17/11) | 1 h 30 |

Total previsto: cerca de 15 h de agente, com o agente revisor, sem contar espera de pessoas.
Entregas acima de 1 h 34 (9 em cada 10 de "Entrega" na Oficina) tocam web, app do paciente e banco ao mesmo tempo.

## Depois destas 8 (para a reunião de alinhamento)
P1 restante: editor/simulador nutricional com base TACO/TBCA, gerador de treino por IA, prontuário com modelos e retorno,
conciliação de medicamentos e aplicações, agenda com autoagendamento, financeiro (recebíveis, estorno, pacotes) e estoque.
P2: semana de treinamento, mapa muscular, mobilidade. P3: integrações (Memed, assinatura, wearables), social e gamificação.

## Decisões tomadas (padrão; a equipe pode trocar)
- Não trocar plataforma nem banco: tudo evolui no que já roda (Supabase + Vercel da cliente).
- Modelo do plano alimentar mantido: Opção 1 = a própria refeição, opções 2+ = alternativas (o app do paciente já mostra assim).
- Item com medida caseira sem peso ("1 porção") continua pedindo conferência; condição ("se tolerado", "conforme tolerância") não.
- VRI: seguir a regra do documento (cumprimento limitado a 100%, extras à parte, cobertura mínima para classificar).
- Layout final do relatório segue o design da equipe da Juliana; a entrega 4 cuida dos dados e da paginação.
