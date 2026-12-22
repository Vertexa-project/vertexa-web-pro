// Quadro #3428: hipótese do prontuário não vai para documento do paciente (nem como texto de partida). A regra vale para qualquer
// clínica; só a hipótese do fechamento marcada "visível ao paciente" sai. Sem I/O.
export interface SafeSection { id: string; fields?: Array<{ id: string; label?: string; nature?: string }> }

const WORD = /hip[oó]tese/i;

export function isHypothesisField(sectionId: string, field: { id: string; label?: string; nature?: string }): boolean {
  return sectionId === "avaliacao" || field.nature === "hipotese" || field.id === "impressao_clinica" || WORD.test(field.id) || WORD.test(field.label ?? "");
}

/** Seções do modelo sem os campos de hipótese (o valor do campo deixa de ser lido por quem percorre as seções). */
export function withoutHypotheses<S extends SafeSection>(sections: S[]): S[] {
  return sections.map((s) => ({ ...s, fields: (s.fields ?? []).filter((f) => !isHypothesisField(s.id, f)) }));
}

/** O mesmo corte direto nos valores ("secao.campo"), para quem lê os campos sem percorrer o modelo. */
export function safeFields<V>(sections: SafeSection[], fields: Record<string, V>): Record<string, V> {
  const hidden = new Set(sections.flatMap((s) => (s.fields ?? []).filter((f) => isHypothesisField(s.id, f)).map((f) => `${s.id}.${f.id}`)));
  return Object.fromEntries(Object.entries(fields).filter(([k]) => !hidden.has(k) && !k.startsWith("avaliacao.") && !WORD.test(k) && !k.endsWith(".impressao_clinica")));
}
