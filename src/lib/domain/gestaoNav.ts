import { canSeeDocsMenu, canSeeFinanceMenu, canSeeStockMenu, NO_FIN_ACCESS, type FinAccess } from "@/lib/domain/finAccess";

export interface SectionTab {
  /** Destino da sub-aba (rota que já existia). */
  to: string;
  label: string;
  /** Prefixos de caminho que mantêm a sub-aba ativa (ex.: /financeiro/vendas → Financeiro). */
  match: string[];
}

/**
 * Sub-abas do item «Gestão» (redesign P2). A visibilidade é a MESMA regra do menu anterior — só decide o que MOSTRAR
 * (o servidor recusa o resto): Visão geral = só admin da clínica; Financeiro/Estoque/Documentos = admin OU papel
 * que alcança a área (finMenu). O item Gestão aparece para quem tiver ao menos uma sub-aba.
 */
export function gestaoTabs(isClinicAdmin: boolean, access: FinAccess = NO_FIN_ACCESS): SectionTab[] {
  const tabs: SectionTab[] = [];
  if (isClinicAdmin) tabs.push({ to: "/gestao", label: "Visão geral", match: ["/gestao"] });
  if (isClinicAdmin || canSeeFinanceMenu(access)) tabs.push({ to: "/financeiro", label: "Financeiro", match: ["/financeiro"] });
  if (isClinicAdmin || canSeeStockMenu(access)) tabs.push({ to: "/estoque", label: "Estoque", match: ["/estoque"] });
  if (isClinicAdmin || canSeeDocsMenu(access)) tabs.push({ to: "/documentos", label: "Documentos", match: ["/documentos"] });
  return tabs;
}

/** Sub-abas de «Relacionamento». As rotas antigas (/mensagens, /campanhas) seguem montadas e mantêm a aba ativa. */
export const RELACIONAMENTO_TABS: SectionTab[] = [
  { to: "/relacionamento", label: "Mensagens", match: ["/relacionamento/mensagens", "/mensagens"] },
  { to: "/relacionamento/campanhas", label: "Campanhas", match: ["/relacionamento/campanhas", "/campanhas"] },
];

/** Aba «WhatsApp» (Quadro #2577): só para quem atende (admin, Gestor, Recepção). O plano máximo é checado na própria tela (aviso de upgrade). */
export const WHATSAPP_TAB: SectionTab = { to: "/relacionamento/whatsapp", label: "WhatsApp", match: ["/relacionamento/whatsapp"] };

/** Aba «Novidades do app» (Quadro #3017 E4): avisos da clínica para o app do paciente. Só admin, gestor e profissional clínico (mesma regra do servidor). */
export const NOVIDADES_TAB: SectionTab = { to: "/relacionamento/novidades", label: "Novidades do app", match: ["/relacionamento/novidades"] };

export function relacionamentoTabs(canWhatsapp: boolean, canNovidades = false): SectionTab[] {
  return [...RELACIONAMENTO_TABS, ...(canWhatsapp ? [WHATSAPP_TAB] : []), ...(canNovidades ? [NOVIDADES_TAB] : [])];
}

/** `/financeiro` ativa a sub-aba `/financeiro`; `/financeiros` não. */
export function pathMatches(pathname: string, prefix: string): boolean {
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

export function activeSectionTab(tabs: SectionTab[], pathname: string): SectionTab | null {
  // /relacionamento (index) é Mensagens; /relacionamento/campanhas não pode cair em /relacionamento.
  const exact = tabs.find((t) => t.match.some((m) => pathMatches(pathname, m)) && t.to !== "/relacionamento");
  if (exact) return exact;
  return tabs.find((t) => t.match.some((m) => pathMatches(pathname, m))) ?? (pathname === "/relacionamento" ? tabs[0] ?? null : null);
}
