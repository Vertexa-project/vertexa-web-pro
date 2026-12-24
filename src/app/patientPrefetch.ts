// Dados da aba inicial da ficha, adiantados quando ela abre pelo endereço (Quadro #3428, D285). Os cartões do Resumo só pediam os
// seus depois de a página montar: uma volta inteira ao servidor a mais, e com o servidor cheio a abertura passava de 3 s.
// Mesmas chaves e leituras dos hooks da ficha (patientPrefetch.test.tsx confere). Chamar só depois de o banco devolver o
// paciente: quem não o acessa não dispara nenhuma destas leituras.
import type { QueryKey } from "@tanstack/react-query";

import { patientAdherenceQuery } from "@/hooks/patientAdherenceQuery";
import { weekPointsQuery } from "@/hooks/weekPointsQuery";
import { getAdherenceSnapshot } from "@/lib/api/adherence";
import { listAiSummaries } from "@/lib/api/aiSummary";
import { getBodyAssessments, getProgressPhotosWithUrls } from "@/lib/api/assessments";
import { fetchCareSchedule } from "@/lib/api/careSchedule";
import { amIClinicAdmin } from "@/lib/api/clinicAdmin";
import { listGuideModels } from "@/lib/api/guiaIc";
import { getHydrationDailyLiters } from "@/lib/api/hydration";
import { getLastFinalizedConsultAt } from "@/lib/api/lastConsultation";
import { getMedOverview } from "@/lib/api/medication";
import { listPatientReminders } from "@/lib/api/patientReminders";
import { listPatientTeam } from "@/lib/api/patientTeam";
import { getNutritionPlan, getWorkoutPlan } from "@/lib/api/plans";
import { listPreConsultas } from "@/lib/api/preConsulta";
import { getPatientReengagementLine } from "@/lib/api/reengagement";
import { getMuscleRecovery } from "@/lib/api/recovery";
import { getReturnReport } from "@/lib/api/returnReport";
import { getPatientMission, getPatientRoutine } from "@/lib/api/routine";
import { listPatientExamOrders } from "@/lib/api/secretary";
import { getWeeklyNote } from "@/lib/api/weeklyNote";
import { getWeightSeries } from "@/lib/api/weight";
import { RISK_THRESHOLDS } from "@/lib/domain/riskSignals";
import { mondayKey } from "@/lib/domain/weeklyNote";
import { qk } from "@/lib/queryKeys";
import { queryClient } from "@/providers/query-client";

export async function prefetchPatientOverview(id: string, clinicId: string | null): Promise<void> {
  const week = mondayKey(new Date());
  const water = RISK_THRESHOLDS.waterWindowDays;
  const adherence = patientAdherenceQuery(id, 7);
  const points = weekPointsQuery(id);
  const reads: Array<[QueryKey, () => Promise<unknown>]> = [
    [points.queryKey, points.queryFn],
    [qk.adherenceSnapshot(id), () => getAdherenceSnapshot(id)],
    [qk.progressPhotos(id), () => getProgressPhotosWithUrls(id)],
    [qk.bodyAssessments(id), () => getBodyAssessments(id)],
    [qk.weightSeries(id), () => getWeightSeries(id)],
    [qk.patientCare(id), () => fetchCareSchedule(id)],
    [qk.patientReturnReport(id), () => getReturnReport(id)],
    [adherence.queryKey, adherence.queryFn],
    [["patient", id, "medication"], () => getMedOverview(id)],
    [["patient", id, "aiSummaries"], () => listAiSummaries(id)],
    [["patient", id, "last-finalized-consult"], () => getLastFinalizedConsultAt(id)],
    [["patient", id, "preConsultas"], () => listPreConsultas(id)],
    [["routine", "patient", id], () => getPatientRoutine(id)],
    [["mission", "patient", id], () => getPatientMission(id)],
    [["reengagement", "line", id], () => getPatientReengagementLine(id)],
    [["weeklyNote", id, week], () => getWeeklyNote(id, week)],
    [qk.patientReminders(id), () => listPatientReminders(id)],
    [qk.patientExamOrders(id), () => listPatientExamOrders(id)],
    [qk.workoutPlan(id), () => getWorkoutPlan(id)],
    [qk.nutritionPlan(id), () => getNutritionPlan(id)],
    [qk.muscleRecovery(id), () => getMuscleRecovery(id)],
    [qk.hydrationDaily(id, water), () => getHydrationDailyLiters(id, water)],
    [qk.patientTeam(id), () => listPatientTeam(id)],
    [qk.clinicAdmin(clinicId), () => amIClinicAdmin(clinicId)],
    [["guiaIc", "models"], () => listGuideModels()],
  ];
  await Promise.all(reads.map(([queryKey, queryFn]) => queryClient.prefetchQuery({ queryKey, queryFn, retry: false })));
}
