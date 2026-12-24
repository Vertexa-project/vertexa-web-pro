// Fontes do plano de consulta e retorno (#3428 C15): o que o relatório de retorno já lia, mais prescrições, aplicações,
// avaliação corporal, leituras de exame e diagnósticos. Só leitura, tudo em paralelo.
import { supabase } from "@/lib/supabase";
import { listAiSummaries } from "@/lib/api/aiSummary";
import { getBodyAssessments } from "@/lib/api/assessments";
import { getMedOverview } from "@/lib/api/medication";
import { fetchReturnReportSource } from "@/lib/api/returnReport";
import { listPatientSupplements } from "@/lib/api/supplements";
import type { AiSummaryRow } from "@/lib/domain/aiSummary";
import { inUse, supplementText } from "@/lib/domain/carePlan/sourceLines";
import { norm } from "@/lib/domain/carePlan/rules";
import { addDaysIso } from "@/lib/domain/careSchedule";
import type { Diagnosis, ExamReading, PlanSource, Prescription } from "@/lib/domain/carePlan/types";
import { formatNumber } from "@/lib/domain/format";
import { isoDateBRText } from "@/lib/domain/patientReminders";
import { todayIsoBR } from "@/lib/domain/stockMoves";
import { formatDose, type MedOverview } from "@/lib/domain/treatment";
import type { BodyAssessment, Supplement } from "@/types/db";

type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

/** Mesmo recorte de private.care_plan_hidden no banco. */
const HYPOTHESIS_FIELD = /hipotes|^avaliacao\.|\.impressao_clinica$/i;

export function prescriptionsOf(supps: readonly Supplement[], meds: Pick<MedOverview, "items">, todayIso: string): Prescription[] {
  const fromMeds = meds.items.flatMap((i): Prescription[] => {
    const v = i.current;
    if (i.status !== "active" || !v || !inUse({ startsOn: v.valid_from, endsOn: v.valid_to }, todayIso)) return [];
    const how = [v.dose != null ? formatDose(v.dose, v.unit) : null, v.route, v.frequency].filter(Boolean).join(" · ");
    return [{ name: i.name, kind: i.kind, text: how ? `${i.name}: ${how}` : i.name, time: null, when: v.frequency ?? null }];
  });
  const taken = new Set(fromMeds.map((p) => norm(p.name)));
  const fromList = supps.filter((s) => inUse({ startsOn: s.starts_on ?? null, endsOn: s.ends_on ?? null }, todayIso) && !taken.has(norm(s.name)))
    .map((s): Prescription => ({
      name: s.name, kind: s.kind === "medication" ? "medication" : "supplement",
      text: supplementText({ name: s.name, dose: s.dose, timeLabel: s.time_label, notes: s.notes ?? null }),
      time: s.reminder_time?.slice(0, 5) ?? s.time_label, when: s.time_label,
    }));
  return [...fromList, ...fromMeds];
}

export function bodyLines(list: readonly BodyAssessment[]): string[] {
  const last = [...list].sort((a, b) => String(a.assessed_at).localeCompare(String(b.assessed_at))).pop();
  if (!last) return [];
  const when = last.assessed_at ? ` (${last.method === "dexa" ? "DEXA" : "avaliação"} de ${isoDateBRText(last.assessed_at.slice(0, 10))})` : "";
  const m = last.measurements ?? {};
  const row = (label: string, v: unknown, unit: string): string[] => {
    const n = v == null || v === "" ? NaN : Number(v);
    return Number.isFinite(n) ? [`${label}: ${formatNumber(Math.round(n * 10) / 10)}${unit}${when}`] : [];
  };
  return [
    ...row("Gordura corporal", last.body_fat_pct, "%"), ...row("Massa muscular", m.massa_muscular_kg, " kg"),
    ...row("Massa livre de gordura", m.massa_magra_kg, " kg"), ...row("Gordura visceral", m.gordura_visceral_nivel, ""),
    ...row("Gasto em repouso", m.tmb_kcal, " kcal"),
  ];
}

/** Trechos dos resumos automáticos que citam um exame anexado (ligados pelo nome do arquivo). */
export function examReadings(rows: readonly AiSummaryRow[], docs: ReadonlyArray<{ id: string; title: string }>): ExamReading[] {
  const out: ExamReading[] = [];
  for (const d of docs) {
    // só o resumo mais novo que leu o exame
    for (const r of rows) {
      const ids = r.sources.filter((s) => s.kind === "exame" && norm(s.label) === norm(d.title)).map((s) => s.id);
      const lines = r.content.bullets.filter((b) => b.sources.some((id) => ids.includes(id))).map((b) => b.text);
      if (lines.length) { out.push({ docId: d.id, lines }); break; }
    }
  }
  return out;
}

export interface EncounterHypotheses { diagnoses: Diagnosis[]; hidden: string[] }

/** Hipóteses que o paciente não pode ver (a marca mais nova de cada texto vale) e os diagnósticos do último fechamento. */
export function splitClosing(items: readonly Row[], encounters: readonly Row[]): EncounterHypotheses {
  const ordered = [...items].sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
  const hyp = new Map<string, { text: string; visible: boolean }>();
  for (const i of ordered) if (i.kind === "hipotese") hyp.set(norm(String(i.text)), { text: String(i.text), visible: i.patient_visible === true });
  const record = encounters.flatMap((e) => Object.entries((e.final_fields ?? {}) as Row)
    .filter(([k]) => HYPOTHESIS_FIELD.test(k))
    .map(([, v]) => String(typeof v === "string" ? v : v?.value ?? "").trim())
    .filter(Boolean));
  const dx = ordered.filter((i) => i.kind === "diagnostico");
  const lastEncounter = dx[dx.length - 1]?.encounter_id;
  return {
    hidden: [...[...hyp.values()].filter((h) => !h.visible).map((h) => h.text), ...record],
    diagnoses: dx.filter((i) => i.encounter_id === lastEncounter).map((i) => ({ id: String(i.id), text: String(i.text), cid: i.cid ?? null })),
  };
}

async function closingOf(patientId: string): Promise<EncounterHypotheses> {
  const enc = await supabase.from("clinical_encounters").select("id, final_fields").eq("patient_id", patientId).limit(200);
  if (enc.error) throw enc.error;
  const rows = (enc.data ?? []) as Row[];
  if (!rows.length) return { diagnoses: [], hidden: [] };
  const items = await supabase.from("clinical_encounter_items").select("id, encounter_id, kind, text, cid, patient_visible, created_at").in("encounter_id", rows.map((r) => r.id));
  if (items.error) throw items.error;
  return splitClosing((items.data ?? []) as Row[], rows);
}

/** Treinos com registro no app (marcado como feito ou sessão concluída) desde a data. */
async function loggedSince(patientId: string, since: string): Promise<NonNullable<PlanSource["logged"]>> {
  const [events, logs] = await Promise.all([
    supabase.from("activity_events").select("payload").eq("patient_id", patientId).eq("type", "workout_checked").eq("payload->>action", "completed").gte("created_at", `${since}T00:00:00-03:00`).limit(1000),
    supabase.from("workout_session_logs").select("workout_id").eq("patient_id", patientId).not("completed_at", "is", null).gte("performed_on", since).limit(1000),
  ]);
  if (events.error) throw events.error;
  if (logs.error) throw logs.error;
  const ids = [
    ...((events.data ?? []) as Row[]).map((e) => e.payload?.workoutId),
    ...((logs.data ?? []) as Row[]).map((l) => l.workout_id),
  ].filter((id): id is string => typeof id === "string" && id !== "");
  return { workoutIds: Array.from(new Set(ids)), since };
}

export async function fetchPlanSource(args: { patientId: string; patientName: string; encounterId: string | null; periodFrom: string | null }): Promise<PlanSource> {
  const { patientId } = args;
  const today = todayIsoBR();
  const since = args.periodFrom ?? addDaysIso(today, -90);
  const [base, supps, meds, body, summaries, closing, pending, logged] = await Promise.all([
    fetchReturnReportSource(args),
    listPatientSupplements(patientId),
    getMedOverview(patientId),
    getBodyAssessments(patientId),
    listAiSummaries(patientId),
    closingOf(patientId),
    supabase.from("exam_order_items").select("name").eq("patient_id", patientId).eq("status", "pending").order("name"),
    loggedSince(patientId, since),
  ]);
  if (pending.error) throw pending.error;
  return {
    ...base, ...closing, logged,
    prescriptions: prescriptionsOf(supps, meds, today),
    applications: meds.next.filter((a) => a.status === "planned" && a.scheduled_on >= today).map((a) => {
      const v = meds.items.find((i) => i.id === a.item_id)?.current;
      return { name: a.item_name, on: a.scheduled_on, dose: v?.dose != null ? formatDose(v.dose, v.unit) : null };
    }),
    body: bodyLines(body),
    readings: examReadings(summaries, base.examDocs),
    pendingExams: ((pending.data ?? []) as Array<{ name: string }>).map((p) => p.name),
  };
}
