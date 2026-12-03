// Expedições no painel (Quadro #2280). PURO. A AUTORIDADE é do servidor (RPCs recusam quem não pode); aqui só se decide o que MOSTRAR.
// A Entrega 5 (ligar Expedições, criar expedição, acompanhar) entra como novas abas em EXPEDICOES_TABS, sob o mesmo item de menu «Expedições».
import { hasClinicalAccess } from "@/lib/domain/vertexaAi";
import type { SectionTab } from "@/lib/domain/gestaoNav";
import type { ModerationAction, MuralReason, MuralScope } from "@/lib/api/muralModeration";

/** Mesma regra do dado clínico: admin da clínica, ou profissional clínico/gestor. Recepção, Financeiro e Estoque (sozinhos) não entram. */
export function canSeeExpedicoes(isClinicAdmin: boolean, staffRoles: string[]): boolean {
  return hasClinicalAccess(isClinicAdmin, staffRoles);
}

export const EXPEDICOES_HOME = "/expedicoes/moderacao";

/** Abas da página /expedicoes. Hoje só Moderação; a Entrega 5 acrescenta as suas aqui. */
export const EXPEDICOES_TABS: SectionTab[] = [{ to: "/expedicoes/moderacao", label: "Moderação", match: ["/expedicoes/moderacao"] }];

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
