// Leitura do relatório de análise. Peso, avaliações, água, sono e exames saem da exportação auditada (export_patient_report,
// com o período anterior junto); adesão e mapa muscular, das mesmas funções das telas. O resto é leitura direta, sob a RLS.
// Todas as consultas saem em paralelo e nenhuma é por item.
import { getPatientAdherence } from "@/lib/api/adherenceAreas";
import { getPdocProfile } from "@/lib/api/patientDocs";
import { exportPatientReport } from "@/lib/api/report";
import { clinicDay, addDays, type AnalysisPeriod } from "@/lib/domain/analysis/period";
import type { AdherenceRow, AnalysisInput } from "@/lib/domain/analysis/types";
import { supabase } from "@/lib/supabase";

type Row = Record<string, unknown>;
const PAGE = 1000;

/** Lê todas as linhas (o servidor devolve no máximo 1000 por vez) ou só as `max` primeiras. */
async function all(build: () => { range: (a: number, b: number) => PromiseLike<{ data: unknown; error: unknown }> }, max?: number): Promise<Row[]> {
  const out: Row[] = [];
  for (let i = 0; ; i += PAGE) {
    const { data, error } = await build().range(i, i + (max ?? PAGE) - 1);
    if (error) throw error;
    const rows = (data ?? []) as Row[];
    out.push(...rows);
    if (max || rows.length < PAGE) return out;
  }
}

const arr = (v: unknown): Row[] => (Array.isArray(v) ? (v as Row[]) : []);
const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v : null);
const toNum = (v: unknown): number | null => {
  if (v == null || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
const day = (v: unknown): string => clinicDay(String(v));
/** Início do dia na clínica (Brasília, sem horário de verão). */
const dayStart = (d: string) => `${d}T00:00:00-03:00`;

export async function loadAnalysisInput(patientId: string, period: AnalysisPeriod, today: string, clinicName: string | null): Promise<AnalysisInput> {
  const { from, to, prevFrom, prevTo } = period;
  const since = dayStart(prevFrom);
  const until = dayStart(addDays(to, 1));
  const eq = (table: string, columns: string) => supabase.from(table).select(columns).eq("patient_id", patientId);

  const [rpc, adherence, prevAdherence, muscle, plans, events, logs, cardio, training, mobilityGoal, mobility, nutrition, supplements, intakes, meals, milestones, examItems, applications, appointments, profile] =
    await Promise.all([
      exportPatientReport({ patientId, from: prevFrom, to, sections: ["identity", "weight", "anthropometry", "hydration", "sleep", "documents"], surface: "web" }),
      getPatientAdherence(patientId, from, to),
      getPatientAdherence(patientId, prevFrom, prevTo),
      supabase.rpc("patient_muscle_map_range", { p_patient: patientId, p_from: from, p_to: to }).then(({ data, error }) => {
        if (error) throw error;
        return data as AnalysisInput["muscle"];
      }),
      all(() => eq("workout_plans", "id, workouts ( id, letter, name, day_index )").eq("is_draft", false).order("created_at", { ascending: false }), 1),
      all(() => eq("activity_events", "created_at, payload").eq("type", "workout_checked").eq("payload->>action", "completed").order("created_at")),
      all(() => eq("workout_session_logs", "performed_on, workout_id, total_duration_min, completed_at").order("performed_on")),
      all(() => eq("activity_sessions", "performed_at, duration_min").gte("performed_at", since).lt("performed_at", until).order("performed_at")),
      all(() => eq("patient_training_goals", "strength_sessions_per_week, cardio_minutes_per_week").order("patient_id")),
      all(() => eq("patient_mobility_goals", "sessions_per_week").order("patient_id")),
      all(() => eq("mobility_sessions", "performed_on").gte("performed_on", from).lte("performed_on", to).order("performed_on")),
      all(() => eq("nutrition_plans", "title, target_kcal, meals ( name, calories, order_index )").order("created_at", { ascending: false }), 1),
      all(() => eq("supplements", "id, name, kind, starts_on, ends_on, created_at").order("order_index")),
      all(() => eq("supplement_intakes", "supplement_id, taken_on").gte("taken_on", from).lte("taken_on", to).order("taken_on")),
      all(() => eq("meal_logs", "consumed_on").gte("consumed_on", from).lte("consumed_on", to).order("consumed_on")),
      all(() => eq("care_milestones", "title, kind, due_on, status").order("due_on")),
      all(() => eq("exam_order_items", "name").eq("status", "pending").order("created_at")),
      all(() => eq("med_applications", "scheduled_on, done_on, status, item:med_items ( name )").order("scheduled_on")),
      all(() => eq("appointments", "starts_at, title, status").gte("starts_at", dayStart(today)).order("starts_at"), 10),
      // O registro profissional só assina o rodapé: quem não tem cadastro gera o relatório sem ele.
      getPdocProfile().catch(() => null),
    ]);

  const sections = rpc.sections;
  const patient = rpc.patient ?? {};
  const plan = plans[0];
  const nutritionPlan = nutrition[0];
  const byOrder = (a: Row, b: Row) => Number(a.order_index ?? a.day_index ?? 0) - Number(b.order_index ?? b.day_index ?? 0);

  return {
    period,
    today,
    truncated: rpc.meta.truncated,
    patient: {
      name: str(patient.full_name) ?? "Paciente", birthDate: str(patient.birth_date), heightCm: toNum(patient.height_cm),
      goal: str(patient.goal), targetWeight: toNum(patient.target_weight),
    },
    professional: { name: profile?.name ?? rpc.meta.exported_by.name, registry: profile?.registry_number ?? null },
    clinicName: clinicName ?? str((patient.clinic as Row | undefined)?.name) ?? "Clínica",
    currentWeight: toNum(patient.current_weight),
    weights: arr(sections.weight).flatMap((w) => (toNum(w.weight_kg) == null ? [] : [{ date: day(w.measured_at), kg: toNum(w.weight_kg)! }])),
    assessments: arr(sections.anthropometry).map((a) => ({
      date: day(a.assessed_at), method: str(a.method), weight: toNum(a.weight), fatPct: toNum(a.body_fat_pct), measurements: (a.measurements as Row | null) ?? null,
    })),
    hydration: arr(sections.hydration).flatMap((h) => (toNum(h.liters) ? [{ day: String(h.day), liters: toNum(h.liters)! }] : [])),
    sleep: arr(sections.sleep).flatMap((s) => (toNum(s.hours) == null ? [] : [{ day: String(s.day), hours: toNum(s.hours)! }])),
    exams: arr(sections.documents).filter((d) => d.kind === "exam").map((d) => ({ date: day(d.exam_date ?? d.uploaded_at), name: str(d.title) ?? "Exame sem nome" })),
    adherence: { current: adherence as AdherenceRow[], previous: prevAdherence as AdherenceRow[] },
    muscle,
    workouts: arr(plan?.workouts).sort(byOrder).map((w) => ({ id: String(w.id), letter: String(w.letter ?? ""), name: String(w.name ?? "") })),
    done: [
      ...events.map((e) => ({ day: day(e.created_at), workoutId: str((e.payload as Row | null)?.workoutId) })),
      ...logs.filter((l) => l.completed_at).map((l) => ({ day: String(l.performed_on), workoutId: str(l.workout_id) })),
    ],
    durations: logs.map((l) => ({ day: String(l.performed_on), minutes: toNum(l.total_duration_min) })),
    cardio: cardio.map((c) => ({ day: day(c.performed_at), minutes: toNum(c.duration_min) ?? 0 })),
    mobilityDays: mobility.map((m) => String(m.performed_on)),
    mealDays: meals.map((m) => String(m.consumed_on)),
    goals: {
      strengthPerWeek: toNum(training[0]?.strength_sessions_per_week), cardioMinPerWeek: toNum(training[0]?.cardio_minutes_per_week),
      mobilityPerWeek: toNum(mobilityGoal[0]?.sessions_per_week),
    },
    nutrition: nutritionPlan
      ? { title: str(nutritionPlan.title), targetKcal: toNum(nutritionPlan.target_kcal), meals: arr(nutritionPlan.meals).sort(byOrder).map((m) => ({ name: String(m.name ?? ""), kcal: toNum(m.calories) })) }
      : null,
    supplements: supplements.map((s) => ({ id: String(s.id), name: String(s.name), kind: str(s.kind), startsOn: str(s.starts_on), endsOn: str(s.ends_on), createdOn: day(s.created_at) })),
    intakes: intakes.map((i) => ({ supplementId: String(i.supplement_id), day: String(i.taken_on) })),
    milestones: milestones.map((m) => ({ title: String(m.title), kind: String(m.kind), dueOn: String(m.due_on), status: String(m.status) })),
    pendingExams: examItems.map((e) => String(e.name)),
    applications: applications.map((a) => ({ name: str((a.item as Row | null)?.name) ?? "Medicação", scheduledOn: String(a.scheduled_on), doneOn: str(a.done_on), status: String(a.status) })),
    appointments: appointments.filter((a) => !String(a.status).startsWith("cancel")).map((a) => ({ day: day(a.starts_at), title: String(a.title ?? "") })),
  };
}

export interface AnalysisPhoto { id: string; taken_at: string; pose: string | null; storage_path: string | null; photo_url: string | null; crop_x: number | null; crop_y: number | null; crop_zoom: number | null }

/** Fotos do período, da mais antiga para a mais recente. */
export async function listAnalysisPhotos(patientId: string, from: string, to: string): Promise<AnalysisPhoto[]> {
  const rows = await all(() =>
    supabase.from("progress_photos").select("id, taken_at, pose, storage_path, photo_url, crop_x, crop_y, crop_zoom")
      .eq("patient_id", patientId).gte("taken_at", dayStart(from)).lt("taken_at", dayStart(addDays(to, 1))).order("taken_at", { ascending: true }),
  );
  return rows as unknown as AnalysisPhoto[];
}
