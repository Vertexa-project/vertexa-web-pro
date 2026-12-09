// Resumo por IA (#2576): tipos e regras puras de exibição do resumo guardado (pré-consulta e retorno).
export type AiSummaryKind = "pre_consulta" | "retorno";
export interface AiBullet { topic: string; text: string; date: string | null; sources: string[] }
export interface AiSource { id: string; kind: string; label: string; date: string | null }
export interface AiSummaryRow {
  id: string;
  kind: AiSummaryKind;
  pre_consulta_id: string | null;
  mode: "demo" | "openai";
  model: string | null;
  content: { bullets: AiBullet[]; notes?: string[] };
  sources: AiSource[];
  generated_at: string;
  generated_by_name: string | null;
  /** Há informação nova (resposta, exame ou atendimento) depois de o resumo ser gerado. */
  stale: boolean;
}

/** O resumo guardado de um tipo (no da pré-consulta, o do pedido atual). */
export function pickSummary(rows: AiSummaryRow[], kind: AiSummaryKind, preConsultaId: string | null = null): AiSummaryRow | null {
  return rows.find((r) => r.kind === kind && (kind === "retorno" || r.pre_consulta_id === preConsultaId)) ?? null;
}

/** Agrupa por data (um bloco por data, na ordem em que aparecem; tópicos sem data vão no último bloco). */
export function groupByDate(bullets: AiBullet[]): Array<{ date: string | null; items: AiBullet[] }> {
  const map = new Map<string | null, AiBullet[]>();
  for (const b of bullets) map.set(b.date, [...(map.get(b.date) ?? []), b]);
  const out = [...map.entries()].map(([date, items]) => ({ date, items }));
  return [...out.filter((g) => g.date !== null), ...out.filter((g) => g.date === null)];
}

/** Nomes das fontes realmente usadas pelos tópicos (na ordem das fontes; sem repetir). */
export function usedSourceLabels(row: Pick<AiSummaryRow, "content" | "sources">): string[] {
  const used = new Set(row.content.bullets.flatMap((b) => b.sources));
  const labels = row.sources.filter((s) => used.has(s.id)).map((s) => s.label);
  return [...new Set(labels)];
}

const brt = (iso: string, opts: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", ...opts }).format(new Date(iso));

/** "Gerado por Dra. Ana em 09/12 às 14:30". */
export function generatedLine(row: Pick<AiSummaryRow, "generated_at" | "generated_by_name">): string {
  const when = `${brt(row.generated_at, { day: "2-digit", month: "2-digit" })} às ${brt(row.generated_at, { hour: "2-digit", minute: "2-digit" })}`;
  return row.generated_by_name ? `Gerado por ${row.generated_by_name} em ${when}` : `Gerado em ${when}`;
}

export function modeLabel(mode: AiSummaryRow["mode"]): string {
  return mode === "openai" ? "Gerado por IA" : "Modo demonstração";
}

/** Mensagem para a tela a partir do código de erro da função. */
export function aiSummaryErrorMessage(code: string, kind: AiSummaryKind): string {
  switch (code) {
    case "sem_acesso": case "forbidden": return "Você não tem acesso ao prontuário deste paciente.";
    case "sem_dados": return kind === "retorno"
      ? "Ainda não há atendimento finalizado deste paciente para resumir."
      : "Ainda não há respostas nem exames desta pré-consulta para resumir.";
    case "unauthenticated": return "Sua sessão expirou. Entre de novo.";
    default: return "Não foi possível gerar o resumo agora. Tente de novo.";
  }
}
