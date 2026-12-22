// Transforma o JSON da RPC public.export_patient_report no MODELO do PDF (puro/testável).
// A RPC é a ÚNICA fonte do pacote; aqui só formatamos para a casca (ReportShell/primitivos).
// A4 (obrigatório): quando meta.truncated, expõe um aviso legível para o leitor do relatório.
import type { ReportExportResponse } from "@/lib/api/report";
import { formatNumber } from "@/lib/domain/format";
import { streakLabel } from "@/lib/domain/plural";
import { methodLabel } from "@/lib/domain/anthropometry";
import { vriLevelShortLabel } from "@/lib/domain/vri";
import { lowCoverageNotice } from "@/lib/domain/reportCoverage";
import { adherenceDetail, adherenceValue, AREA_LABEL, type AdherenceAreaRow } from "@/lib/domain/adherenceAreas";
import { averageSessionMinutes, isForgottenSession, recordCoverage, validateWeighings, vriDateText, vriDisplay, type WeighingResult, type WeighingStatus } from "./dataRules";
import { buildPatientReportView, type PatientReportView } from "./patientReportView";
import {
  activityTypeLabel,
  appointmentStatusLabel,
  appointmentTypeLabel,
  muscleGroupLabelSafe,
  muscleStatusLabelSafe,
  weightSourceLabel,
} from "@/lib/domain/reportLabels";

export interface ReportColumn {
  key: string;
  label: string;
  flex?: number;
  align?: "left" | "right" | "center";
}
export interface ReportSectionView {
  key: string;
  title: string;
  table?: { columns: ReportColumn[]; rows: Array<Record<string, string>> };
  kpis?: Array<{ label: string; value: string; sub?: string }>;
  /** Pesagens do período para o gráfico (validadas na traço, inconsistentes como ×, com legenda e nota). Só na seção de peso. */
  chart?: Array<{ date: string; weight: number; source: string }>;
  emptyText?: string;
}
export interface ReportPhotoMeta {
  /** Posição (front/side/back) ou null = sem posição (inclui todas as fotos antigas). */
  pose: string | null;
  takenAt: string | null;
  storagePath: string | null;
  photoUrl: string | null;
}
export interface PatientReportModel {
  patientName: string;
  identity: Array<{ label: string; value: string }>;
  periodLabel: string;
  emittedAt: string;
  clinicName: string;
  recordCount: number;
  truncated: boolean;
  /** A4 — aviso legível quando registros foram omitidos por limite de volume. null quando não truncou. */
  truncationNotice: string | null;
  sections: ReportSectionView[];
  photos: ReportPhotoMeta[];
  /** Números prontos para o layout novo do relatório completo (painéis, matriz de hábitos, linha do tempo). */
  view: PatientReportView;
}

function fmtD(s: unknown): string {
  if (!s || typeof s !== "string") return "";
  const d = new Date(s.length <= 10 ? `${s}T00:00:00` : s);
  if (isNaN(d.getTime())) return "";
  return `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()}`;
}
function num(v: unknown, suffix = ""): string {
  if (v == null || v === "") return "";
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
  return `${Number.isFinite(n) ? formatNumber(n, 2) : String(v)}${suffix}`;
}
const arr = (v: unknown): Array<Record<string, unknown>> => (Array.isArray(v) ? (v as Array<Record<string, unknown>>) : []);
const obj = (v: unknown): Record<string, unknown> | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null);


const STATUS_TEXT: Record<WeighingStatus, string> = { validado: "Validada", inconsistente: "Inconsistente", duplicado: "Duplicada", clinica: "Avaliação clínica" };
const DAY_MS = 24 * 60 * 60 * 1000;
const RECENT_WEEKS = 8; // tabelas semanais/sessões cabem numa página (seção não quebra)
const RECENT_SESSIONS = 8;

const toNum = (v: unknown): number | null => {
  if (v == null || v === "") return null;
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : null;
};
/** Número curto pt-BR, sem zeros à toa: 2 → "2", 2.50 → "2,5" (vírgula decimal em todo o sistema). */
const dec = (n: number, digits = 1): string => formatNumber(Math.round(n * 10 ** digits) / 10 ** digits, digits);
const signed = (n: number, digits = 1): string => {
  const r = Math.round(n * 10 ** digits) / 10 ** digits;
  if (r === 0) return "sem variação";
  return `${r > 0 ? "+" : "−"}${dec(Math.abs(r), digits)}`;
};
const dayMs = (s: string): number => new Date(s.length <= 10 ? `${s}T00:00:00` : s).getTime();
/** Segunda-feira (YYYY-MM-DD) da semana do dia informado — chave estável para agrupar por semana. */
function weekStart(day: string): string {
  const d = new Date(`${day.slice(0, 10)}T00:00:00Z`);
  const dow = (d.getUTCDay() + 6) % 7; // segunda = 0
  return new Date(d.getTime() - dow * DAY_MS).toISOString().slice(0, 10);
}
const fmtWeek = (ymd: string): string => `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}`;
/** Dias corridos do período (inclusive), a partir de meta.from/meta.to. */
function periodDays(from: string, to: string): number {
  const a = dayMs(from);
  const b = dayMs(to);
  if (isNaN(a) || isNaN(b) || b < a) return 0;
  return Math.round((b - a) / DAY_MS) + 1;
}

/**
 * Monta o modelo do relatório a partir do retorno da RPC. `now` injetável para determinismo/testes.
 * `activityDates` (instantes de activity_events do período) faz a cobertura do VRI sair da MESMA fonte do Relatório de Pontos:
 * atividade no app + pesagens + avaliações. Sem ele (lote, prévia), vale a união das seções do relatório.
 */
export function buildPatientReportModel(rpc: ReportExportResponse, now: Date = new Date(), activityDates?: readonly string[]): PatientReportModel {
  const meta = rpc.meta;
  const p = obj(rpc.patient) ?? {};
  const sec = rpc.sections ?? {};
  const clinicName = (obj(p.clinic)?.name as string) || "Clínica";
  const patientName = (p.full_name as string) || "Paciente";
  const periodLabel = `${fmtD(meta.from)} – ${fmtD(meta.to)}`;
  const emittedAt = fmtD(now.toISOString());

  const identity: Array<{ label: string; value: string }> = [
    { label: "Profissional", value: meta.exported_by?.name ?? "" },
    { label: "Clínica", value: clinicName },
    { label: "Período", value: periodLabel },
    { label: "Objetivo", value: (p.goal as string) || "" },
  ];

  const sections: ReportSectionView[] = [];
  const push = (v: ReportSectionView) => sections.push(v);

  // Evolução no período: início → fim do que veio nos dados (peso e % de gordura). Só mostra o que existe.
  {
    // Peso validado pela regra do guia (dataRules.validateWeighings): pesagem inconsistente ou duplicada fica fora da
    // variação; peso inicial = avaliação clínica do período, senão a 1ª pesagem validada.
    const wv = validateWeighings(
      arr(sec.weight)
        .map((x) => ({ date: String(x.measured_at ?? "").slice(0, 10), weight: toNum(x.weight_kg), source: (x.source as string | null) ?? "app" }))
        .filter((x): x is { date: string; weight: number; source: string } => /^\d{4}-\d{2}-\d{2}$/.test(x.date) && x.weight != null),
    );
    const w = wv.items;
    const a = arr(sec.anthropometry)
      .map((x) => ({ at: dayMs(String(x.assessed_at)), fat: toNum(x.body_fat_pct) }))
      .filter((x) => !isNaN(x.at))
      .sort((p, q) => p.at - q.at);
    const fats = a.filter((x): x is { at: number; fat: number } => x.fat != null);
    const kpis: Array<{ label: string; value: string; sub?: string }> = [];
    const fora = wv.inconsistent.length + wv.duplicates.length;
    const atual = toNum(p.current_weight) ?? wv.current?.weight ?? null;
    if (wv.delta !== null && wv.start && wv.current)
      kpis.push({
        label: "Peso",
        value: `${dec(atual ?? wv.current.weight)} kg`,
        sub: `${signed(wv.delta)} kg no período, desde ${dec(wv.start.weight)} kg em ${fmtD(wv.start.date)}${wv.inconsistent.length ? `. ${wv.inconsistent.length === 1 ? "1 pesagem inconsistente fora" : `${wv.inconsistent.length} pesagens inconsistentes fora`} do cálculo` : ""}`,
      });
    else if (wv.current) kpis.push({ label: "Peso", value: `${dec(atual ?? wv.current.weight)} kg`, sub: wv.items.length === 1 ? "1 registro" : undefined });
    if (fats.length >= 2) kpis.push({ label: "% Gordura", value: `${dec(fats[fats.length - 1].fat)}%`, sub: `${signed(fats[fats.length - 1].fat - fats[0].fat)} p.p. desde ${dec(fats[0].fat)}%` });
    else if (fats.length === 1) kpis.push({ label: "% Gordura", value: `${dec(fats[0].fat)}%`, sub: "1 avaliação" });
    if (w.length || a.length)
      kpis.push({
        label: "Medições",
        value: fora ? `${wv.validated.length + wv.clinical.length} de ${w.length} pesagens validadas` : `${w.length} ${w.length === 1 ? "pesagem" : "pesagens"}`,
        sub: `${a.length} ${a.length === 1 ? "avaliação" : "avaliações"}`,
      });
    if (kpis.length) push({ key: "evolution", title: "Evolução no período", kpis });
  }

  if ("weight" in sec) {
    const raw = arr(sec.weight);
    const wv = validateWeighings(
      raw.map((x) => ({ date: String(x.measured_at ?? "").slice(0, 10), weight: toNum(x.weight_kg) ?? NaN, source: (x.source as string | null) ?? "app" })),
    );
    // Situação por pesagem, na ordem recebida: a linha inconsistente aparece marcada e não entra na variação.
    const byDate = new Map<string, WeighingResult[]>();
    for (const r of wv.items) byDate.set(`${r.date}|${r.weight}`, [...(byDate.get(`${r.date}|${r.weight}`) ?? []), r]);
    const statusOf = (r: WeighingResult | undefined): string => (!r ? "" : STATUS_TEXT[r.status] + (r.reason ? `: ${r.reason}` : ""));
    const flagged = wv.inconsistent.length + wv.duplicates.length > 0;
    const rows = raw.map((w) => {
      const hit = byDate.get(`${String(w.measured_at ?? "").slice(0, 10)}|${toNum(w.weight_kg)}`)?.shift();
      return { date: fmtD(w.measured_at), weight: num(w.weight_kg, " kg"), source: weightSourceLabel(w.source as string), ...(flagged ? { status: statusOf(hit) } : {}) };
    });
    const columns: ReportColumn[] = [{ key: "date", label: "Data" }, { key: "weight", label: "Peso", align: "right" }, { key: "source", label: "Origem" }];
    if (flagged) columns.push({ key: "status", label: "Situação", flex: 2 });
    const chart = raw
      .map((x) => ({ date: String(x.measured_at ?? "").slice(0, 10), weight: toNum(x.weight_kg), source: (x.source as string | null) ?? "app" }))
      .filter((x): x is { date: string; weight: number; source: string } => /^\d{4}-\d{2}-\d{2}$/.test(x.date) && x.weight != null);
    push(rows.length
      ? { key: "weight", title: "Peso", ...(chart.length ? { chart } : {}), table: { columns, rows } }
      : { key: "weight", title: "Peso", emptyText: "Sem registros de peso no período." });
  }
  if ("anthropometry" in sec) {
    const rows = arr(sec.anthropometry).map((a) => ({ date: fmtD(a.assessed_at), method: methodLabel(a.method as string), weight: num(a.weight, " kg"), fat: num(a.body_fat_pct, "%") }));
    push(rows.length
      ? { key: "anthropometry", title: "Antropometria e composição", table: { columns: [{ key: "date", label: "Data" }, { key: "method", label: "Método" }, { key: "weight", label: "Peso", align: "right" }, { key: "fat", label: "% Gordura", align: "right" }], rows } }
      : { key: "anthropometry", title: "Antropometria e composição", emptyText: "Sem avaliações no período." });
  }
  if ("adherence" in sec) {
    const a = obj(sec.adherence);
    // Cobertura real do VRI: dias distintos com qualquer registro no período (peso, avaliação, água, sono, suplemento, treino, atividade).
    const recordDates: unknown[] = activityDates
      ? [...activityDates, ...arr(sec.weight).map((x) => x.measured_at), ...arr(sec.anthropometry).map((x) => x.assessed_at)]
      : [
          ...arr(sec.weight).map((x) => x.measured_at),
          ...arr(sec.anthropometry).map((x) => x.assessed_at),
          ...arr(sec.hydration).map((x) => x.day),
          ...arr(sec.sleep).map((x) => x.day),
          ...arr(sec.supplement_intakes).filter((x) => (toNum(x.taken) ?? 0) > 0).map((x) => x.day),
          ...arr(sec.workout_execution).map((x) => x.performed_on),
          ...arr(sec.timeline).map((x) => x.created_at),
        ];
    const cov = recordCoverage(recordDates.filter((d): d is string => typeof d === "string"), String(meta.from).slice(0, 10), String(meta.to).slice(0, 10));
    const score = a ? toNum(a.score) : null;
    const vri = score != null ? vriDisplay(score, a!.level as string, cov) : null;
    push(vri
      ? { key: "adherence", title: "VRI", kpis: [
          { label: "VRI", value: `${vri.scoreText} de 100`, sub: [vriDateText(a!.calculated_at as string), vri.tag, vri.coverageText].filter(Boolean).join(" · ") || undefined },
          ...(vri.downgraded ? [] : [{ label: "Nível", value: vriLevelShortLabel(a!.level as string) }]),
          { label: "Sequência", value: a!.streak == null ? "" : streakLabel(Number(a!.streak)) },
        ] }
      : { key: "adherence", title: "VRI", emptyText: "VRI não registrado no período." });
    const areas = arr(a?.areas) as unknown as AdherenceAreaRow[];
    if (areas.length)
      push({ key: "adherence_areas", title: "Adesão ao plano no período", table: {
        columns: [{ key: "area", label: "Área" }, { key: "value", label: "Adesão", align: "right" }, { key: "detail", label: "Feito e cobertura", flex: 3 }],
        rows: areas.map((r) => ({ area: AREA_LABEL[r.area] ?? r.area, value: adherenceValue(r), detail: adherenceDetail(r) })),
      } });
  }
  // A ficha de treino (workout_plan) NÃO entra: o relatório mostra evolução, não a ficha (BUG-05).
  if ("nutrition_plan" in sec) {
    const np = obj(sec.nutrition_plan);
    const meals = arr(np?.meals);
    push(np
      ? { key: "nutrition_plan", title: `Plano alimentar${np.title ? `: ${np.title}` : ""}`, table: {
          columns: [{ key: "time", label: "Horário" }, { key: "name", label: "Refeição" }, { key: "cal", label: "Calorias", align: "right" }],
          rows: meals.map((m) => ({ time: (m.time as string) || "", name: (m.name as string) || "", cal: num(m.calories, " kcal") })),
        } }
      : { key: "nutrition_plan", title: "Plano alimentar", emptyText: "Sem plano alimentar ativo." });
  }
  if ("supplements" in sec) {
    const rows = arr(sec.supplements).map((x) => ({
      name: (x.name as string) || "",
      kind: x.kind === "medication" ? "Medicamento" : "Suplemento",
      dose: (x.dose as string) || "",
      time: (x.time_label as string) || "",
      brand: (x.brand as string) || "",
      reminder: typeof x.reminder_time === "string" && x.reminder_time ? x.reminder_time.slice(0, 5) : "",
    }));
    push(rows.length
      ? { key: "supplements", title: "Suplementos e medicamentos", table: { columns: [{ key: "name", label: "Nome" }, { key: "kind", label: "Tipo" }, { key: "dose", label: "Dose" }, { key: "brand", label: "Marca" }, { key: "time", label: "Momento" }, { key: "reminder", label: "Lembrete", align: "right" }], rows } }
      : { key: "supplements", title: "Suplementos e medicamentos", emptyText: "Sem suplementos ou medicamentos." });
  }
  if ("recovery" in sec) {
    const rows = arr(sec.recovery).map((r) => ({ muscle: muscleGroupLabelSafe(r.muscle_group as string), status: muscleStatusLabelSafe(r.status as string), last: fmtD(r.last_trained_at) }));
    push(rows.length
      ? { key: "recovery", title: "Recuperação muscular", table: { columns: [{ key: "muscle", label: "Grupo" }, { key: "status", label: "Estado" }, { key: "last", label: "Último treino" }], rows } }
      : { key: "recovery", title: "Recuperação muscular", emptyText: "Sem dados de recuperação." });
  }
  const nDays = periodDays(meta.from, meta.to);

  if ("workout_execution" in sec) {
    const list = arr(sec.workout_execution);
    if (list.length) {
      const durs = list.map((e) => toNum(e.total_duration_min)).filter((n): n is number => n != null);
      const perWeek = nDays > 0 ? list.length / (nDays / 7) : null;
      const kpis: Array<{ label: string; value: string; sub?: string }> = [{ label: "Treinos concluídos", value: String(list.length) }];
      const media = averageSessionMinutes(durs);
      if (media != null) kpis.push({ label: "Duração média", value: `${media} min` });
      if (perWeek != null) kpis.push({ label: "Frequência", value: `${dec(perWeek)}/semana`, sub: `em ${nDays} dias` });
      const recent = [...list].sort((a, b) => dayMs(String(b.performed_on)) - dayMs(String(a.performed_on))).slice(0, RECENT_SESSIONS);
      push({
        key: "workout_execution",
        title: "Execução de treino",
        kpis,
        table: {
          columns: [{ key: "date", label: "Data" }, { key: "name", label: "Treino" }, { key: "dur", label: "Duração", align: "right" }],
          rows: recent.map((e) => ({ date: fmtD(e.performed_on), name: (e.workout_name as string) || "", dur: num(e.total_duration_min, " min") + (isForgottenSession(toNum(e.total_duration_min)) ? " · esquecida aberta" : "") })),
        },
      });
    } else {
      push({ key: "workout_execution", title: "Execução de treino", emptyText: "Sem execuções no período." });
    }
  }

  if ("hydration" in sec) {
    const days = arr(sec.hydration)
      .map((h) => ({ day: String(h.day ?? ""), liters: toNum(h.liters) }))
      .filter((h): h is { day: string; liters: number } => h.day !== "" && h.liters != null);
    if (days.length) {
      const total = days.reduce((a, h) => a + h.liters, 0);
      const best = days.reduce((a, h) => (h.liters > a.liters ? h : a), days[0]);
      const weeks = new Map<string, { sum: number; n: number }>();
      for (const h of days) {
        const k = weekStart(h.day);
        const w = weeks.get(k) ?? { sum: 0, n: 0 };
        w.sum += h.liters;
        w.n += 1;
        weeks.set(k, w);
      }
      const rows = [...weeks.entries()]
        .sort(([a], [b]) => (a < b ? -1 : 1))
        .slice(-RECENT_WEEKS)
        .map(([k, w]) => ({ week: fmtWeek(k), avg: `${dec(w.sum / w.n)} L`, days: String(w.n) }));
      push({
        key: "hydration",
        title: "Hidratação",
        kpis: [
          { label: "Média por dia registrado", value: `${dec(total / days.length)} L`, sub: lowCoverageNotice(days.length, nDays) ?? undefined },
          { label: "Dias com registro", value: nDays > 0 ? `${days.length} de ${nDays}` : String(days.length) },
          { label: "Melhor dia", value: `${dec(best.liters)} L`, sub: fmtD(best.day) },
        ],
        table: { columns: [{ key: "week", label: "Semana de" }, { key: "avg", label: "Média/dia", align: "right" }, { key: "days", label: "Dias com registro", align: "right" }], rows },
      });
    } else {
      push({ key: "hydration", title: "Hidratação", emptyText: "Sem registros de água no período." });
    }
  }

  if ("sleep" in sec) {
    const nights = arr(sec.sleep)
      .map((r) => ({ day: String(r.day ?? ""), hours: toNum(r.hours), quality: toNum(r.quality) }))
      .filter((r): r is { day: string; hours: number; quality: number | null } => r.day !== "" && r.hours != null);
    if (nights.length) {
      const avg = nights.reduce((a, r) => a + r.hours, 0) / nights.length;
      const best = nights.reduce((a, r) => (r.hours > a.hours ? r : a), nights[0]);
      const rated = nights.filter((r) => r.quality != null);
      const kpis: Array<{ label: string; value: string; sub?: string }> = [
        { label: "Média por noite registrada", value: `${dec(avg)} h`, sub: lowCoverageNotice(nights.length, nDays) ?? undefined },
        { label: "Noites com registro", value: nDays > 0 ? `${nights.length} de ${nDays}` : String(nights.length) },
        { label: "Maior sono", value: `${dec(best.hours)} h`, sub: fmtD(best.day) },
      ];
      if (rated.length) kpis.push({ label: "Qualidade média", value: dec(rated.reduce((a, r) => a + (r.quality as number), 0) / rated.length), sub: "escala de 1 a 5" });
      const weeks = new Map<string, { sum: number; n: number }>();
      for (const r of nights) {
        const k = weekStart(r.day);
        const w = weeks.get(k) ?? { sum: 0, n: 0 };
        w.sum += r.hours;
        w.n += 1;
        weeks.set(k, w);
      }
      const rows = [...weeks.entries()]
        .sort(([a], [b]) => (a < b ? -1 : 1))
        .slice(-RECENT_WEEKS)
        .map(([k, w]) => ({ week: fmtWeek(k), avg: `${dec(w.sum / w.n)} h`, days: String(w.n) }));
      push({
        key: "sleep",
        title: "Sono",
        kpis,
        table: { columns: [{ key: "week", label: "Semana de" }, { key: "avg", label: "Média/noite", align: "right" }, { key: "days", label: "Noites com registro", align: "right" }], rows },
      });
    } else {
      push({ key: "sleep", title: "Sono", emptyText: "Sem registros de sono no período." });
    }
  }

  if ("supplement_intakes" in sec) {
    const days = arr(sec.supplement_intakes)
      .map((i) => ({ day: String(i.day ?? ""), taken: toNum(i.taken), total: toNum(i.total), possible: toNum(i.possible) }))
      .filter((i): i is { day: string; taken: number; total: number | null; possible: number | null } => i.day !== "" && i.taken != null);
    if (days.length) {
      const taken = days.reduce((a, i) => a + i.taken, 0);
      // Denominador: `possible` da RPC = por suplemento, só os dias da vigência ∩ período (sem vigência = desde o cadastro).
      // Respostas antigas (sem `possible`) caem no cálculo anterior: maior total × dias do período.
      const rpcPossible = Math.max(0, ...days.map((i) => i.possible ?? 0));
      const hasPossible = days.some((i) => i.possible != null);
      const supplementsCount = Math.max(0, ...days.map((i) => i.total ?? 0));
      const possible = hasPossible ? rpcPossible : supplementsCount * nDays;
      const kpis: Array<{ label: string; value: string; sub?: string }> = [
        possible > 0 ? { label: "Doses marcadas", value: String(taken), sub: `de ${possible} possíveis` } : { label: "Doses marcadas", value: String(taken) },
      ];
      kpis.push({ label: "Dias com marcação", value: nDays > 0 ? `${days.length} de ${nDays}` : String(days.length), sub: lowCoverageNotice(days.length, nDays) ?? undefined });
      const weeks = new Map<string, { taken: number; n: number }>();
      for (const i of days) {
        const k = weekStart(i.day);
        const w = weeks.get(k) ?? { taken: 0, n: 0 };
        w.taken += i.taken;
        w.n += 1;
        weeks.set(k, w);
      }
      const rows = [...weeks.entries()]
        .sort(([a], [b]) => (a < b ? -1 : 1))
        .slice(-RECENT_WEEKS)
        .map(([k, w]) => ({ week: fmtWeek(k), taken: String(w.taken), days: String(w.n) }));
      push({
        key: "supplement_intakes",
        title: "Suplementação",
        kpis,
        table: { columns: [{ key: "week", label: "Semana de" }, { key: "taken", label: "Doses marcadas", align: "right" }, { key: "days", label: "Dias com marcação", align: "right" }], rows },
      });
    } else {
      push({ key: "supplement_intakes", title: "Suplementação", emptyText: "Sem marcações de suplementos no período." });
    }
  }

  if ("documents" in sec) {
    // Só exames: contratos e outros anexos não entram no relatório. A data é a do exame; sem ela, a do envio.
    const rows = arr(sec.documents)
      .filter((d) => d.kind === "exam")
      .map((d) => ({ date: fmtD(d.exam_date || d.uploaded_at), title: (d.title as string) || "Exame sem nome" }));
    push(rows.length
      ? { key: "documents", title: "Exames", table: { columns: [{ key: "date", label: "Data do exame" }, { key: "title", label: "Exame", flex: 3 }], rows } }
      : { key: "documents", title: "Exames", emptyText: "Sem exames no período." });
  }
  if ("appointments" in sec) {
    const rows = arr(sec.appointments).map((a) => ({ date: fmtD(a.starts_at), title: (a.title as string) || "", type: appointmentTypeLabel(a.type as string), status: appointmentStatusLabel(a.status as string) }));
    push(rows.length
      ? { key: "appointments", title: "Consultas", table: { columns: [{ key: "date", label: "Data" }, { key: "title", label: "Título" }, { key: "type", label: "Tipo" }, { key: "status", label: "Status" }], rows } }
      : { key: "appointments", title: "Consultas", emptyText: "Sem consultas no período." });
  }
  if ("achievements" in sec) {
    const rows = arr(sec.achievements).map((a) => ({ date: fmtD(a.unlocked_at), title: (a.title as string) || (a.code as string) || "" }));
    push(rows.length
      ? { key: "achievements", title: "Conquistas", table: { columns: [{ key: "date", label: "Data" }, { key: "title", label: "Conquista" }], rows } }
      : { key: "achievements", title: "Conquistas", emptyText: "Sem conquistas no período." });
  }
  if ("timeline" in sec) {
    const rows = arr(sec.timeline).map((t) => ({ date: fmtD(t.created_at), type: activityTypeLabel(t.type as string) }));
    push(rows.length
      ? { key: "timeline", title: "Atividades", table: { columns: [{ key: "date", label: "Data" }, { key: "type", label: "Evento" }], rows } }
      : { key: "timeline", title: "Atividades", emptyText: "Sem atividades no período." });
  }

  // Ordem de leitura do período: evolução → dados corporais → treino → alimentação/água → suplementos → adesão.
  const ORDER = ["evolution", "weight", "anthropometry", "workout_execution", "nutrition_plan", "hydration", "sleep", "supplements", "supplement_intakes", "adherence_areas", "adherence", "recovery", "documents", "appointments", "achievements", "timeline"];
  const rank = (k: string) => { const i = ORDER.indexOf(k); return i === -1 ? ORDER.length : i; };
  sections.sort((a, b) => rank(a.key) - rank(b.key));

  const photos: ReportPhotoMeta[] = arr(sec.photos).map((ph) => ({
    pose: (ph.pose as string) ?? null,
    takenAt: (ph.taken_at as string) ?? null,
    storagePath: (ph.storage_path as string) ?? null,
    photoUrl: (ph.photo_url as string) ?? null,
  }));

  return {
    patientName,
    identity,
    periodLabel,
    emittedAt,
    clinicName,
    recordCount: meta.record_count ?? 0,
    truncated: Boolean(meta.truncated),
    truncationNotice: meta.truncated
      ? `Alguns registros foram omitidos por limite de volume. Período: ${periodLabel}. Refine o período para um relatório completo.`
      : null,
    sections,
    photos,
    view: buildPatientReportView(rpc, activityDates),
  };
}
