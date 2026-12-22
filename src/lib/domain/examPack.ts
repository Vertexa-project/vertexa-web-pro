// Bloco de exames salvo (#3428 C09): só QUAIS exames entram (modelos, laboratoriais e avulsos). Nunca guarda justificativa, CID nem dado de paciente.
import { MAX_BLOCKS } from "@/lib/domain/examRequest";
import { addAllLabs, cleanLabName, hasLab, LAB_BLOCK_TITLE, labTextFits, sameLab } from "@/lib/domain/labExamCatalog";

export type PackItem = { kind: "modelo"; template_id: string } | { kind: "lab"; name: string } | { kind: "avulso"; name: string };
export interface Selection { templates: string[]; labs: string[]; loose: string[] }

export const packItems = (s: Selection): PackItem[] => [
  ...s.templates.map((template_id) => ({ kind: "modelo" as const, template_id })),
  ...s.labs.map((name) => ({ kind: "lab" as const, name })),
  ...s.loose.map((name) => ({ kind: "avulso" as const, name })),
];

const blockCount = (s: Selection): number => s.templates.length + s.loose.length + (s.labs.length > 0 ? 1 : 0);
export const selectionFits = (s: Selection): boolean => blockCount(s) <= MAX_BLOCKS && labTextFits(s.labs);

/** Soma o bloco ao que já está marcado, sem repetir. `missing` = modelos do bloco que não existem mais. */
export function applyPack(cur: Selection, items: readonly PackItem[], available: ReadonlySet<string>): { next: Selection; missing: number } {
  const next: Selection = { templates: [...cur.templates], labs: [...cur.labs], loose: [...cur.loose] };
  let missing = 0;
  for (const it of items) {
    if (it.kind === "modelo") {
      if (!available.has(it.template_id)) missing += 1;
      else if (!next.templates.includes(it.template_id)) next.templates.push(it.template_id);
    } else if (it.kind === "lab") next.labs = addAllLabs(next.labs, [it.name]);
    else if (!hasLab(next.loose, it.name)) next.loose.push(it.name);
  }
  return { next, missing };
}

/** Nome digitado → exame avulso. Recusa o que já está no pedido (o servidor barra título repetido). */
export function addLoose(cur: readonly string[], raw: string, titles: readonly string[]): { next: string[]; error: string | null } {
  const name = cleanLabName(raw);
  if (!name) return { next: [...cur], error: "Escreva o nome do exame." };
  if (hasLab(cur, name) || sameLab(name, LAB_BLOCK_TITLE) || titles.some((t) => sameLab(t, name))) return { next: [...cur], error: "Este exame já está no pedido." };
  return { next: [...cur, name], error: null };
}
