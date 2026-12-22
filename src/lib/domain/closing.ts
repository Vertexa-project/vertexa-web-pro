// Quadro #3428: fechamento estruturado da consulta (diagnósticos, hipóteses, condutas, exames e retorno). Regras puras.
import type { RecordFields } from "../../../supabase/functions/_shared/clinical/record";
import type { TemplateSection } from "../../../supabase/functions/_shared/clinical/template";

export const STRUCTURED_CLOSING = "structured_closing";
export const RETURN_OPTIONS = [30, 60, 90] as const;
export type ReturnDays = (typeof RETURN_OPTIONS)[number];

export interface ClosingData {
  diagnoses: Array<{ text: string; cid: string }>;
  /** `visible`: nasce desligado; só assim a hipótese pode sair em documento do paciente. */
  hypotheses: Array<{ text: string; visible: boolean }>;
  conducts: Array<{ text: string }>;
  noExams: boolean;
  returnDays: ReturnDays | null;
  /** null = sem data escolhida; "" = escolheu "Data" e ainda não preencheu. */
  returnOn: string | null;
}

export const EMPTY_CLOSING: ClosingData = { diagnoses: [], hypotheses: [], conducts: [], noExams: false, returnDays: null, returnOn: null };

export const closingPayload = (c: ClosingData) => ({
  diagnoses: c.diagnoses, hypotheses: c.hypotheses, conducts: c.conducts, no_exams: c.noExams,
  return_in_days: c.returnDays, return_on: c.returnOn || null,
});

/** O que o servidor vai exigir para finalizar (RETURN_REQUIRED / EXAMS_REQUIRED). `exams` null = pedidos ainda não lidos. */
export function closingMissing(c: ClosingData, exams: number | null, todayIso: string): Array<"RETURN_REQUIRED" | "EXAMS_REQUIRED"> {
  const out: Array<"RETURN_REQUIRED" | "EXAMS_REQUIRED"> = [];
  if (c.returnOn ? c.returnOn < todayIso : !c.returnDays) out.push("RETURN_REQUIRED");
  if (exams === 0 && !c.noExams) out.push("EXAMS_REQUIRED");
  return out;
}

const brDate = (iso: string) => iso.slice(0, 10).split("-").reverse().join("/");

export function returnLabel(c: ClosingData): string {
  if (c.returnOn) return c.returnDays ? `${c.returnDays} dias (${brDate(c.returnOn)})` : brDate(c.returnOn);
  return c.returnDays ? `${c.returnDays} dias` : "";
}

/** O fechamento como seção do prontuário (PDF do atendimento). null quando não há nada preenchido. */
export function closingAsRecord(c: ClosingData): { section: TemplateSection; fields: RecordFields } | null {
  const rows: Array<[string, string, string]> = [
    ["diagnosticos", "Diagnósticos", c.diagnoses.filter((d) => d.text.trim()).map((d) => (d.cid ? `${d.text} (CID ${d.cid})` : d.text)).join("\n")],
    ["hipoteses", "Hipóteses", c.hypotheses.filter((h) => h.text.trim()).map((h) => h.text).join("\n")],
    ["condutas", "Condutas", c.conducts.filter((x) => x.text.trim()).map((x) => x.text).join("\n")],
    ["exames", "Exames pedidos", c.noExams ? "Nenhum exame" : ""],
    ["retorno", "Prazo de retorno", returnLabel(c)],
  ];
  const filled = rows.filter(([, , v]) => v);
  if (filled.length === 0) return null;
  return {
    section: { id: "fechamento", title: "Fechamento da consulta", fields: filled.map(([id, label]) => ({ id, label })) },
    fields: Object.fromEntries(filled.map(([id, , value]) => [`fechamento.${id}`, { value, sources: [], locked: true, by: "manual" }])) as unknown as RecordFields,
  };
}
