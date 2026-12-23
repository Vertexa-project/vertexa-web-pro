// Vertexa IA (painel lateral) — regras PURAS: contexto por tela, sugestões, estado do rascunho e histórico da sessão.
// Regras do guia: resultado nasce RASCUNHO; nada é salvo sem o profissional confirmar; contexto sempre visível.
import { PATIENT_TABS, resolvePatientTab } from "@/lib/domain/patientTabs";
import type { AiAskResult, AiDraft, AiReply, AiScreenContext } from "@/types/vertexaAi";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const SCREEN_LABEL: Record<AiScreenContext["screen"], string> = {
  hoje: "Hoje",
  pacientes: "Pacientes",
  paciente: "Ficha do paciente",
  agenda: "Agenda",
  jornada: "Jornada",
  relacionamento: "Relacionamento",
  gestao: "Gestão",
  biblioteca: "Biblioteca",
  configuracoes: "Configurações",
  outra: "Vertexa",
};

/** Tela atual a partir da rota. Na ficha (/pacientes/:id) leva o paciente e a aba. */
export function screenFromLocation(pathname: string, search = ""): AiScreenContext {
  const clean = pathname.split("?")[0].replace(/\/+$/, "") || "/";
  const m = clean.match(/^\/pacientes\/([^/]+)/);
  if (m && UUID.test(m[1])) {
    const params = new URLSearchParams(search);
    const { tab } = resolvePatientTab(params.get("tab"), params.get("sub"));
    return { screen: "paciente", patientId: m[1], tab };
  }
  const table: Array<[RegExp, AiScreenContext["screen"]]> = [
    [/^\/$/, "hoje"],
    [/^\/pacientes/, "pacientes"],
    [/^\/agenda/, "agenda"],
    [/^\/jornada/, "jornada"],
    [/^\/(relacionamento|mensagens|campanhas)/, "relacionamento"],
    [/^\/(gestao|financeiro|estoque|documentos)/, "gestao"],
    [/^\/biblioteca/, "biblioteca"],
    [/^\/configuracoes/, "configuracoes"],
  ];
  const hit = table.find(([re]) => re.test(clean));
  return { screen: hit ? hit[1] : "outra", patientId: null, tab: null };
}

/** Texto do "Vendo: …" do painel. Na ficha: nome inteiro do paciente + aba. */
export function contextLabel(ctx: AiScreenContext, patientName?: string | null): string {
  if (ctx.screen !== "paciente") return SCREEN_LABEL[ctx.screen];
  const tab = PATIENT_TABS.find((t) => t.id === ctx.tab)?.label;
  const who = patientName?.trim() || "Paciente";
  return tab ? `${who} · ${tab}` : who;
}

/** SugestoesDaTela: pedidos prontos que dependem da tela atual. */
export function suggestionsFor(ctx: AiScreenContext, clinical = true): string[] {
  // Recepção/Financeiro/Estoquista não abrem dado clínico: só o que a IA responde para eles.
  if (!clinical) return ["Como está minha agenda de hoje?"];
  switch (ctx.screen) {
    case "hoje":
      return ["Quem eu devo ligar hoje?", "Como está minha agenda de hoje?", "Quem está sem registrar?"];
    case "paciente":
      return ["Prepara o resumo para o retorno", "Escreve um rascunho de mensagem para este paciente"];
    case "pacientes":
      return ["Quem está sem registrar?", "Quem precisa de mim hoje?"];
    case "agenda":
      return ["Como está minha agenda de hoje?", "Quem precisa de mim hoje?"];
    case "gestao":
      return ["Quem precisa de mim hoje?", "Como está minha agenda de hoje?"];
    case "relacionamento":
      return ["Quem está sem registrar?", "Quem eu devo ligar hoje?"];
    case "jornada":
      return ["Quem precisa de mim hoje?", "Quem está sem registrar?"];
    default:
      return ["Quem precisa de mim hoje?", "Como está minha agenda de hoje?"];
  }
}

/** Ações rápidas do painel (o que ela pode fazer nesta versão — sem criar treino/dieta, sem pagamento). */
/** Mesma regra da função vertexa-ai (_shared/vertexa/access.ts): papel só de Recepção/Financeiro/Estoquista não abre dado clínico. */
const NON_CLINICAL = new Set(["recepcao", "financeiro", "estoquista"]);
export function hasClinicalAccess(isAdmin: boolean, staffRoles: string[]): boolean {
  if (isAdmin) return true;
  if (staffRoles.length === 0) return true;
  return !staffRoles.every((r) => NON_CLINICAL.has(r));
}

export const QUICK_ACTIONS: Array<{ label: string; prompt: string }> = [
  { label: "Resumir o dia", prompt: "Quem precisa de mim hoje?" },
  { label: "Preparar retorno", prompt: "Prepara o resumo para o retorno" },
  { label: "Rascunhar mensagem", prompt: "Escreve um rascunho de mensagem" },
];

/** Recepção, Financeiro e Estoque não recebem atalho que a IA recusaria (todos os de cima usam dado clínico); a pergunta da agenda vem de suggestionsFor. */
export const quickActionsFor = (clinical: boolean): typeof QUICK_ACTIONS => (clinical ? QUICK_ACTIONS : []);

export function greetingFor(hour: number): string {
  if (hour < 12) return "Bom dia";
  if (hour < 18) return "Boa tarde";
  return "Boa noite";
}

/** Hora (0–23) em Brasília — nunca a do aparelho. */
export function hourBR(now: Date = new Date()): number {
  return Number(new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", hour12: false }).format(now)) % 24;
}

export function introMessage(who: string | null, contextText: string, hour: number, clinical = true): string {
  const nome = who ? `, ${who}` : "";
  return `${greetingFor(hour)}${nome}. Estou vendo: ${contextText}. ${clinical ? "Posso resumir o dia, preparar um retorno ou rascunhar uma mensagem." : "Posso falar da agenda de hoje."} Tudo o que eu fizer nasce como rascunho e nada é salvo sem a sua confirmação.`;
}

// ---------------------------------------------------------------- rascunho

export type DraftStatus = "rascunho" | "em_revisao" | "usado" | "descartado";
export type DraftAction = "revisar" | "usar" | "descartar";

/** Efeito de "Usar": só entrega ao humano (copiar/abrir tela). NUNCA grava dado nem envia. */
export type DraftEffect =
  | { type: "copiar_e_abrir"; text: string; to: string | null }
  | { type: "preencher_mensagem"; patientId: string; text: string; to: string }
  | { type: "nenhum" };

export interface DraftView {
  draft: AiDraft;
  status: DraftStatus;
  /** Texto atual (o profissional pode editar na revisão). */
  text: string;
}

/**
 * Texto que Revisar abre e Copiar leva: tudo o que o cartão mostra, não só a frase de abertura (achado D287: "Copiar lista"
 * saía sem os nomes). Na lista, as linhas dos pacientes trocam as que o texto já trazia. No resumo entram todas as linhas do
 * cartão, mesmo com o valor citado na frase: tirar as citadas fazia a cópia mudar conforme o texto da IA (achado D288).
 */
export function draftText(draft: AiDraft): string {
  if (draft.kind === "mensagem" || draft.fields.length === 0) return draft.body;
  const low = (s: string) => s.toLocaleLowerCase("pt-BR");
  const isList = draft.kind === "lista_ligacoes";
  const body = isList
    ? draft.body.split("\n").filter((l) => !draft.fields.some((f) => low(l.replace(/^[\s\-•*\d.)]+/, "")).startsWith(low(f.label)))).join("\n").trim()
    : draft.body.trim();
  const already = new Set(body.split("\n").map((l) => l.trim()));
  const lines = draft.fields.map((f) => `${f.label}: ${f.value}${f.uncertain ? " (conferir)" : ""}`).filter((l) => !already.has(l));
  return [body, lines.join("\n")].filter(Boolean).join("\n\n");
}

export function newDraftView(draft: AiDraft): DraftView {
  return { draft, status: "rascunho", text: draftText(draft) };
}

export function applyDraftAction(view: DraftView, action: DraftAction): { view: DraftView; effect: DraftEffect } {
  if (view.status === "usado" || view.status === "descartado") return { view, effect: { type: "nenhum" } };
  if (action === "revisar") return { view: { ...view, status: "em_revisao" }, effect: { type: "nenhum" } };
  if (action === "descartar") return { view: { ...view, status: "descartado" }, effect: { type: "nenhum" } };
  const { draft, text } = view;
  const used: DraftView = { ...view, status: "usado" };
  if (draft.kind === "mensagem") {
    // Sem paciente no rascunho (pedido fora da ficha): abre Mensagens e a pessoa escolhe a conversa.
    const patientId = draft.patientId ?? DRAFT_SEM_PACIENTE;
    const to = draft.patientId ? `/mensagens?patient=${draft.patientId}` : "/mensagens";
    return { view: used, effect: { type: "preencher_mensagem", patientId, text, to } };
  }
  const to = draft.kind === "resumo_retorno" && draft.patientId ? `/pacientes/${draft.patientId}` : null;
  return { view: used, effect: { type: "copiar_e_abrir", text, to } };
}

/** Rótulo do botão "Usar" por tipo (diz o que acontece de verdade). */
export function draftUseLabel(draft: AiDraft): string {
  if (draft.kind === "mensagem") return "Usar em Mensagens";
  if (draft.kind === "resumo_retorno") return "Copiar resumo";
  return "Copiar lista";
}

// ---------------------------------------------------------------- histórico da sessão

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  /** Tela em que o pedido foi feito (contexto visível no histórico). */
  context: string;
  mode?: "demo" | "openai";
  reply?: AiReply;
  requestId?: string | null;
  draft?: DraftView | null;
  error?: boolean;
}

export function assistantMessage(id: string, res: AiAskResult, context: string): ChatMessage {
  return {
    id, role: "assistant", text: res.reply.text, context, mode: res.mode, reply: res.reply,
    requestId: res.request_id, draft: res.reply.draft ? newDraftView(res.reply.draft) : null,
  };
}

/** Quantas mensagens a sessão guarda (só em memória; fecha a aba, some). */
export const HISTORY_LIMIT = 40;
export function pushMessage(list: ChatMessage[], m: ChatMessage): ChatMessage[] {
  return [...list, m].slice(-HISTORY_LIMIT);
}

export function patchDraft(list: ChatMessage[], id: string, view: DraftView): ChatMessage[] {
  return list.map((m) => (m.id === id ? { ...m, draft: view } : m));
}

// ---------------------------------------------------------------- entrega do rascunho de mensagem

const KEY_PREFIX = "vertexa-ai:draft:";
/** Rascunho ainda sem conversa escolhida. */
export const DRAFT_SEM_PACIENTE = "sem-paciente";
/** Guarda o texto para o campo de resposta da conversa daquele paciente. */
export function stashMessageDraft(patientId: string, text: string, storage: Pick<Storage, "setItem"> = sessionStorage): void {
  storage.setItem(KEY_PREFIX + patientId, text);
}
/** Lê sem apagar (seguro para inicializador de useState em StrictMode). */
export function peekMessageDraft(patientId: string, storage: Pick<Storage, "getItem"> = sessionStorage): string {
  return storage.getItem(KEY_PREFIX + patientId) ?? "";
}
/** Apaga depois de entregue ao campo: o rascunho só aparece uma vez. */
export function clearMessageDraft(patientId: string, storage: Pick<Storage, "removeItem"> = sessionStorage): void {
  storage.removeItem(KEY_PREFIX + patientId);
}
