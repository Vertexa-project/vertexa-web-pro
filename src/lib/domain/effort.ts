// Esforço do exercício (Quadro #3428, C08): RIR ou PSE, na mesma coluna `rir` do banco ("1-2" = RIR; "PSE 7" = PSE).
export type EffortKind = "rir" | "pse";
export const effortParts = (v: string | null | undefined): { kind: EffortKind; value: string } => {
  const m = /^\s*pse\s*(.*)$/i.exec(v ?? "");
  return m ? { kind: "pse", value: m[1] } : { kind: "rir", value: v ?? "" };
};
/** PSE guarda o prefixo mesmo sem número, para a escolha não voltar a RIR enquanto a pessoa digita. */
export const effortValue = (kind: EffortKind, value: string): string => (kind === "pse" ? `PSE ${value}` : value);
export function effortText(v: string | null | undefined): string {
  const e = effortParts(v);
  return e.value.trim() ? `${e.kind === "pse" ? "PSE" : "RIR"} ${e.value.trim()}` : "";
}
