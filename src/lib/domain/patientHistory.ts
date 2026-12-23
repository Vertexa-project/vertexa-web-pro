// Histórico clínico do paciente (aba "Histórico"): junta as fontes numa linha do tempo só. Puro: sem rede, sem React.
// Cada fonte vira um HistoryItem; aqui ficam a ordenação (mais novo em cima), o filtro por tipo e período e a paginação.
import { documentTitle } from "./examLabel";
import type { PdfSection } from "@/lib/clinical/pdfModel";
import type { Addendum, EncounterListItem } from "@/lib/api/clinical";
import type { DocRow } from "@/lib/api/clinicalDocs";
import { DOC_TYPE_LABEL } from "@/lib/domain/clinicalDocs";
import { formatNumber } from "@/lib/domain/format";
import { saoPauloDay } from "@/lib/domain/timelineGroups";
import { activityEventDescription, activityEventMeta } from "@/lib/domain/activityEvents";
import { importOriginLabel, isDoctoraliaOrigin } from "@/lib/domain/patientImport";
import { groupTimeline } from "@/lib/domain/timelineGroups";
import type { ActivityEvent, BodyAssessment, PatientDocument, WeightLog } from "@/types/db";
import { windowStart } from "./reportPeriod";

/** modelo = atendimento feito com modelo de prontuário; textolivre = atendimento sem modelo; nota = adendo; arquivo = arquivo enviado ou atestado/relatório; medida = dados médicos. */
export type HistoryType = "nota" | "arquivo" | "receita" | "exame" | "textolivre" | "modelo" | "medida" | "atividade";

/** Ordem dos botões de tipo na tela. */
export const HISTORY_TYPES: HistoryType[] = ["nota", "arquivo", "receita", "exame", "textolivre", "modelo", "medida", "atividade"];
export const HISTORY_TYPE_LABEL: Record<HistoryType, string> = {
  nota: "Notas",
  arquivo: "Arquivos",
  receita: "Receitas",
  exame: "Exames",
  textolivre: "Texto livre",
  modelo: "Modelos",
  medida: "Dados médicos",
  atividade: "Atividade do app",
};
/** Nome no singular, para a etiqueta de cada item. */
export const HISTORY_TYPE_TAG: Record<HistoryType, string> = {
  nota: "Nota",
  arquivo: "Arquivo",
  receita: "Receita",
  exame: "Exame",
  textolivre: "Atendimento",
  modelo: "Atendimento",
  medida: "Dados médicos",
  atividade: "Atividade",
};

export type HistoryAction =
  | { kind: "encounter"; encounterId: string }
  | { kind: "document"; documentId: string }
  | { kind: "file"; filePath: string };

export interface HistoryItem {
  key: string;
  type: HistoryType;
  /** ISO. */
  at: string;
  title: string;
  summary: string;
  /** Quem fez (profissional), quando se sabe. */
  author: string | null;
  badges: string[];
  action: HistoryAction | null;
  /** Só para atendimento. */
  encounter?: { id: string; finalized: boolean; templateName: string | null; startedAt: string };
  /** Texto do prontuário preenchido (atendimento), uma linha por "Campo: valor". */
  body?: string;
  /** Hipóteses diagnósticas / CID registrados no prontuário. */
  diagnoses?: string[];
}

const ENCOUNTER_STATUS: Record<string, string> = {
  rascunho: "Rascunho",
  gravando: "Gravando",
  processando: "Processando",
  finalizado: "Finalizado",
  cancelado: "Cancelado",
};
const METHOD_LABEL: Record<string, string> = {
  bioimpedancia: "Bioimpedância",
  adipometro: "Adipômetro",
  dobras: "Dobras cutâneas",
  circunferencias: "Circunferências",
  dexa: "DEXA",
  manual: "Manual",
};

/** "25 de novembro de 2026 · 08:00" (Brasília). */
function longDateTime(iso: string): string {
  const d = new Date(iso);
  const day = d.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo", day: "numeric", month: "long", year: "numeric" });
  const time = d.toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" });
  return `${day} · ${time}`;
}
const dayBr = (iso: string) => saoPauloDay(iso).split("-").reverse().join("/");
const clip = (s: string, n = 160) => {
  const t = s.replace(/\s+/g, " ").trim();
  return t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t;
};
const join = (parts: Array<string | null | undefined | false>) => parts.filter(Boolean).join(" · ");

export function encounterItem(e: EncounterListItem): HistoryItem {
  const badges = [ENCOUNTER_STATUS[e.status] ?? e.status];
  if (e.kind === "retorno") badges.push("Retorno");
  if (e.is_demo) badges.push("Demonstração");
  if (e.reused) badges.push("Com dados da consulta anterior");
  return {
    key: `enc-${e.id}`,
    type: e.template_name ? "modelo" : "textolivre",
    at: e.started_at,
    title: `Consulta em ${dayBr(e.started_at)}`,
    summary: join([longDateTime(e.started_at), e.professional_name]),
    author: e.professional_name,
    badges,
    action: { kind: "encounter", encounterId: e.id },
    encounter: { id: e.id, finalized: e.status === "finalizado", templateName: e.template_name, startedAt: e.started_at },
  };
}

export interface AddendumRow extends Addendum {
  encounter_id: string;
}
export function addendumItem(a: AddendumRow, encounterStartedAt: string | null): HistoryItem {
  return {
    key: `add-${a.id}`,
    type: "nota",
    at: a.created_at,
    title: encounterStartedAt ? `Adendo ao atendimento de ${dayBr(encounterStartedAt)}` : "Adendo ao atendimento",
    summary: clip(a.text),
    author: a.author,
    badges: [],
    action: { kind: "encounter", encounterId: a.encounter_id },
  };
}

export function clinicalDocItem(d: DocRow): HistoryItem {
  const type: HistoryType = d.doc_type === "receita" ? "receita" : d.doc_type === "exames" ? "exame" : "arquivo";
  const badges: string[] = [];
  if (d.is_demo) badges.push("Demonstração");
  if (d.invalidated) badges.push("Invalidado");
  return {
    key: `doc-${d.id}`,
    type,
    at: d.signed_at,
    title: d.title || DOC_TYPE_LABEL[d.doc_type],
    summary: join([
      DOC_TYPE_LABEL[d.doc_type],
      d.item_count > 0 && `${d.item_count} ${d.item_count === 1 ? "item" : "itens"}`,
      d.professional_name,
    ]),
    author: d.professional_name,
    badges,
    action: { kind: "document", documentId: d.id },
  };
}

export interface ExamOrderRow {
  id: string;
  title: string | null;
  created_at: string;
  document_id: string | null;
  items: Array<{ name: string; status: "pending" | "received" | "dismissed" }>;
}
/** Pedido da fila de exames SEM documento emitido (o que tem documento já aparece pelo documento). */
export function examOrderItem(o: ExamOrderRow): HistoryItem | null {
  if (o.document_id) return null;
  const received = o.items.filter((i) => i.status === "received").length;
  const names = o.items.map((i) => i.name).join(", ");
  return {
    key: `ord-${o.id}`,
    type: "exame",
    at: o.created_at,
    title: o.title?.trim() || "Pedido de exames",
    summary: join([clip(names, 120), o.items.length > 0 && `${received} de ${o.items.length} recebidos`]),
    author: null,
    badges: [],
    action: null,
  };
}

export function fileItem(f: PatientDocument & { uploaded_by_name?: string | null }): HistoryItem {
  const who = f.uploaded_by_name ?? (f.uploaded_by_role === "patient" ? "Paciente" : null);
  const label = f.kind === "exam" ? "Exame" : f.kind === "report" ? "Relatório" : "Arquivo";
  return {
    key: `file-${f.id}`,
    type: f.kind === "exam" ? "exame" : "arquivo",
    at: f.uploaded_at || f.created_at,
    title: documentTitle(f, "Arquivo enviado"),
    summary: join([`${label} enviado`, who && `por ${who}`]),
    author: who,
    badges: [],
    action: { kind: "file", filePath: f.file_path },
  };
}

export function weightItem(w: WeightLog): HistoryItem | null {
  if (w.review_status === "rejected") return null;
  return {
    key: `wt-${w.id}`,
    type: "medida",
    at: w.measured_at,
    title: `Peso: ${formatNumber(w.weight_kg, 1)} kg`,
    summary: w.source === "app" ? "Informado pelo paciente no app" : "Registrado pela equipe",
    author: null,
    badges: w.review_status === "pending" ? ["Aguardando conferência"] : [],
    action: null,
  };
}

export function assessmentItem(a: BodyAssessment): HistoryItem {
  return {
    key: `ba-${a.id}`,
    type: "medida",
    at: a.assessed_at ?? a.created_at,
    title: a.method ? `Avaliação corporal · ${METHOD_LABEL[a.method] ?? a.method}` : "Avaliação corporal",
    summary: join([
      a.weight != null && `Peso ${formatNumber(a.weight, 1)} kg`,
      a.body_fat_pct != null && `Gordura ${formatNumber(a.body_fat_pct, 1)}%`,
    ]),
    author: null,
    badges: [],
    action: null,
  };
}

/** Eventos do app que já aparecem por outra fonte (peso → medidas; documento assinado → documentos). */
export const ACTIVITY_COVERED_ELSEWHERE = new Set(["weight_logged", "document_signed"]);

/** Eventos do app: hábitos do mesmo dia viram um item só; peso e documento assinado saem (já vêm de Medidas e Documentos). */
export function activityItems(events: ActivityEvent[]): HistoryItem[] {
  const kept = events.filter((e) => !ACTIVITY_COVERED_ELSEWHERE.has(e.type));
  return groupTimeline(kept).map((g): HistoryItem => {
    if (g.kind === "habits") {
      return { key: `hab-${g.day}`, type: "atividade", at: g.latestAt, title: "Hábitos do dia", summary: g.summary, author: null, badges: [], action: null };
    }
    const ev = g.event;
    return {
      key: `act-${ev.id}`,
      type: "atividade",
      at: ev.created_at,
      title: activityEventMeta(ev.type).label,
      summary: activityEventDescription(ev.type, ev.payload) ?? "",
      author: null,
      badges: [],
      action: null,
    };
  });
}

export function importOriginItem(o: { source_filename: string; imported_at: string }): HistoryItem {
  return {
    key: "import-origin",
    type: "atividade",
    at: o.imported_at,
    title: importOriginLabel(o.source_filename),
    summary: isDoctoraliaOrigin(o.source_filename) ? "Cadastro trazido da Doctoralia." : "Cadastro criado por importação de planilha.",
    author: null,
    badges: [],
    action: null,
  };
}

export function sortHistory(items: HistoryItem[]): HistoryItem[] {
  return [...items].sort((a, b) => {
    const d = new Date(b.at).getTime() - new Date(a.at).getTime();
    return d !== 0 ? d : a.key.localeCompare(b.key);
  });
}

// ---------------------------------------------------------------- filtros
export type PeriodPreset = "all" | "30d" | "90d" | "12m" | "custom";
export const PERIOD_LABEL: Record<PeriodPreset, string> = {
  all: "Todo o período",
  "30d": "Últimos 30 dias",
  "90d": "Últimos 90 dias",
  "12m": "Últimos 12 meses",
  custom: "Escolher datas",
};
export interface HistoryFilter {
  types: HistoryType[]; // vazio = todos
  /** Só atendimentos com esta hipótese/CID no prontuário. */
  diagnosis?: string;
  period: PeriodPreset;
  /** aaaa-mm-dd (período "custom"). */
  from?: string;
  to?: string;
}
export const EMPTY_FILTER: HistoryFilter = { types: [], period: "all" };

/** Intervalo em dias de Brasília (aaaa-mm-dd, inclusivo). null = sem limite naquele lado. */
export function periodRange(f: Pick<HistoryFilter, "period" | "from" | "to">, now: Date = new Date()): { from: string | null; to: string | null } {
  const back = (days: number) => saoPauloDay(windowStart(now, days).toISOString());
  switch (f.period) {
    case "30d":
      return { from: back(30), to: null };
    case "90d":
      return { from: back(90), to: null };
    case "12m":
      return { from: back(365), to: null };
    case "custom":
      return { from: f.from || null, to: f.to || null };
    default:
      return { from: null, to: null };
  }
}

export function inPeriod(iso: string, range: { from: string | null; to: string | null }): boolean {
  const day = saoPauloDay(iso);
  if (range.from && day < range.from) return false;
  if (range.to && day > range.to) return false;
  return true;
}

export function filterHistory(items: HistoryItem[], f: HistoryFilter, now?: Date): HistoryItem[] {
  const range = periodRange(f, now);
  const types = new Set(f.types);
  return items.filter((i) => (types.size === 0 || types.has(i.type)) && inPeriod(i.at, range) && (!f.diagnosis || (i.diagnoses ?? []).includes(f.diagnosis)));
}

/** Quantos itens de cada tipo há no período e no diagnóstico escolhidos (o número ao lado de cada filtro). */
export function countByType(items: HistoryItem[], f: HistoryFilter, now?: Date): Record<HistoryType, number> {
  const range = periodRange(f, now);
  const out = Object.fromEntries(HISTORY_TYPES.map((t) => [t, 0])) as Record<HistoryType, number>;
  for (const i of items) if (inPeriod(i.at, range) && (!f.diagnosis || (i.diagnoses ?? []).includes(f.diagnosis))) out[i.type] += 1;
  return out;
}

/** Atendimentos finalizados do período (o que o botão "Imprimir atendimentos" leva ao PDF), do mais novo ao mais velho. */
export function printableEncounters(items: HistoryItem[], f: HistoryFilter, now?: Date): HistoryItem[] {
  const range = periodRange(f, now);
  return sortHistory(items.filter((i) => i.encounter?.finalized && inPeriod(i.at, range) && (!f.diagnosis || (i.diagnoses ?? []).includes(f.diagnosis))));
}

export function periodText(f: HistoryFilter, now?: Date): string {
  const r = periodRange(f, now);
  const br = (d: string) => d.split("-").reverse().join("/");
  if (!r.from && !r.to) return "Todo o período";
  if (r.from && r.to) return `${br(r.from)} a ${br(r.to)}`;
  if (r.from) return `A partir de ${br(r.from)}`;
  return `Até ${br(r.to as string)}`;
}

// ---------------------------------------------------------------- paginação
export const HISTORY_PAGE_SIZE = 30;
export function pageOf<T>(items: T[], pages: number, size = HISTORY_PAGE_SIZE): { shown: T[]; hasMore: boolean; remaining: number } {
  const shown = items.slice(0, pages * size);
  return { shown, hasMore: shown.length < items.length, remaining: items.length - shown.length };
}

/** Mês de cada item, para os títulos de grupo ("dezembro de 2026"). */
export function monthLabel(iso: string): string {
  const [y, m] = saoPauloDay(iso).split("-").map(Number);
  const name = new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("pt-BR", { timeZone: "UTC", month: "long", year: "numeric" });
  return name;
}

// ---------------------------------------------------------------- texto do prontuário (cartão do atendimento)
const DIAGNOSIS_LABEL = /hip[óo]teses?|diagn[óo]stic|\bcid\b/i;

/** Prontuário preenchido → texto do cartão e lista de diagnósticos. Só o que tem conteúdo (mesma regra do PDF). */
export function recordText(sections: PdfSection[]): { body: string; diagnoses: string[] } {
  const body: string[] = [];
  const diagnoses: string[] = [];
  for (const s of sections) {
    for (const r of s.rows) {
      body.push(r.lines.length > 1 ? `${r.label}: ${r.lines.join("; ")}` : `${r.label}: ${r.lines[0]}`);
      if (DIAGNOSIS_LABEL.test(r.label)) diagnoses.push(...r.lines.map((l) => l.replace(/^[-•*]\s*/, "")));
    }
  }
  return { body: body.join("\n"), diagnoses: [...new Set(diagnoses)] };
}

/** Diagnósticos distintos de todos os atendimentos, em ordem alfabética (opções do filtro). */
export function diagnosisOptions(items: HistoryItem[]): string[] {
  return [...new Set(items.flatMap((i) => i.diagnoses ?? []))].sort((a, b) => a.localeCompare(b, "pt-BR"));
}
