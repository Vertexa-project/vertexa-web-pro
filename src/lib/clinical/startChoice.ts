// Escolha do modelo ao iniciar o atendimento (regras puras).
import type { StartOptionTemplate, TemplateKind } from "@/lib/api/clinicalTemplates";

/** Modelos do tipo escolhido (se não houver nenhum, todos); o padrão do tipo vem primeiro. */
export function templatesForKind(all: StartOptionTemplate[], kind: TemplateKind, defaultId: string | null): StartOptionTemplate[] {
  const ofKind = all.filter((t) => t.kind === kind);
  const list = ofKind.length > 0 ? ofKind : all;
  return [...list].sort((a, b) => Number(b.id === defaultId) - Number(a.id === defaultId));
}

/** Resumo do que o retorno vai trazer: só os campos de relato marcados no modelo. */
export function reusableSummary(labels: string[]): string {
  if (labels.length <= 6) return labels.join(", ");
  return `${labels.slice(0, 6).join(", ")} e mais ${labels.length - 6}`;
}
