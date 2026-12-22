// «Escrever de novo» (#3428 C09): o que a médica mexeu à mão não é trocado sem ela confirmar.
import type { EditableBlock } from "@/components/exams/ExamBlockEditor";

export const factsToText = (facts: Array<{ label: string; text: string }>): string => facts.map((f) => `${f.label}: ${f.text}`).join("\n");

/** Blocos novos por cima dos antigos: CID e orientações ajustados ficam; a justificativa editada só muda se `replaceEdited`. */
export function mergeRewrite(prev: readonly EditableBlock[], next: EditableBlock[], replaceEdited: boolean): EditableBlock[] {
  return next.map((n) => {
    const old = prev.find((p) => p.key === n.key);
    if (!old) return n;
    const keep = old.edited && !replaceEdited;
    return { ...n, cidsText: old.cidsText, cidOwn: old.cidOwn, orientationsText: old.orientationsText, ...(keep ? { justification: old.justification, ai: old.ai, edited: true } : {}) };
  });
}
