// Preparo da consulta (Quadro #3428, C16): tela interna montada só com o que está gravado. A mesma estrutura desenha a
// tela e o texto copiado para o prontuário. Sem IA; módulo sem dado diz "não registrado". Puro.
import { topicOf, type TemplateSection } from "../../../supabase/functions/_shared/resumo/facts";
import { norm } from "@/lib/domain/carePlan/rules";
import { adherenceDetail, adherenceValue, AREA_LABEL, NOT_RECORDED, type AdherenceAreaRow } from "@/lib/domain/adherenceAreas";

export interface PrepData {
  today: string;
  since: string;
  last: {
    id: string;
    date: string;
    professional: string | null;
    sections: TemplateSection[] | null;
    fields: Record<string, { value?: string; by?: string } | string>;
    items: Array<{ kind: "diagnostico" | "hipotese" | "conduta"; text: string; cid: string | null }>;
    return_in_days: number | null;
    return_on: string | null;
    no_exams: boolean | null;
    agreements: { text: string; date: string } | null;
    addenda: Array<{ text: string; date: string }>;
  } | null;
  exams: Array<{ ordered_on: string; name: string; status: "pending" | "received"; received_on: string | null }>;
  results: Array<{ name: string; date: string | null }>;
  adherence: AdherenceAreaRow[];
  sleep: { avg: number; days: number } | null;
  water: { avg: number; days: number } | null;
  weight: { then_kg: number | null; then_on: string | null; now_kg: number | null; now_on: string | null } | null;
  risks: string[];
}

export interface PrepSection { id: string; title: string; lines: string[] }
export interface Prep { header: string; sections: PrepSection[] }

/** Cabe no campo do prontuário (8.000) com folga para o que já estiver escrito. */
export const PREP_TEXT_MAX = 6500;
const GOAL_PCT = 80;

const br = (iso: string) => iso.slice(0, 10).split("-").reverse().join("/");
const num = (n: number) => n.toLocaleString("pt-BR", { maximumFractionDigits: 1 });
const days = (n: number) => `${n} ${n === 1 ? "dia" : "dias"}`;
const orNone = (lines: string[]) => (lines.length ? lines : [NOT_RECORDED]);
const unique = (lines: string[]) => [...new Set(lines)];

/** Campos preenchidos da consulta anterior, pelo assunto. O que a IA preencheu sai marcado. */
function recordLines(last: NonNullable<PrepData["last"]>) {
  const out: Record<"queixa" | "historia" | "hipoteses" | "condutas", string[]> = { queixa: [], historia: [], hipoteses: [], condutas: [] };
  for (const sec of last.sections ?? []) {
    if (sec.system || sec.id === "identificacao") continue;
    for (const f of sec.fields ?? []) {
      const raw = last.fields[`${sec.id}.${f.id}`];
      const value = (typeof raw === "string" ? raw : raw?.value)?.trim();
      // um preparo copiado antes não volta para dentro do próximo
      if (!value || value.startsWith("Preparo da consulta (")) continue;
      const ai = typeof raw !== "string" && raw?.by === "ai" ? " (preenchido pela IA e finalizado pelo profissional)" : "";
      const label = (f.label ?? "").replace(/\s*\(.*\)\s*$/, "");
      const line = `${label ? `${label}: ` : ""}${value}${ai}`;
      const topic = topicOf(sec.id, f.id, f.nature);
      if (topic === "Queixa") out.queixa.push(line);
      else if (topic === "Hipóteses") out.hipoteses.push(line);
      else if (topic === "Plano e condutas") out.condutas.push(line);
      else if (topic !== "Exames pedidos") out.historia.push(line);
    }
  }
  return out;
}

function returnDue(last: NonNullable<PrepData["last"]>): string | null {
  if (last.return_on) return br(last.return_on);
  if (!last.return_in_days) return null;
  const d = new Date(`${last.date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + last.return_in_days);
  return br(d.toISOString());
}

export function buildPrep(d: PrepData): Prep {
  const last = d.last;
  const rec = last ? recordLines(last) : { queixa: [], historia: [], hipoteses: [], condutas: [] };
  const items = (kind: "diagnostico" | "hipotese" | "conduta") => (last?.items ?? []).filter((i) => i.kind === kind);
  const author = last?.professional ?? "profissional";

  const consulta = last
    ? [`Consulta de ${br(last.date)} com ${author}.`, ...rec.queixa, ...(returnDue(last) ? [`Retorno previsto: ${returnDue(last)}.`] : [])]
    : ["Ainda não há consulta finalizada deste paciente."];
  const hipoteses = unique([
    ...items("diagnostico").map((i) => `Diagnóstico: ${i.text}${i.cid ? ` (CID ${i.cid})` : ""}`),
    ...items("hipotese").map((i) => `Hipótese: ${i.text}`),
    ...rec.hipoteses,
  ]);

  // o mesmo exame em dois pedidos ainda abertos aparece uma vez, com o pedido mais novo
  const newest = new Map<string, PrepData["exams"][number]>();
  for (const e of d.exams) if (e.status === "pending") { const k = norm(e.name), old = newest.get(k); if (!old || e.ordered_on > old.ordered_on) newest.set(k, e); }
  const pending = [...newest.values()];
  const received = d.exams.filter((e) => e.status === "received");
  const exames = [
    ...pending.map((e) => `Pedido em ${br(e.ordered_on)}, ainda não chegou: ${e.name}`),
    ...unique(received.map((e) => `Recebido${e.received_on ? ` em ${br(e.received_on)}` : ""}: ${e.name} (pedido em ${br(e.ordered_on)})`)),
    ...unique(d.results.map((r) => `Arquivo anexado: ${r.name}${r.date ? ` de ${br(r.date)}` : ""}`)),
    ...(last?.no_exams && !d.exams.length ? ["Nenhum exame pedido na consulta anterior."] : []),
  ];

  const condutas = unique([
    ...items("conduta").map((i) => i.text),
    ...rec.condutas,
    ...(last?.agreements ? [`Combinados enviados em ${br(last.agreements.date)}: ${last.agreements.text}`] : []),
    ...(last?.addenda ?? []).map((a) => `Adendo de ${br(a.date)}: ${a.text}`),
  ]);

  const w = d.weight;
  const desde = [
    ...d.adherence.map((r) => `${AREA_LABEL[r.area]}: ${adherenceValue(r)}${r.previsto > 0 ? ` (${adherenceDetail(r)})` : ""}`),
    `Sono: ${d.sleep ? `média de ${num(d.sleep.avg)} h em ${days(d.sleep.days)} com registro` : NOT_RECORDED}`,
    `Água: ${d.water ? `média de ${num(d.water.avg)} L em ${days(d.water.days)} com registro` : NOT_RECORDED}`,
    `Peso: ${
      w?.now_kg != null
        ? `${w.then_kg != null && w.then_on && w.then_on !== w.now_on ? `${num(w.then_kg)} kg em ${br(w.then_on)}, ` : ""}${num(w.now_kg)} kg${w.now_on ? ` em ${br(w.now_on)}` : " no cadastro"}`
        : NOT_RECORDED
    }`,
    `Sinais de risco: ${d.risks.length ? d.risks.join("; ") : "nenhum registrado"}`,
  ];

  const decidir = [
    ...(received.length || d.results.length ? [`Ler os resultados recebidos: ${unique([...received.map((e) => e.name), ...d.results.map((r) => r.name)]).join(", ")}.`] : []),
    ...(pending.length ? [`Exames que ainda faltam: ${unique(pending.map((e) => e.name)).join(", ")}.`] : []),
    ...d.adherence
      .filter((r) => r.previsto > 0 && (r.percentual == null || r.percentual < GOAL_PCT))
      .map((r) => (r.percentual == null ? `${AREA_LABEL[r.area]} sem registro no período.` : `${AREA_LABEL[r.area]} em ${r.percentual}% do previsto.`)),
  ];

  return {
    header: last ? `Preparo da consulta (anterior em ${br(last.date)})` : `Preparo da consulta (sem consulta anterior, ${br(d.today)})`,
    sections: [
      { id: "consulta", title: "Consulta anterior", lines: consulta },
      { id: "historia", title: `História registrada por ${author}`, lines: orNone(rec.historia) },
      { id: "hipoteses", title: `Hipóteses e diagnósticos registrados por ${author} (não são da IA)`, lines: orNone(hipoteses) },
      { id: "exames", title: "Exames pedidos e recebidos", lines: [...orNone(exames), `Valores alterados: ${NOT_RECORDED}. A Vertexa guarda o arquivo do resultado, sem valores e referências.`] },
      { id: "condutas", title: "Condutas e combinados", lines: orNone(condutas) },
      { id: "desde", title: `Desde ${br(d.since)}`, lines: desde },
      { id: "decidir", title: "Pontos a decidir", lines: decidir.length ? decidir : ["Nenhuma pendência nos dados registrados."] },
    ],
  };
}

export function prepText(p: Prep): string {
  const text = [p.header, ...p.sections.map((s) => `${s.title}\n${s.lines.map((l) => `- ${l}`).join("\n")}`)].join("\n\n");
  if (text.length <= PREP_TEXT_MAX) return text;
  return `${text.slice(0, PREP_TEXT_MAX - 60).trimEnd()}\n(continua na tela Preparo da consulta)`;
}
