/**
 * Dados SINTÉTICOS da paciente fictícia «Mariana Teste» para a pré-visualização dos PDFs
 * (npm run pdf:preview). Nada aqui vem de paciente real. Cobre os casos que o redesign precisa
 * provar: pesagem inconsistente e duplicada, bioimpedância, hábitos com cobertura parcial,
 * treino com séries e um exercício sem séries, plano alimentar com opções e documentos clínicos.
 */

import { reportExtras, rowExtras } from "@/lib/domain/agendaReports.fixtures";
import type { DocFull } from "@/lib/api/clinicalDocs";
import type { ReportExportResponse } from "@/lib/api/report";
import type { ClosingRow, StatementItem } from "@/lib/domain/finClosing";
import type { IssuedExamBlock } from "@/lib/domain/examRequest";
import type { PlanSource } from "@/lib/domain/carePlan/types";
import type { ReportColumn, Row } from "@/lib/domain/stockReports";
import type { ReportList, ReportSummary } from "@/lib/domain/agendaReports";
import type { ClosingTotals, StatementView } from "@/lib/api/finClosing";
import type { PdocHeader } from "@/lib/api/patientDocs";
import type { EncounterPdfData } from "@/lib/clinical/pdfModel";
import type { BodyAssessment, WeightPoint } from "@/types/db";
import type { EvolutionReportData } from "../EvolutionReport";
import type { PointsReportData } from "../PointsReport";
import type { HistoryPrintData } from "../historyPrintModel";
import type { NutritionPdfMeal, PlanPdfContext, WorkoutPdfDay } from "../PlanPdfs";

export const NOW_ISO = "2026-12-16";
export const PATIENT = "Mariana Teste";
export const CLINIC = "Clínica Teste Vertexa";
export const PROFESSIONAL = "Dra. Juliana Teste";
export const REGISTRY = "CRM-SP 000000";

/** Cor cadastrada da clínica (white-label). O harness aceita PDF_PREVIEW_BRAND=none para testar sem cor. */
export const BRAND_COLOR = process.env.PDF_PREVIEW_BRAND === "none" ? null : (process.env.PDF_PREVIEW_BRAND ?? "#FF6200");

// ----------------------------------------------------------------------------- imagem sintética
const crcTable = (() => {
  const t: number[] = [];
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
const crc32 = (buf: Uint8Array): number => {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const u32 = (n: number): number[] => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const ascii = (t: string): number[] => [...t].map((c) => c.charCodeAt(0));
const chunk = (type: string, data: number[]): number[] => {
  const td = [...ascii(type), ...data];
  return [...u32(data.length), ...td, ...u32(crc32(Uint8Array.from(td)))];
};
/** zlib "stored" (sem compressão): roda igual no Node e no navegador, sem node:zlib. */
const zlibStored = (raw: Uint8Array): number[] => {
  const out: number[] = [0x78, 0x01];
  for (let i = 0; i < raw.length; i += 65535) {
    const part = raw.subarray(i, i + 65535);
    const last = i + 65535 >= raw.length ? 1 : 0;
    out.push(last, part.length & 255, part.length >> 8, ~part.length & 255, (~part.length >> 8) & 255, ...part);
  }
  let a = 1, b = 0;
  for (const v of raw) { a = (a + v) % 65521; b = (b + a) % 65521; }
  return [...out, ...u32(((b << 16) | a) >>> 0)];
};

/** PNG cinza com uma silhueta simples (sem foto real), como data URI. */
export function syntheticPhoto(shade = 200, w = 240, h = 320): string {
  const raw = new Uint8Array((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) {
    const row = y * (w * 3 + 1);
    raw[row] = 0;
    for (let x = 0; x < w; x++) {
      const head = (x - w / 2) ** 2 + (y - h * 0.18) ** 2 < (h * 0.07) ** 2;
      const body = Math.abs(x - w / 2) < w * 0.17 && y > h * 0.27 && y < h * 0.9;
      const v = head || body ? shade - 90 : shade;
      raw[row + 1 + x * 3] = v;
      raw[row + 2 + x * 3] = v;
      raw[row + 3 + x * 3] = v;
    }
  }
  const png = Uint8Array.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    ...chunk("IHDR", [...u32(w), ...u32(h), 8, 2, 0, 0, 0]),
    ...chunk("IDAT", zlibStored(raw)),
    ...chunk("IEND", []),
  ]);
  let bin = "";
  for (let i = 0; i < png.length; i += 0x8000) bin += String.fromCharCode(...png.subarray(i, i + 0x8000));
  return `data:image/png;base64,${btoa(bin)}`;
}

// ----------------------------------------------------------------------------- pesagens
/** Série com 1 avaliação clínica, 1 duplicada (05/10) e 1 inconsistente (02/11: 80,8 para 69,0 em 28 dias). */
export const WEIGHT_POINTS: WeightPoint[] = [
  { date: "2026-09-21T10:00:00Z", weight: 82.0, source: "assessment", method: "bioimpedancia" },
  { date: "2026-09-23T10:00:00Z", weight: 81.5, source: "app", method: null },
  { date: "2026-10-05T09:00:00Z", weight: 80.8, source: "app", method: null },
  { date: "2026-10-05T09:05:00Z", weight: 80.8, source: "app", method: null },
  { date: "2026-11-02T08:00:00Z", weight: 69.0, source: "app", method: null },
  { date: "2026-11-16T08:00:00Z", weight: 79.6, source: "app", method: null },
  { date: "2026-12-07T08:00:00Z", weight: 78.9, source: "app", method: null },
];

export const ASSESSMENTS: BodyAssessment[] = [
  {
    id: "a1", patient_id: "p1", professional_id: "pr1", assessed_at: "2026-09-21T10:00:00Z", method: "bioimpedancia", weight: 82.0, body_fat_pct: 33.4,
    measurements: { cintura: 88, quadril: 104, abdomen: 94, braco: 31, coxa: 60 }, document_url: null, created_at: "2026-09-21T10:00:00Z",
  },
  {
    id: "a2", patient_id: "p1", professional_id: "pr1", assessed_at: "2026-12-07T10:00:00Z", method: "bioimpedancia", weight: 78.9, body_fat_pct: 30.9,
    measurements: { cintura: 84, quadril: 102, abdomen: 90, braco: 30, coxa: 59 }, document_url: null, created_at: "2026-12-07T10:00:00Z",
  },
];

// ----------------------------------------------------------------------------- 02 evolução
export function evolutionData(): EvolutionReportData {
  const before = syntheticPhoto(205);
  const after = syntheticPhoto(190);
  return {
    patientName: PATIENT, goal: "Reduzir gordura e ganhar condicionamento", sex: "F", heightCm: 165, professionalName: PROFESSIONAL, professionalType: "doctor",
    clinicName: CLINIC, brand: { logoUri: null, color: BRAND_COLOR }, periodLabel: "21/09/2026 – 16/12/2026", emittedAt: "16 de dez. de 2026",
    startWeight: 82.0, currentWeight: 78.9, targetWeight: 72, adherence: { score: 92, level: "alta", streak: 4, weeklyRate: 71, coverage: { daysWith: 31, days: 87 } },
    weightPoints: WEIGHT_POINTS, assessments: ASSESSMENTS,
    photos: [
      { label: "Frente", beforeUri: before, beforeCaption: "21/09/2026", afterUri: after, afterCaption: "07/12/2026" },
      { label: "Costas", beforeUri: before, beforeCaption: "21/09/2026", afterUri: null, afterCaption: "sem foto" },
    ],
  };
}

// ----------------------------------------------------------------------------- 03 pontos
export function pointsData(): PointsReportData {
  return {
    patientName: PATIENT, goal: "Reduzir gordura e ganhar condicionamento", clinicName: CLINIC, emittedAt: "16 de dez. de 2026",
    points: {
      from: "2026-12-10", to: "2026-12-16", week_start: "2026-12-14", vri: 92, streak: 4,
      goals: [
        { area: "treino", label: "Treino", done: 4, expected: 4, unit: "treinos", status: "cumprida" },
        { area: "dieta", label: "Dieta", done: 14, expected: 28, unit: "refeições", status: "em_andamento" },
        { area: "remedios", label: "Remédios", done: 0, expected: 7, unit: "doses", status: "sem_registro" },
      ],
      goals_met: 1, goals_total: 3,
      strong: { area: "treino", text: "Treinos consistentes: 14 de 16 treinos nas últimas 4 semanas." }, strong_empty: null,
      improve: { area: "remedios", text: "Remédios: ainda não há registro nos últimos 7 dias. Quando der, marque no app para a equipe acompanhar." }, improve_empty: null,
      note: { body: "Cada registro conta. Traga suas dúvidas no retorno e vamos montar o próximo passo.", author: PROFESSIONAL, date: "2026-12-15" },
    },
  };
}

// ----------------------------------------------------------------------------- 01 relatório do paciente / 11 lote
export function patientRpc(name = PATIENT): ReportExportResponse {
  const days = (n: number, f: (i: number) => Record<string, unknown>) => Array.from({ length: n }, (_, i) => f(i));
  const d = (i: number) => `2026-12-${String(i + 1).padStart(2, "0")}`;
  return {
    meta: {
      patient_id: "p-teste", from: "2026-09-21", to: "2026-12-16",
      sections: ["identity", "weight", "anthropometry", "adherence", "nutrition_plan", "supplements", "recovery", "workout_execution", "hydration", "sleep", "documents", "appointments"],
      record_count: 64, truncated: false, generated_at: "2026-12-16T12:00:00Z", exported_by: { profile_id: "pr1", name: PROFESSIONAL },
    },
    patient: { full_name: name, goal: "Reduzir gordura e ganhar condicionamento", clinic: { id: "c1", name: CLINIC } },
    sections: {
      weight: WEIGHT_POINTS.map((w) => ({ measured_at: w.date.slice(0, 10), weight_kg: w.weight, source: w.source })),
      anthropometry: ASSESSMENTS.map((a) => ({ assessed_at: a.assessed_at?.slice(0, 10), method: a.method, weight: a.weight, body_fat_pct: a.body_fat_pct })),
      adherence: { score: 92, level: "alta", streak: 4, weekly_completion_rate: 71 },
      timeline: [{ created_at: "2026-12-01T12:00:00Z", type: "workout_completed" }, { created_at: "2026-12-02T12:00:00Z", type: "weight_logged" }],
      nutrition_plan: { title: "Plano de 1.800 kcal", meals: [{ time: "07:30", name: "Café da manhã", calories: 420 }, { time: "12:30", name: "Almoço", calories: 650 }, { time: "20:00", name: "Jantar", calories: 540 }] },
      supplements: [{ name: "Whey protein", kind: "supplement", dose: "30 g", time_label: "Pós-treino", brand: "Marca de teste", reminder_time: "18:30:00" }, { name: "Vitamina D", kind: "medication", dose: "2.000 UI", time_label: "Manhã", brand: null, reminder_time: null }],
      recovery: [{ muscle_group: "chest", status: "recovered", last_trained_at: "2026-12-10" }, { muscle_group: "quads", status: "recovering", last_trained_at: "2026-12-14" }],
      workout_execution: days(9, (i) => ({ performed_on: `2026-11-${String(i * 3 + 1).padStart(2, "0")}`, workout_name: ["Treino A", "Treino B", "Treino C"][i % 3], total_duration_min: 48 + i })),
      hydration: days(7, (i) => ({ day: d(i + 8), liters: [2.1, 1.8, 2.4, 2.2, 0.9, 2.6, 2.3][i] })),
      sleep: days(7, (i) => ({ day: d(i + 8), hours: [7.2, 6.4, 5.5, 7.8, 8.1, 5.9, 7.0][i], quality: [4, 3, 2, 4, 5, 3, 4][i] })),
      documents: [{ uploaded_at: "2026-11-20", kind: "exam", title: "Hemograma completo" }],
      appointments: [{ starts_at: "2026-12-07T13:00:00Z", title: "Consulta de retorno", type: "consulta", status: "realizada" }],
    },
  };
}

// ----------------------------------------------------------------------------- 04/05 planos
export function planCtx(): PlanPdfContext {
  return { brand: { logoUri: null, color: BRAND_COLOR }, clinicName: CLINIC, patientName: PATIENT, professionalName: PROFESSIONAL, emittedIso: NOW_ISO };
}
export const WORKOUT_DAYS: WorkoutPdfDay[] = [
  {
    letter: "A", name: "Peito, ombro e tríceps", minutes: 55,
    exercises: [
      { name: "Supino reto com barra", sets: 4, reps: 8, load_kg: 30, rest_seconds: 90, notes: "Desça devagar, 3 segundos", groups: ["Peito"] },
      { name: "Desenvolvimento com halteres", sets: 3, reps: "10-12", load_kg: 10, rest_seconds: 60, notes: null, groups: ["Ombros"] },
      { name: "Tríceps na polia", sets: 3, reps: 12, load_kg: null, rest_seconds: 60, notes: null, groups: ["Tríceps"] },
      { name: "Alongamento final", sets: null, reps: null, load_kg: null, rest_seconds: null, notes: "Exercício sem séries cadastradas" },
    ],
  },
  {
    letter: "B", name: "Costas e bíceps", minutes: 50,
    exercises: [
      { name: "Puxada frontal", sets: 4, reps: 10, load_kg: 35, rest_seconds: 75, notes: null, groups: ["Dorsais"] },
      { name: "Remada curvada", sets: 3, reps: 10, load_kg: 25, rest_seconds: 75, notes: null, groups: ["Dorsais"] },
      { name: "Rosca direta", sets: 3, reps: 12, load_kg: 12, rest_seconds: 60, notes: null, groups: ["Bíceps"] },
    ],
  },
];
export const MEALS: NutritionPdfMeal[] = [
  { time: "07:30", name: "Café da manhã", items: ["2 ovos mexidos", "1 fatia de pão integral", "1 fruta"], calories: 420, options: [{ items: ["Iogurte natural 170 g", "Aveia 30 g", "Banana"], calories: 330 }, { items: ["Tapioca com queijo branco", "Café sem açúcar"], calories: 310 }] },
  { time: "12:30", name: "Almoço", items: ["Arroz 4 colheres", "Feijão 1 concha", "Frango grelhado 120 g", "Salada à vontade"], calories: 650, options: [] },
  { time: "16:00", name: "Lanche da tarde", items: ["1 maçã", "Castanhas 20 g"], calories: null, options: [] },
  { time: "20:00", name: "Jantar", items: ["Omelete de 3 ovos", "Legumes no vapor"], calories: 540, options: [{ items: ["Sopa de legumes com frango"], calories: 420 }] },
];

// ----------------------------------------------------------------------------- 13 plano de consulta e retorno
export const PLAN_SOURCE: PlanSource = {
  patientName: PATIENT, goal: "Reduzir gordura e ganhar condicionamento", weightKg: 78.9, targetKg: 72, heightCm: 165,
  weights: [{ kg: 82, at: "2026-09-21T10:00:00Z" }, { kg: 78.9, at: "2026-12-07T08:00:00Z" }],
  exams: [{ name: "Hemograma completo", status: "received", orderDate: "2026-11-20T12:00:00Z" }, { name: "Perfil lipídico", status: "pending", orderDate: "2026-11-20T12:00:00Z" }],
  examDocs: [{ id: "doc-1", title: "Hemograma completo", date: "2026-11-27" }],
  facts: { "Plano e condutas": ["Manter a dieta atual e reavaliar em 4 semanas", "Aumentar a caminhada para 40 minutos"], Achados: ["Hemograma dentro do esperado (valores de teste)"] },
  workout: { title: "ABC", days: [{ letter: "A", name: "Peito, ombro e tríceps", exercises: 4 }, { letter: "B", name: "Costas e bíceps", exercises: 3 }], weekBlocks: [{ name: "Caminhada", kind: "cardio", duration_seconds: 2400, intensity: "Leve", times_per_week: 3 }] },
  nutrition: { title: "Plano de 1.800 kcal", meals: [{ name: "Café da manhã", time: "07:30", items: ["2 ovos", "Pão integral"], calories: 420 }] },
  supplements: [{ name: "Whey protein", dose: "30 g", timeLabel: "Pós-treino", kind: "supplement", startsOn: null, endsOn: null, notes: null }],
  periodFrom: "2026-09-21",
  prescriptions: [
    { name: "Whey protein", kind: "supplement", text: "Whey protein: 30 g · Pós-treino", time: "Pós-treino" },
    { name: "Creatina", kind: "supplement", text: "Creatina: 5 g · Manhã", time: "08:00" },
    { name: "Medicamento fictício A", kind: "medication", text: "Medicamento fictício A: 2,5 mg · subcutânea · 1x por semana", time: null },
  ],
  applications: [{ name: "Medicamento fictício A", on: "2026-12-21", dose: "2,5 mg" }, { name: "Medicamento fictício A", on: "2026-12-28", dose: "2,5 mg" }],
  diagnoses: [{ id: "dx1", text: "Obesidade grau I", cid: "E66.0" }],
  visibleHypotheses: ["Resistência à insulina"],
  hidden: ["Síndrome fictícia oculta"],
  readings: [{ docId: "doc-1", lines: ["Série vermelha dentro da faixa do laudo (valores de teste)."] }],
  body: ["Gordura corporal: 31,2% (avaliação de 07/12/2026)", "Massa muscular: 27,4 kg (avaliação de 07/12/2026)", "Gordura visceral: 9 (avaliação de 07/12/2026)"],
  pendingExams: ["Perfil lipídico"],
};

// ----------------------------------------------------------------------------- 06 a 10 documentos clínicos
const baseDoc: DocFull = {
  id: "d-teste-1", clinic_id: "c1", patient_id: "p-teste", patient_name: PATIENT, encounter_id: null, appointment_id: null, doc_type: "receita", title: "Receita de teste",
  signed_at: "2026-12-16T15:00:00Z", professional_name: PROFESSIONAL, professional_registry: REGISTRY, provider: "vertexa", is_demo: false, sncr_number: null, item_count: 2,
  invalidated: false, invalidated_at: null, invalidated_reason: null, resend_count: 0, content: "Tomar em jejum, com um copo de água.", clinic_name: CLINIC, content_hash: "c".repeat(64),
  items: [
    { name: "Medicamento fictício A 500 mg", dose: "1 comprimido", posology: "1 vez ao dia, pela manhã", quantity: "30 comprimidos" },
    { name: "Medicamento fictício B 10 mg", dose: "1 cápsula", posology: "à noite, por 15 dias", quantity: "15 cápsulas" },
  ],
  patient: { name: PATIENT, birth_date: "1990-05-17", cpf: "00000000000", address: "Rua Fictícia, 100, Cidade Teste" },
  professional: { name: PROFESSIONAL, registry_number: REGISTRY, specialty: "Medicina cardiometabólica" },
};
export const DOC_RECEITA: DocFull = baseDoc;
export const DOC_ATESTADO: DocFull = { ...baseDoc, id: "d-teste-2", doc_type: "atestado", title: "Atestado de teste", items: [], item_count: 0, content: "Atesto que a paciente Mariana Teste esteve em consulta no dia 16/12/2026 e necessita de 1 (um) dia de repouso." };
export const DOC_RELATORIO: DocFull = { ...baseDoc, id: "d-teste-3", doc_type: "relatorio", title: "Relatório clínico de teste", items: [], item_count: 0, content: "Paciente em acompanhamento cardiometabólico desde setembro de 2026.\n\nEvolução: redução de 3,1 kg e de 2,5 pontos de gordura corporal, com adesão alta ao plano de treino.\n\nConduta: manter o plano atual e reavaliar em 4 semanas." };
export const DOC_EXAMES: DocFull = { ...baseDoc, id: "d-teste-4", doc_type: "exames", title: "Pedido de exames (2 exames)", items: [], item_count: 2, content: "1. Perfil lipídico\n2. Ecocardiograma" };
export const DOC_DECLARACAO: DocFull = { ...baseDoc, id: "d-teste-5", doc_type: "declaracao", title: "Declaração de comparecimento", items: [], item_count: 0, content: "Declaro que Mariana Teste esteve em consulta no dia 16/12/2026, das 09:15 às 10:00." };
export const PDOC_HEADER: PdocHeader = { professional_address: "Rua Fictícia, 100, Cidade Teste", professional_phone: "(11) 3000-0000", place: CLINIC, event_start: "2026-12-16T12:15:00Z", event_end: "2026-12-16T13:00:00Z", template_title: "Declaração de comparecimento" };
export const EXAM_BLOCKS: IssuedExamBlock[] = [
  { position: 1, title: "Perfil lipídico", requests: "Colesterol total e frações, triglicerídeos.", justification: "Acompanhamento cardiometabólico.", cids: [{ code: "E78.5", label: "Hiperlipidemia não especificada" }], orientations: ["Jejum de 12 horas.", "Água é permitida."] },
  { position: 2, title: "Ecocardiograma", requests: "Ecocardiograma transtorácico com Doppler.", justification: "Avaliação pré-participação esportiva.", cids: [], orientations: [] },
];

// ----------------------------------------------------------------------------- 12 prontuário e histórico
export function encounterData(): EncounterPdfData {
  return {
    patientName: PATIENT, clinicName: CLINIC, professionalName: PROFESSIONAL, startedAt: "16/12/2026 09:15", finalizedAt: "16/12/2026 10:00", emittedAt: "16/12/2026 10:05", demo: false,
    sections: [
      { title: "Queixa e história", rows: [{ label: "Queixa principal", lines: ["Cansaço ao subir escadas", "Inchaço nos tornozelos no fim do dia"] }, { label: "História da doença atual", lines: ["Início há 3 meses, com piora gradual."] }] },
      { title: "Exame físico", rows: [{ label: "Pressão arterial", lines: ["128 x 82 mmHg"] }, { label: "Frequência cardíaca", lines: ["72 bpm"] }] },
      { title: "Conduta", rows: [{ label: "Plano", lines: ["Solicitar perfil lipídico e ecocardiograma", "Retorno em 4 semanas"] }] },
    ],
    professional: [{ label: "Registro", value: REGISTRY }],
    addenda: [{ author: PROFESSIONAL, date: "16/12/2026 11:00", text: "Resultado do hemograma anexado ao prontuário." }],
  };
}
export function historyData(): HistoryPrintData {
  const e = encounterData();
  return {
    patientName: PATIENT, clinicName: CLINIC, periodText: "Todo o período", emittedAt: "16/12/2026 10:05", demoCount: 0,
    entries: [
      { startedAt: "21/09/2026 14:00", finalizedAt: "21/09/2026 14:50", professional: PROFESSIONAL, model: "Consulta inicial · Prontuário padrão", demo: false, sections: e.sections.slice(0, 1), addenda: [] },
      { startedAt: "16/12/2026 09:15", finalizedAt: "16/12/2026 10:00", professional: PROFESSIONAL, model: "Retorno · Prontuário padrão", demo: false, sections: e.sections, addenda: e.addenda },
    ],
  };
}

// ----------------------------------------------------------------------------- agenda, estoque, fechamento
export const AGENDA_SUMMARY: ReportSummary = {
  can_values: true, from: "2026-12-01", to: "2026-12-31", ...reportExtras(true),
  totals: { total: 10, realizada: 7, faltou: 1, cancelada_profissional: 1, cancelada_paciente: 1, a_vir: 2, sem_desfecho: 0, em_consulta: 0, realizada_sem_servico: 0, no_show_rate: 12.5, cancel_rate: 20, earned_cents: 145000, forecast_cents: 55000 },
  by_unit: [{ id: "u1", name: "Consultório Centro", total: 10, consultas: 7, a_vir: 0, realizada: 7, faltou: 1, cancelada_profissional: 1, cancelada_paciente: 1, earned_cents: 145000, forecast_cents: 55000 }],
  by_service: [{ id: "s1", name: "Consulta cardiometabólica", total: 10, consultas: 7, a_vir: 0, realizada: 7, faltou: 1, canceladas: 2, earned_cents: 145000 }],
  by_day: Array.from({ length: 12 }, (_, i) => ({ day: `2026-12-${String(i + 1).padStart(2, "0")}`, total: 1, consultas: 1, a_vir: 0, realizada: 1, faltou: 0, canceladas: 0, earned_cents: 12000 })),
};
export const AGENDA_LIST: ReportList = {
  can_values: true, truncated: false,
  rows: Array.from({ length: 6 }, (_, i) => ({ ...rowExtras, id: `a${i}`, starts_at: `2026-12-1${i}T13:30:00Z`, patient_name: `Paciente Teste ${i + 1}`, unit_name: "Consultório Centro", service_name: "Consulta cardiometabólica", situation: "agendada" as const, value_cents: 70000 })),
};

export const STOCK_COLUMNS: ReportColumn[] = [
  { header: "Item", kind: "text", raw: (r) => String(r.name), text: (r) => String(r.name) },
  { header: "Saldo", kind: "qty", raw: (r) => Number(r.qty), text: (r) => `${r.qty} un`, right: true },
  { header: "Validade", kind: "text", raw: (r) => String(r.due), text: (r) => String(r.due) },
];
export const STOCK_ROWS: Row[] = [
  { name: "Seringa 5 ml", qty: 120, due: "10/03/2027" }, { name: "Agulha 25x7", qty: 80, due: "22/08/2027" }, { name: "Luva de procedimento M", qty: 14, due: "01/02/2027" },
];

const closingRow = (id: string, name: string, gross: number): ClosingRow => ({
  id, professional_id: `pro-${id}`, name, bond_type: "pj", appointments: 24, pct_cents: gross, fixed_exec_cents: 0, fixed_monthly_cents: 0, guarantee_cents: 0, commission_cents: 0, usage_fee_cents: 0, adjustment_cents: 0,
  gross_cents: gross, withholding_cents: Math.round(gross * 0.05), net_cents: Math.round(gross * 0.95), withholdings: [{ rule_type: "irrf", label: null, rate_pct: 5, amount_cents: Math.round(gross * 0.05), waived: null }],
  negative: false, status: "open", acceptance: "accepted", accept_deadline: "2026-12-20", deadline_passed: false, notified_at: null, stmt_version: 1, requires_invoice: true, nf_status: "pending", invoice_number: null, invoice_date: null,
  invoice_path: null, paid_on: null, pay_method: null, pay_note: null, proof_path: null, payment_status: "unpaid", open_disputes: 0, answered_disputes: 0,
} as unknown as ClosingRow);
export const CLOSING_ROWS: ClosingRow[] = [closingRow("r1", "Dra. Juliana Teste", 1200000), closingRow("r2", "Dr. Carlos Teste", 830000)];
export const CLOSING_TOTALS: ClosingTotals = { appointments: 48, pct_cents: 2030000, fixed_exec_cents: 0, fixed_monthly_cents: 0, guarantee_cents: 0, commission_cents: 0, usage_fee_cents: 0, adjustment_cents: 0, gross_cents: 2030000, withholding_cents: 101500, net_cents: 1928500 };
export const STATEMENT_VIEW = {
  closing: { id: "cl1", period: "2026-11", status: "open", locked: false }, row: CLOSING_ROWS[0]!, professional: { id: "pro-r1", name: "Dra. Juliana Teste", bond_type: "pj", simples_optant: false },
  derived: [], withholdings: CLOSING_ROWS[0]!.withholdings, lines: [], disputes: [], check: { items_total_cents: 1200000, gross_cents: 1200000, matches: true }, is_self: false, can: { decide: true, pay: true, prepare: true },
} as unknown as StatementView;
export const STATEMENT_ITEMS: StatementItem[] = [
  { kind: "line", date: "2026-11-03", patient: "Paciente Teste 1", service: "Consulta", type: "Percentual", role: "Executor", gross: 70000, base: 70000, pct: 60, amount: 42000 },
  { kind: "line", date: "2026-11-04", patient: "Paciente Teste 2", service: "Retorno", type: "Percentual", role: "Executor", gross: 50000, base: 50000, pct: 60, amount: 30000 },
];
