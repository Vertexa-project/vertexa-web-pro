import { DAY_WORDS } from "./agendaPeriod.ts";
import type { Intent } from "./types.ts";

const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

/** Intenção do pedido. Ordem importa: o que a IA NÃO faz (pagar, diagnosticar) vem antes. */
export function detectIntent(message: string): Intent {
  const n = norm(message);
  if (/marc\w* .*pag|pagou|deu baixa|baixa.*(pagamento|titulo)|movimenta\w* caixa|lanca\w* (pagamento|venda)/.test(n)) return "pagamento";
  if (/diagnost|prescrev|prescri|receit\w* (um|uma|de)|qual (remedio|medicamento)|dose de|doenca (do|da)/.test(n)) return "diagnostico";
  if (/financ|faturamento|receita do mes|atras\w* (de )?pagament|inadimpl|mensalidade|quanto (recebi|faturei)|cobranc|\bmes\b/.test(n)) return "financeiro";
  if (/monta\w* .*(treino|dieta)|criar? .*(treino|dieta)|gera\w* .*(treino|dieta)|plano alimentar/.test(n)) return "treino";
  // "Faz uma mensagem cobrando quem está sem registrar" é pedido de texto, não de lista (achado D277).
  if (!/^\W*(quem|quais|qual|pra quem|para quem)\b/.test(n) &&
    /(^|\s)(rascunh|escrev|redig|faz|faca|cri[ae]|mont[ae]|prepar[ae]|ger[ae]|mand[ae]|envi[ae]|quero|preciso)\w*\b.{0,40}\b(mensage|lembrete|recado|texto|aviso)|^\W*(mensagem|lembrete|rascunho|recado)\b/.test(n)) return "rascunho_mensagem";
  if (/sem registr|parad[oa]|sumid|nao registr/.test(n)) return "sem_registrar";
  if (/quem (eu )?(devo )?(ligar|chamar|precisa)|quem devo|meu dia|prioridade|foco|ligar hoje|preparar meu dia|precisa\w* de mim|precisa\w* de (atencao|cuidado|acompanhamento)|(pacientes?|quem) (esta|estao|ficou|ficaram) em (atencao|risco)|pacientes? em (atencao|risco)|quem (eu )?(preciso|tenho que|tenho de) (ver|acompanhar|atender|olhar|chamar|ligar)|quem acompanhar|quem (esta|estao) precisando/.test(n)) return "quem_hoje";
  if (/agenda|compromisso|consultas? de hoje|marcad[oa]s? hoje|remarc/.test(n)) return "agenda_hoje";
  // "Tenho consulta amanhã?", "Quem vem na sexta?": é a agenda daquele dia (D293).
  if ((DAY_WORDS.test(n) || /\btenho (alguma |algum )?(consulta|atendimento)|consultas? marcad/.test(n)) && /\b(consultas?|atendimentos?|atendo|quem vem|horarios?)\b/.test(n) && !/retorno|resum|prepar|mensagem|lembrete|rascunh|escrev|respond|avis/.test(n)) return "agenda_hoje";
  // "O que tenho na sexta?", "Como está minha semana?" (D296). O que há para fazer é outra pergunta.
  if (DAY_WORDS.test(n) && /\bo que (eu )?(tenho|tem|tive|teve)\b|\btenho (algo|alguma coisa|alguem|algum paciente|pacientes?)\b|\bcomo (esta|vai ser|ficou|foi) (a )?(minha|meu)\b/.test(n) && !/fazer|resolver|pendent|pendenc|registr|retorno|resum|prepar|mensagem|lembrete|rascunh|escrev|respond|avis|exame|treino|dieta|peso/.test(n)) return "agenda_hoje";
  if (/retorno|resum|prepar/.test(n)) return "resumo_retorno";
  if (/mensagem|lembrete|rascunh|escrev|respond|avis/.test(n)) return "rascunho_mensagem";
  return "ajuda";
}

const onlyName = (message: string): boolean => detectIntent(message) === "ajuda" && !message.includes("?") && message.trim().split(/\s+/).length <= 8;

/** O painel pediu o nome do paciente e a mensagem é só a resposta: vale o pedido anterior (Quadro #2660, D290). */
export function continuesReturn(message: string, awaiting: unknown): boolean {
  return awaiting === "resumo_retorno" && onlyName(message);
}

/** Depois de um rascunho sem destinatário, só o nome refaz o rascunho para aquele paciente (Quadro #2660, D291). */
export function continuesDraft(message: string, awaiting: unknown): boolean {
  return awaiting === "rascunho_mensagem" && onlyName(message);
}

/**
 * "Resumir o dia", "Quem eu devo ligar hoje?" e a agenda (de qualquer dia, D293) são listas do sistema: saem na hora, sem o
 * modelo (D291: 38 a 50 s). Remarcar, cancelar ou perguntar o motivo não é lista e segue para o modelo.
 */
export function systemList(message: string, intent: Intent): boolean {
  const n = norm(message);
  if (/remarc|desmarc|cancel|por que|porque/.test(n)) return false;
  if (intent === "agenda_hoje") return true;
  return intent === "quem_hoje" && !/\d|amanha|ontem|semana|segunda|terca|quarta|quinta|sexta|sabado|domingo|proxim|manha|tarde|noite/.test(n);
}

/** Pergunta sobre o retorno ("Quando é o retorno da Ana?") pede resposta, não o resumo pronto. */
export const asksAboutReturn = (message: string): boolean => /^\W*(quando|qual|quais|que|quem|como|onde|por que|porque|tem|teve|ja|houve|falta)\b/.test(norm(message));
