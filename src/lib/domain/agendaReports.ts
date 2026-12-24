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
/** Nas tabelas, "consultas" segue a definição do cartão; total = consultas + a_vir + faltas + canceladas. */
export interface ReportUnitRow { id: string | null; name: string; total: number; consultas: number; a_vir: number; realizada: number; faltou: number; cancelada_profissional: number; cancelada_paciente: number; earned_cents: number | null; forecast_cents: number | null }
export interface ReportServiceRow { id: string | null; name: string; total: number; consultas: number; a_vir: number; realizada: number; faltou: number; canceladas: number; earned_cents: number | null }
export interface ReportDayRow { day: string; total: number; consultas: number; a_vir: number; realizada: number; faltou: number; canceladas: number; earned_cents: number | null }
/** Indicadores (Quadro #3428 · C22). null = sem registro ou a pessoa não vê valores. */
export interface ReportIndicators {
  consultas: number; primeiras: number; retornos: number; sem_paciente: number; pacientes: number; voltaram: number; freq_1: number; freq_2: number; freq_3: number;
  return_rate: number | null; median_days: number | null; revenue_cents: number | null; revenue_no_value: number | null; free_count: number | null;
}
export interface ReportMessages { sent: number; answered: number | null; return_cycles: number; recovered: number | null }
export interface ReportWeekdayRow { dow: number; total: number }
export interface ReportSummary {
  can_values: boolean; from: string | null; to: string | null; totals: ReportTotals; indicators: ReportIndicators; messages: ReportMessages;
  by_weekday: ReportWeekdayRow[]; by_unit: ReportUnitRow[]; by_service: ReportServiceRow[]; by_day: ReportDayRow[];
}
export type ReportOrigin = "painel" | "paciente" | "pedido" | "pagina_publica" | "doctoralia" | "planilha";
export interface ReportListRow {
  id: string; starts_at: string; patient_name: string; unit_name: string; service_name: string; professional_name: string; situation: AppointmentSituation; upcoming: boolean; is_return: boolean;
  value_cents: number | null; payment_method: string | null; payment_status: string | null; origin: ReportOrigin;
}
export interface ReportList { can_values: boolean; truncated: boolean; rows: ReportListRow[] }
/** from e to vazios ("") = todas as datas. */
export interface ReportFilters { from: string; to: string; unitId: string | null; professionalId: string | null }

export type PeriodPreset = "7d" | "mes" | "mes_anterior" | "3m" | "12m" | "todas" | "personalizado";
export const PRESET_LABEL: Record<PeriodPreset, string> = { "7d": "Últimos 7 dias", mes: "Este mês", mes_anterior: "Mês anterior", "3m": "3 meses", "12m": "12 meses", todas: "Todas", personalizado: "Personalizado" };
export const isPreset = (v: string | null): v is PeriodPreset => v !== null && Object.prototype.hasOwnProperty.call(PRESET_LABEL, v);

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
  if (preset === "todas") return { from: "", to: "" };
  if (preset === "3m" || preset === "12m") {
    const back = preset === "3m" ? 3 : 12;
    const total = y * 12 + (m - 1) - back; const py2 = Math.floor(total / 12); const pm2 = (total % 12) + 1;
    return { from: addDays(iso(py2, pm2, Math.min(Number(today.slice(8, 10)), lastDay(py2, pm2))), 1), to: today };
  }
  if (preset === "mes") return { from: iso(y, m, 1), to: iso(y, m, lastDay(y, m)) };
  const py = m === 1 ? y - 1 : y; const pm = m === 1 ? 12 : m - 1;
  return { from: iso(py, pm, 1), to: iso(py, pm, lastDay(py, pm)) };
}

export function rangeError(from: string, to: string): string | null {
  if (from === "" && to === "") return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) return "Informe as duas datas do período.";
  if (to < from) return "A data final precisa ser igual ou depois da inicial.";
  return null;
}

export const dateBRText = (isoDate: string): string => isoDate.split("-").reverse().join("/");
export const periodText = (from: string | null, to: string | null): string => (!from || !to ? "Todas as datas" : from === to ? dateBRText(from) : `${dateBRText(from)} a ${dateBRText(to)}`);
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
/** Situação da linha: agendada ou confirmada que já passou é "Sem desfecho". */
export const statusText = (r: Pick<ReportListRow, "situation" | "upcoming">): string => (!r.upcoming && (r.situation === "agendada" || r.situation === "confirmada") ? "Sem desfecho" : situationText(r.situation));
export const ORIGIN_LABEL: Record<ReportOrigin, string> = { painel: "Painel", paciente: "App do paciente", pedido: "Pedido online", pagina_publica: "Página pública", doctoralia: "Doctoralia", planilha: "Planilha importada" };
const PAYMENT_METHOD: Record<string, string> = { pix: "Pix", cartao: "Cartão", dinheiro: "Dinheiro", transferencia: "Transferência", convenio: "Convênio", outro: "Outro" };
const PAYMENT_STATUS: Record<string, string> = { pendente: "pendente", pago: "pago", isento: "isento" };
export function paymentText(method: string | null, status: string | null): string {
  const parts = [method ? PAYMENT_METHOD[method] ?? method : "", status ? PAYMENT_STATUS[status] ?? status : ""].filter(Boolean);
  return parts.join(" · ") || "sem registro";
}

export const NO_DATA = "sem registro";
const WEEKDAYS = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];
export const weekdayRows = (s: ReportSummary): Array<{ name: string; total: number }> => s.by_weekday.map((r) => ({ name: WEEKDAYS[r.dow] ?? "", total: r.total }));
export const frequencyRows = (i: ReportIndicators): Array<{ name: string; total: number }> =>
  i.pacientes > 0 ? [{ name: "Uma vez", total: i.freq_1 }, { name: "Duas vezes", total: i.freq_2 }, { name: "Três ou mais", total: i.freq_3 }] : [];

export type IndicatorKey = "consultas" | "taxa" | "mediana" | "frequencia" | "receita" | "gratis" | "previsto" | "realizadas" | "sem_desfecho" | "faltas" | "canceladas" | "mensagens" | "recuperados";
export interface Indicator { key: IndicatorKey; label: string; value: string; hint?: string }
const int = (n: number) => n.toLocaleString("pt-BR");
const many = (n: number, one: string, more: string) => `${int(n)} ${n === 1 ? one : more}`;
const share = (part: number, whole: number) => rateText(Math.round((part * 1000) / whole) / 10);

/** Os mesmos números e textos na tela, no PDF e na planilha. Sem dado = "sem registro", nunca zero por cento. */
export function indicators(s: ReportSummary): Indicator[] {
  const t = s.totals; const i = s.indicators; const m = s.messages; const v = s.can_values;
  const canceled = canceledCount(t);
  const out: Array<Indicator | null> = [
    { key: "consultas", label: "Consultas", value: int(i.consultas), hint: `${many(i.primeiras, "primeira", "primeiras")} · ${many(i.retornos, "retorno", "retornos")}${t.a_vir > 0 ? ` · ${many(t.a_vir, "ainda vai", "ainda vão")} acontecer` : ""}` },
    { key: "taxa", label: "Taxa de retorno", value: i.return_rate === null ? NO_DATA : rateText(i.return_rate), hint: i.pacientes > 0 ? `${int(i.voltaram)} de ${many(i.pacientes, "paciente", "pacientes")} com 2 ou mais consultas` : "pacientes com 2 ou mais consultas ÷ pacientes atendidos" },
    { key: "mediana", label: "Tempo até voltar (mediana)", value: i.median_days === null ? NO_DATA : `${i.median_days.toLocaleString("pt-BR")} ${i.median_days === 1 ? "dia" : "dias"}`, hint: "entre duas consultas do mesmo paciente" },
    { key: "frequencia", label: "Frequência por paciente", value: i.pacientes > 0 ? `${int(i.freq_1)} / ${int(i.freq_2)} / ${int(i.freq_3)}` : NO_DATA, hint: "uma vez / duas / três ou mais" },
    v ? { key: "receita", label: "Receita estimada", value: i.revenue_cents === null ? NO_DATA : moneyOrDash(i.revenue_cents), hint: i.revenue_no_value ? `${int(i.revenue_no_value)} consulta(s) sem valor ficaram fora` : "soma do valor das consultas" } : null,
    v ? { key: "gratis", label: "Retornos sem cobrança", value: i.free_count === null || i.consultas === 0 ? NO_DATA : int(i.free_count), hint: i.free_count === null || i.consultas === 0 ? "consultas com valor zero ÷ total" : `${share(i.free_count, i.consultas)} das consultas têm valor zero` } : null,
    v ? { key: "previsto", label: "Previsto", value: t.forecast_cents === null ? NO_DATA : moneyOrDash(t.forecast_cents), hint: "agendadas e confirmadas que ainda vão acontecer" } : null,
    { key: "realizadas", label: "Realizadas", value: int(t.realizada), hint: v && t.earned_cents !== null ? `${moneyOrDash(t.earned_cents)} em realizadas` : "marcadas como realizada" },
    { key: "sem_desfecho", label: "Sem desfecho", value: int(t.sem_desfecho), hint: "já passaram sem marcar realizada ou falta" },
    { key: "faltas", label: "Faltas", value: t.realizada + t.faltou > 0 ? int(t.faltou) : NO_DATA, hint: `Taxa de falta ${t.no_show_rate === null ? NO_DATA : rateText(t.no_show_rate)}` },
    { key: "canceladas", label: "Canceladas", value: int(canceled), hint: `${int(t.cancelada_profissional)} pela profissional · ${int(t.cancelada_paciente)} pelo paciente${t.cancel_rate === null ? "" : ` · ${rateText(t.cancel_rate)}`}` },
    { key: "mensagens", label: "Mensagens enviadas", value: m.sent > 0 ? int(m.sent) : NO_DATA, hint: `da clínica toda${m.answered === null ? "" : ` · ${int(m.answered)} respondida(s) no acompanhamento`}` },
    { key: "recuperados", label: "Retornos recuperados", value: m.recovered === null ? NO_DATA : int(m.recovered), hint: m.recovered === null ? "nenhuma mensagem de retorno atrasado no período" : `de ${int(m.return_cycles)} retorno(s) atrasado(s) avisado(s)` },
  ];
  return out.filter((x): x is Indicator => x !== null);
}

/** Por dia vira por mês quando há mais de 62 dias com consulta (lista curta sem perder nada). */
export function periodRows(rows: ReportDayRow[]): { byMonth: boolean; rows: ReportDayRow[] } {
  if (rows.length <= 62) return { byMonth: false, rows };
  const months = new Map<string, ReportDayRow>();
  for (const r of rows) {
    const k = r.day.slice(0, 7); const m = months.get(k);
    if (!m) months.set(k, { ...r, day: k });
    else {
      m.total += r.total; m.consultas += r.consultas; m.a_vir += r.a_vir; m.realizada += r.realizada; m.faltou += r.faltou; m.canceladas += r.canceladas;
      if (r.earned_cents !== null) m.earned_cents = (m.earned_cents ?? 0) + r.earned_cents;
    }
  }
  return { byMonth: true, rows: [...months.values()] };
}
export const monthLabel = (month: string): string => `${month.slice(5, 7)}/${month.slice(0, 4)}`;

export const DEFINITIONS = [
  "Consulta: consulta ou retorno que já passou, sem falta nem cancelamento (as sem desfecho contam). Bloqueios e previsões de retorno não entram.",
  "Retorno: marcada como retorno ou com serviço de retorno; as demais contam como primeira consulta.",
  "Taxa de retorno: pacientes com 2 ou mais consultas no período ÷ pacientes atendidos no período.",
  "Tempo até voltar: mediana dos dias entre duas consultas seguidas do mesmo paciente, dentro do período.",
  "Receita estimada: soma do valor combinado em cada consulta; sem ele, o preço do serviço no local ou o preço padrão. É estimativa da agenda, não o que foi recebido.",
  "Previsto: o mesmo cálculo para consultas agendadas ou confirmadas que ainda vão acontecer.",
  "Retornos sem cobrança: consultas com valor zero ÷ todas as consultas.",
  "Retornos recuperados: retorno atrasado em que o paciente recebeu mensagem do acompanhamento e marcou consulta em até 30 dias.",
  "Taxa de falta: faltas ÷ (realizadas + faltas). Cancelamento: canceladas ÷ todos os agendamentos do período.",
  "Nas tabelas, faltas, canceladas e por vir ficam em colunas próprias e não entram em Consultas. A lista traz todos os agendamentos do período, com o status de cada um.",
  "Os dias seguem o horário de Brasília.",
];
export const definitionsFor = (canValues: boolean): string[] => DEFINITIONS.filter((d) => canValues || !/^(Receita|Previsto|Retornos sem cobrança)/.test(d));

// ───────────── Exportação: uma linha por consulta (sem dado clínico); valor e pagamento só para quem vê valores
export function listColumns(canValues: boolean): ExportColumn<ReportListRow>[] {
  return [
    { header: "Data", value: (r) => dateTimeParts(r.starts_at).date },
    { header: "Hora", value: (r) => dateTimeParts(r.starts_at).time },
    { header: "Paciente", value: (r) => r.patient_name },
    { header: "Serviço", value: (r) => r.service_name },
    { header: "Local", value: (r) => r.unit_name },
    { header: "Profissional", value: (r) => r.professional_name },
    ...(canValues ? [
      { header: "Valor (R$)", value: (r: ReportListRow) => r.value_cents, kind: "money" as const },
      { header: "Pagamento", value: (r: ReportListRow) => paymentText(r.payment_method, r.payment_status) },
    ] : []),
    { header: "Origem", value: (r) => ORIGIN_LABEL[r.origin] ?? r.origin },
    { header: "Status", value: (r) => statusText(r) },
  ];
}

interface KV { a: string; b: string | number | null }
const kv = (a: string, b: string | number | null): KV => ({ a, b });

/** Aba "Resumo": filtros e indicadores, seguida das quebras por local, serviço, dia da semana, frequência e dia. */
export function summarySheets(s: ReportSummary, f: { unitName: string; professionalName: string }): XlsxSheet<unknown>[] {
  const v = s.can_values;
  const head: KV[] = [
    kv("Período", periodText(s.from, s.to)), kv("Local", f.unitName), kv("Profissional", f.professionalName), kv("", null),
    ...indicators(s).map((i) => kv(i.label, i.hint ? `${i.value} (${i.hint})` : i.value)),
    kv("", null), ...definitionsFor(v).map((d) => kv("Como é calculado", d)),
  ];
  const resumo = xlsxSheet<KV>("Resumo", [{ header: "Indicador", value: (r) => r.a }, { header: "Valor", value: (r) => r.b }], head);
  const count = (name: string, title: string, rows: Array<{ name: string; total: number }>) =>
    xlsxSheet<{ name: string; total: number }>(name, [{ header: title, value: (r) => r.name }, { header: "Consultas", value: (r) => r.total, kind: "qty" }], rows);
  const porLocal = xlsxSheet<ReportUnitRow>("Por local", [
    { header: "Local", value: (r) => r.name }, { header: "Consultas", value: (r) => r.consultas, kind: "qty" }, { header: "Por vir", value: (r) => r.a_vir, kind: "qty" }, { header: "Realizadas", value: (r) => r.realizada, kind: "qty" }, { header: "Faltas", value: (r) => r.faltou, kind: "qty" },
    { header: "Canceladas pela profissional", value: (r) => r.cancelada_profissional, kind: "qty" }, { header: "Canceladas pelo paciente", value: (r) => r.cancelada_paciente, kind: "qty" },
    ...(v ? [{ header: "Valor das realizadas (R$)", value: (r: ReportUnitRow) => r.earned_cents, kind: "money" as const }, { header: "Previsto (R$)", value: (r: ReportUnitRow) => r.forecast_cents, kind: "money" as const }] : []),
  ], s.by_unit);
  const porServico = xlsxSheet<ReportServiceRow>("Por serviço", [
    { header: "Serviço", value: (r) => r.name }, { header: "Consultas", value: (r) => r.consultas, kind: "qty" }, { header: "Por vir", value: (r) => r.a_vir, kind: "qty" }, { header: "Realizadas", value: (r) => r.realizada, kind: "qty" }, { header: "Faltas", value: (r) => r.faltou, kind: "qty" }, { header: "Canceladas", value: (r) => r.canceladas, kind: "qty" },
    ...(v ? [{ header: "Valor das realizadas (R$)", value: (r: ReportServiceRow) => r.earned_cents, kind: "money" as const }] : []),
  ], s.by_service);
  const porDia = xlsxSheet<ReportDayRow>("Por dia", [
    { header: "Dia", value: (r) => dateBRText(r.day) }, { header: "Consultas", value: (r) => r.consultas, kind: "qty" }, { header: "Por vir", value: (r) => r.a_vir, kind: "qty" }, { header: "Realizadas", value: (r) => r.realizada, kind: "qty" }, { header: "Faltas", value: (r) => r.faltou, kind: "qty" }, { header: "Canceladas", value: (r) => r.canceladas, kind: "qty" },
    ...(v ? [{ header: "Valor das realizadas (R$)", value: (r: ReportDayRow) => r.earned_cents, kind: "money" as const }] : []),
  ], s.by_day);
  return [resumo, porLocal, porServico, count("Por dia da semana", "Dia da semana", weekdayRows(s)), count("Frequência", "Consultas no período", frequencyRows(s.indicators)), porDia];
}

export const reportFileName = (from: string, to: string): string => (from && to ? `relatorio-agenda-${from}-a-${to}` : "relatorio-agenda-todas");
