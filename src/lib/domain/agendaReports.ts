// Agenda › Relatórios (Quadro #2570 · E6) — tipos, períodos em horário de Brasília, textos e montagem das planilhas.
// Os números vêm prontos do servidor (RPC ag_report_*); aqui só se formata e se exporta. Valores em centavos; null = a pessoa não vê valores (Recepção).
import { formatBRL } from "./finance";
import { SITUATION_META } from "./agenda";
import { xlsxSheet, type ExportColumn, type XlsxSheet } from "./tableExport";
import type { AppointmentSituation } from "@/types/db";

export interface ReportTotals {
  total: number; realizada: number; faltou: number; cancelada_profissional: number; cancelada_paciente: number;
  a_vir: number; sem_desfecho: number; em_consulta: number; realizada_sem_servico: number;
  no_show_rate: number | null; cancel_rate: number | null; earned_cents: number | null; forecast_cents: number | null;
}
export interface ReportUnitRow { id: string | null; name: string; total: number; realizada: number; faltou: number; cancelada_profissional: number; cancelada_paciente: number; earned_cents: number | null; forecast_cents: number | null }
export interface ReportServiceRow { id: string | null; name: string; total: number; realizada: number; faltou: number; canceladas: number; earned_cents: number | null }
export interface ReportDayRow { day: string; total: number; realizada: number; faltou: number; canceladas: number; earned_cents: number | null }
export interface ReportSummary { can_values: boolean; from: string; to: string; totals: ReportTotals; by_unit: ReportUnitRow[]; by_service: ReportServiceRow[]; by_day: ReportDayRow[] }
export interface ReportListRow { id: string; starts_at: string; patient_name: string; unit_name: string; service_name: string; situation: AppointmentSituation; value_cents: number | null }
export interface ReportList { can_values: boolean; truncated: boolean; rows: ReportListRow[] }
export interface ReportFilters { from: string; to: string; unitId: string | null; professionalId: string | null }

export type PeriodPreset = "7d" | "mes" | "mes_anterior" | "personalizado";
export const PRESET_LABEL: Record<PeriodPreset, string> = { "7d": "Últimos 7 dias", mes: "Este mês", mes_anterior: "Mês anterior", personalizado: "Personalizado" };
export const MAX_RANGE_DAYS = 366;

const pad = (n: number) => String(n).padStart(2, "0");
const iso = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;
/** "AAAA-MM-DD" de hoje em Brasília. */
export const todayBR = (now: Date = new Date()): string => now.toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
const addDays = (isoDate: string, n: number): string => { const d = new Date(`${isoDate}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();

/** Período de um atalho, contado em dias de Brasília. Este mês = do dia 1 ao último dia (inclui as consultas futuras do mês, que alimentam o previsto). */
export function presetRange(preset: Exclude<PeriodPreset, "personalizado">, today: string): { from: string; to: string } {
  const [y, m] = today.split("-").map(Number);
  if (preset === "7d") return { from: addDays(today, -6), to: today };
  if (preset === "mes") return { from: iso(y, m, 1), to: iso(y, m, lastDay(y, m)) };
  const py = m === 1 ? y - 1 : y; const pm = m === 1 ? 12 : m - 1;
  return { from: iso(py, pm, 1), to: iso(py, pm, lastDay(py, pm)) };
}

export function rangeError(from: string, to: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) return "Informe as duas datas do período.";
  if (to < from) return "A data final precisa ser igual ou depois da inicial.";
  const days = (Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86_400_000;
  if (days > MAX_RANGE_DAYS) return "Escolha um período de até 1 ano.";
  return null;
}

export const dateBRText = (isoDate: string): string => isoDate.split("-").reverse().join("/");
export const periodText = (from: string, to: string): string => (from === to ? dateBRText(from) : `${dateBRText(from)} a ${dateBRText(to)}`);
export const rateText = (v: number | null | undefined): string => (v === null || v === undefined ? "—" : `${v.toLocaleString("pt-BR", { minimumFractionDigits: 0, maximumFractionDigits: 1 })}%`);
export const moneyOrDash = (cents: number | null | undefined): string => (cents === null || cents === undefined ? "—" : formatBRL(cents));
export const canceledCount = (t: Pick<ReportTotals, "cancelada_profissional" | "cancelada_paciente">): number => t.cancelada_profissional + t.cancelada_paciente;

/** Dia de Brasília como "ter, 10/12" a partir de "AAAA-MM-DD". */
export function dayLabel(day: string): string {
  const wd = new Intl.DateTimeFormat("pt-BR", { weekday: "short", timeZone: "UTC" }).format(new Date(`${day}T12:00:00Z`)).replace(".", "");
  return `${wd}, ${day.slice(8, 10)}/${day.slice(5, 7)}`;
}
const dateTimeParts = (isoTs: string) => {
  const d = new Date(isoTs);
  return {
    date: new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year: "numeric" }).format(d),
    time: new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit", hour12: false }).format(d),
  };
};
export const situationText = (s: string): string => SITUATION_META[s as AppointmentSituation]?.label ?? s;

export const DEFINITIONS = [
  "Ganhos estimados: soma do preço do serviço das consultas realizadas (preço do local, quando houver; senão o preço padrão do serviço). É estimativa da agenda, não o que foi recebido.",
  "Previsto: o mesmo cálculo para consultas agendadas ou confirmadas que ainda vão acontecer.",
  "Taxa de falta: faltas ÷ (realizadas + faltas). Taxa de cancelamento: canceladas (pela profissional e pelo paciente) ÷ todas as consultas do período.",
  "Os dias seguem o horário de Brasília.",
];

// ───────────── Exportação (só nome do paciente, data, local, serviço, situação e valor — nenhum dado clínico)
export function listColumns(canValues: boolean): ExportColumn<ReportListRow>[] {
  return [
    { header: "Data", value: (r) => dateTimeParts(r.starts_at).date },
    { header: "Hora", value: (r) => dateTimeParts(r.starts_at).time },
    { header: "Paciente", value: (r) => r.patient_name },
    { header: "Local", value: (r) => r.unit_name },
    { header: "Serviço", value: (r) => r.service_name },
    { header: "Situação", value: (r) => situationText(r.situation) },
    ...(canValues ? [{ header: "Valor (R$)", value: (r: ReportListRow) => r.value_cents, kind: "money" as const }] : []),
  ];
}

interface KV { a: string; b: string | number | null }
const kv = (a: string, b: string | number | null): KV => ({ a, b });

/** Aba "Resumo": filtros, totais, taxas e ganhos, seguida das quebras por local, serviço e dia. */
export function summarySheets(s: ReportSummary, f: { unitName: string; professionalName: string }): XlsxSheet<unknown>[] {
  const t = s.totals; const v = s.can_values;
  const head: KV[] = [
    kv("Período", periodText(s.from, s.to)), kv("Local", f.unitName), kv("Profissional", f.professionalName), kv("", null),
    kv("Total de consultas", t.total), kv("Realizadas", t.realizada), kv("Faltas", t.faltou), kv("Canceladas pela profissional", t.cancelada_profissional), kv("Canceladas pelo paciente", t.cancelada_paciente),
    kv("A acontecer (agendadas/confirmadas)", t.a_vir), kv("Passadas sem desfecho registrado", t.sem_desfecho),
    kv("Taxa de falta", rateText(t.no_show_rate)), kv("Taxa de cancelamento", rateText(t.cancel_rate)),
    ...(v ? [kv("Ganhos estimados (realizadas)", moneyOrDash(t.earned_cents)), kv("Previsto (agendadas/confirmadas futuras)", moneyOrDash(t.forecast_cents))] : []),
  ];
  const resumo = xlsxSheet<KV>("Resumo", [{ header: "Indicador", value: (r) => r.a }, { header: "Valor", value: (r) => r.b }], head);
  const porLocal = xlsxSheet<ReportUnitRow>("Por local", [
    { header: "Local", value: (r) => r.name }, { header: "Consultas", value: (r) => r.total, kind: "qty" }, { header: "Realizadas", value: (r) => r.realizada, kind: "qty" }, { header: "Faltas", value: (r) => r.faltou, kind: "qty" },
    { header: "Canceladas pela profissional", value: (r) => r.cancelada_profissional, kind: "qty" }, { header: "Canceladas pelo paciente", value: (r) => r.cancelada_paciente, kind: "qty" },
    ...(v ? [{ header: "Ganhos estimados (R$)", value: (r: ReportUnitRow) => r.earned_cents, kind: "money" as const }, { header: "Previsto (R$)", value: (r: ReportUnitRow) => r.forecast_cents, kind: "money" as const }] : []),
  ], s.by_unit);
  const porServico = xlsxSheet<ReportServiceRow>("Por serviço", [
    { header: "Serviço", value: (r) => r.name }, { header: "Consultas", value: (r) => r.total, kind: "qty" }, { header: "Realizadas", value: (r) => r.realizada, kind: "qty" }, { header: "Faltas", value: (r) => r.faltou, kind: "qty" }, { header: "Canceladas", value: (r) => r.canceladas, kind: "qty" },
    ...(v ? [{ header: "Ganhos estimados (R$)", value: (r: ReportServiceRow) => r.earned_cents, kind: "money" as const }] : []),
  ], s.by_service);
  const porDia = xlsxSheet<ReportDayRow>("Por dia", [
    { header: "Dia", value: (r) => dateBRText(r.day) }, { header: "Consultas", value: (r) => r.total, kind: "qty" }, { header: "Realizadas", value: (r) => r.realizada, kind: "qty" }, { header: "Faltas", value: (r) => r.faltou, kind: "qty" }, { header: "Canceladas", value: (r) => r.canceladas, kind: "qty" },
    ...(v ? [{ header: "Ganhos estimados (R$)", value: (r: ReportDayRow) => r.earned_cents, kind: "money" as const }] : []),
  ], s.by_day);
  return [resumo, porLocal, porServico, porDia];
}

export const reportFileName = (from: string, to: string): string => `relatorio-agenda-${from}-a-${to}`;
