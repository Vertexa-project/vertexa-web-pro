// Pedidos anteriores do paciente (#3428 C09): repetir os mesmos exames (nunca a justificativa) e avisar o que foi pedido ou teve resultado há pouco.
import type { PackItem } from "@/lib/domain/examPack";
import { LAB_BLOCK_TITLE, parseLabRequests, sameLab } from "@/lib/domain/labExamCatalog";

export interface PastBlock { templateId: string | null; title: string; requests: string }
export interface PastOrder { id: string; date: string; title: string; blocks: PastBlock[]; received: Array<{ name: string; date: string }> }
export interface PastResult { name: string; date: string }

/** «Há pouco» = até 90 dias. É só aviso: não impede pedir. */
export const RECENT_DAYS = 90;

/** Os exames do pedido como itens marcáveis (mesma forma dos blocos salvos). */
export function orderItems(order: PastOrder): PackItem[] {
  return order.blocks.flatMap((b): PackItem[] => {
    if (b.title === LAB_BLOCK_TITLE) return parseLabRequests(b.requests).map((name) => ({ kind: "lab", name }));
    return b.templateId ? [{ kind: "modelo", template_id: b.templateId }] : [{ kind: "avulso", name: b.title }];
  });
}

export const orderNames = (order: PastOrder): string[] => order.blocks.flatMap((b) => (b.title === LAB_BLOCK_TITLE ? parseLabRequests(b.requests) : [b.title]));

/** "2026-12-01" ou carimbo → "01/12/2026" no dia de Brasília. */
export function dayBR(iso: string): string {
  const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  return d ? `${d[3]}/${d[2]}/${d[1]}` : new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo" }).format(new Date(iso));
}

/** Um aviso por exame escolhido: a última vez que foi pedido e o último resultado, dentro de 90 dias. */
export function recentWarnings(chosen: readonly string[], orders: readonly PastOrder[], results: readonly PastResult[], now = new Date()): string[] {
  const since = now.getTime() - RECENT_DAYS * 86_400_000;
  const recent = (date: string) => new Date(date).getTime() >= since;
  const latest = (dates: string[]) => dates.filter(recent).sort((a, b) => new Date(b).getTime() - new Date(a).getTime())[0];
  return chosen.flatMap((name) => {
    const asked = latest(orders.filter((o) => orderNames(o).some((n) => sameLab(n, name))).map((o) => o.date));
    const got = latest([...results, ...orders.flatMap((o) => o.received)].filter((r) => sameLab(r.name, name)).map((r) => r.date));
    const parts = [asked ? `pedido em ${dayBR(asked)}` : null, got ? `com resultado em ${dayBR(got)}` : null].filter(Boolean);
    return parts.length ? [`${name}: ${parts.join(" e ")}.`] : [];
  });
}
