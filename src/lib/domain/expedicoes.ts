// Expedições no painel (Quadro #2280). PURO. A AUTORIDADE é do servidor (RPCs recusam quem não pode); aqui só se decide o que MOSTRAR.
// Abas sob o mesmo item de menu «Expedições»: Expedições (ligar na clínica, criar, editar), Acompanhamento (agregado) e Moderação (mural).
import { hasClinicalAccess } from "@/lib/domain/vertexaAi";
import type { SectionTab } from "@/lib/domain/gestaoNav";
import type { ModerationAction, MuralReason, MuralScope } from "@/lib/api/muralModeration";
import type { ExpeditionInput, ExpeditionMode, ExpeditionStatus } from "@/lib/api/expedicoesPainel";

/** Mesma regra do dado clínico: admin da clínica, ou profissional clínico/gestor. Recepção, Financeiro e Estoque (sozinhos) não entram. */
export function canSeeExpedicoes(isClinicAdmin: boolean, staffRoles: string[]): boolean {
  return hasClinicalAccess(isClinicAdmin, staffRoles);
}

export const EXPEDICOES_HOME = "/expedicoes/lista";

/** Abas da página /expedicoes. */
export const EXPEDICOES_TABS: SectionTab[] = [
  { to: "/expedicoes/lista", label: "Expedições", match: ["/expedicoes/lista"] },
  { to: "/expedicoes/acompanhamento", label: "Acompanhamento", match: ["/expedicoes/acompanhamento"] },
  { to: "/expedicoes/moderacao", label: "Moderação", match: ["/expedicoes/moderacao"] },
];

// ───────────── Painel (Entrega 5)
/** Onde moram as artes do app (/expeditions/<nome>.webp): a capa «arte do Vertexa» aponta para lá e o painel mostra a prévia daqui. */
export const PATIENT_APP_ORIGIN = "https://paciente.vertexa.app.br";
export const COVER_ARTS: Array<{ path: string; label: string }> = [
  ["natal", "Natal"], ["ano-novo", "Ano Novo"], ["verao", "Verão"], ["carnaval", "Carnaval"], ["pascoa", "Páscoa"], ["maes", "Mães"], ["junina", "Junina"],
  ["inverno", "Inverno"], ["pais", "Pais"], ["primavera", "Primavera"], ["outubro-rosa", "Outubro Rosa"], ["novembro-azul", "Novembro Azul"],
  ["primeira-trilha", "Primeira Trilha"], ["habito-21", "Hábito 21"], ["expedicao-30", "Expedição 30"], ["recomeco", "Recomeço"], ["cume-coletivo", "Cume Coletivo"],
].map(([slug, label]) => ({ path: `/expeditions/${slug}.webp`, label }));

export const MODE_LABEL: Record<ExpeditionMode, string> = { solo: "Solo", cordada: "Cordada", ambos: "Solo ou cordada" };
export const STATUS_LABEL: Record<ExpeditionStatus, string> = { aberta: "Aberta", em_breve: "Em breve", encerrada: "Encerrada", arquivada: "Arquivada" };
export const STATUS_TONE: Record<ExpeditionStatus, "success" | "info" | "muted" | "warning"> = { aberta: "success", em_breve: "info", encerrada: "muted", arquivada: "warning" };

/** A regra do dia cumprido é UMA só (a da sequência do app); o painel só a explica. */
export const DAY_RULE_TEXT = "Dia cumprido: o paciente faz pelo menos metade do que o plano dele previu para o dia (refeições, suplementos e treino). É a mesma regra da sequência do app e vale para todas as expedições; cada dia cumprido soma 100 m.";

export const TITLE_MAX = 60;
export const DESCRIPTION_MAX = 500;

/** Capa para exibir no painel: a arte do app vem do app do paciente. */
export function coverSrc(url: string | null | undefined): string | null {
  if (!url) return null;
  return url.startsWith("/") ? `${PATIENT_APP_ORIGIN}${url}` : url;
}

/** Dias de ponta a ponta (início e fim contam). null se faltar data ou o fim vier antes do início. */
export function durationDays(start: string, end: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || !/^\d{4}-\d{2}-\d{2}$/.test(end)) return null;
  const d = (Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86_400_000 + 1;
  return Number.isFinite(d) && d >= 1 ? d : null;
}

export interface FormLimits { minDays: number; maxDays: number; dayMeters: number }
/** Erros por campo (o servidor revalida tudo: aqui é só para a pessoa corrigir sem ir e voltar). `today` = YYYY-MM-DD de hoje. */
export function validateExpeditionForm(v: ExpeditionInput, limits: FormLimits, today: string, startChanged: boolean): Partial<Record<keyof ExpeditionInput, string>> {
  const e: Partial<Record<keyof ExpeditionInput, string>> = {};
  const t = v.title.trim();
  if (t.length < 3) e.title = "Dê um nome com pelo menos 3 letras.";
  else if (t.length > TITLE_MAX) e.title = `O nome pode ter até ${TITLE_MAX} caracteres.`;
  if (v.description.trim().length > DESCRIPTION_MAX) e.description = `O texto pode ter até ${DESCRIPTION_MAX} caracteres.`;
  const c = v.coverUrl.trim();
  if (c !== "" && !/^\/expeditions\/[a-z0-9-]+\.(webp|png|jpe?g)$/.test(c) && !/^https:\/\/\S+$/.test(c)) e.coverUrl = "Use um link que comece com https:// ou envie uma imagem.";
  if (!v.start) e.start = "Escolha o dia de início.";
  if (!v.end) e.end = "Escolha o dia de fim.";
  if (v.start && v.end) {
    const n = durationDays(v.start, v.end);
    if (n === null) e.end = "O fim não pode ser antes do início.";
    else if (n < limits.minDays || n > limits.maxDays) e.end = `A expedição da clínica dura de ${limits.minDays} a ${limits.maxDays} dias (esta tem ${n}).`;
  }
  if (v.start && startChanged && v.start < today) e.start = "O início não pode ser no passado.";
  return e;
}

/** Mensagem amigável para o `hint` das RPCs do painel. */
export function panelError(err: unknown): string {
  const hint = (err as { hint?: string } | null)?.hint;
  switch (hint) {
    case "NOT_ADMIN": return "Só o administrador da clínica liga ou desliga as Expedições.";
    case "NOT_STAFF": return "Você não tem permissão para gerenciar as Expedições desta clínica.";
    case "NOT_FOUND": return "Essa expedição não existe mais ou não é da sua clínica. A lista foi atualizada.";
    case "TITLE_INVALID": return "Dê um nome com 3 a 60 caracteres.";
    case "DESCRIPTION_TOO_LONG": return "O texto passou de 500 caracteres.";
    case "COVER_INVALID": return "A capa precisa ser um link https:// ou uma imagem enviada pela sua clínica.";
    case "MODE_INVALID": return "Escolha como se sobe: solo, cordada ou os dois.";
    case "DATES_REQUIRED": return "Informe o dia de início e o de fim.";
    case "DATES_ORDER": return "O fim não pode ser antes do início.";
    case "DURATION_INVALID": return "A expedição da clínica dura de 21 a 30 dias.";
    case "START_IN_PAST": return "O início não pode ser no passado.";
    case "HAS_PARTICIPANTS": return "Já tem gente subindo: datas e modo não mudam mais. Nome, texto e capa podem mudar.";
    case "COVER_TYPE": return "Envie uma imagem JPG, PNG ou WebP.";
    case "COVER_SIZE": return "A imagem passa de 2 MB. Envie uma menor.";
    default: return "Não foi possível concluir agora. Tente de novo.";
  }
}

export const metersText = (n: number): string => `${n.toLocaleString("pt-BR")} m`;
export const daysText = (n: number): string => (n === 1 ? "1 dia" : `${n} dias`);
export const fmtDay = (iso: string | null): string => (iso ? iso.split("-").reverse().slice(0, 2).join("/") : "");

export const REASON_LABEL: Record<MuralReason, string> = { ofensivo: "Ofensiva", spam: "Spam", dado_pessoal: "Dado pessoal", outro: "Outro" };
export const SCOPE_LABEL: Record<MuralScope, string> = { cordada: "Mural da cordada", comunidade: "Mural da comunidade" };

export const ACTION_TEXT: Record<ModerationAction, { done: string }> = {
  manter: { done: "Mensagem mantida: voltou ao mural e as denúncias foram zeradas." },
  remover: { done: "Mensagem removida para todos." },
};

export function reportsText(n: number): string { return n === 1 ? "1 denúncia" : `${n} denúncias`; }
export function statusText(status: "ativa" | "em_revisao"): string { return status === "em_revisao" ? "Fora do mural até você decidir" : "Ainda aparece no mural"; }
export function reasonsText(reasons: Array<{ reason: MuralReason; count: number }> | null): string {
  if (!reasons || reasons.length === 0) return "—";
  return reasons.map((r) => `${REASON_LABEL[r.reason] ?? r.reason} (${r.count})`).join(", ");
}

/** Mensagem amigável para o `hint` das RPCs de moderação. */
export function moderationError(err: unknown): string {
  const hint = (err as { hint?: string } | null)?.hint;
  switch (hint) {
    case "NOT_STAFF": return "Você não tem permissão para moderar o mural desta clínica.";
    case "POST_NOT_FOUND": return "Essa mensagem já foi decidida ou apagada. A lista foi atualizada.";
    case "NOT_REPORTED": return "Essa mensagem não tem mais denúncias abertas. A lista foi atualizada.";
    default: return "Não foi possível concluir agora. Tente de novo.";
  }
}
