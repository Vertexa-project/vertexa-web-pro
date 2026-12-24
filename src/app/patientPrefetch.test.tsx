import { QueryClientProvider, useQuery } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { expect, it, vi } from "vitest";

// Toda leitura da ficha passa por aqui: conta quantas vezes cada tabela ou função é pedida.
const h = vi.hoisted(() => ({ calls: [] as string[] }));
vi.mock("@/lib/supabase", () => {
  const chain = (): unknown =>
    new Proxy(() => undefined, {
      get: (_t, k) => (k === "then" ? (ok: (v: unknown) => void) => ok({ data: [], error: null, count: 0 }) : chain()),
      apply: () => chain(),
    });
  const open = (name: string) => { h.calls.push(name); return chain(); };
  return { isSupabaseConfigured: true, supabase: { from: open, rpc: open, storage: { from: () => chain() }, auth: chain() } };
});

import { prefetchPatientOverview } from "./patientPrefetch";
import { patientAdherenceQuery } from "@/hooks/patientAdherenceQuery";
import { weekPointsQuery } from "@/hooks/weekPointsQuery";
import { useAdherenceSnapshot } from "@/hooks/useAdherenceSnapshot";
import { useAiSummaries, useLastFinalizedConsult } from "@/hooks/useAiSummary";
import { useBodyAssessments, useProgressPhotos, useWeightSeries } from "@/hooks/useBodyAssessments";
import { useCareSchedule } from "@/hooks/useCareSchedule";
import { useGuideModels } from "@/hooks/useGuiaIc";
import { useHydrationDaily } from "@/hooks/useHydration";
import { useIsClinicAdmin } from "@/hooks/useIsClinicAdmin";
import { useMedOverview } from "@/hooks/useMedication";
import { useMuscleRecovery } from "@/hooks/useMuscleRecovery";
import { usePatientReminders } from "@/hooks/usePatientReminders";
import { usePatientTeam } from "@/hooks/usePatientTeam";
import { useNutritionPlan, useWorkoutPlan } from "@/hooks/usePlans";
import { usePreConsultas } from "@/hooks/usePreConsulta";
import { usePatientReengagementLine } from "@/hooks/useReengagement";
import { usePatientMission, usePatientRoutine } from "@/hooks/useRoutine";
import { usePatientExamOrders } from "@/hooks/useSecretary";
import { RISK_THRESHOLDS } from "@/lib/domain/riskSignals";
import { queryClient } from "@/providers/query-client";

const ID = "cc2a636b-aec9-4132-afe7-475d293d67de";

it("os hooks da ficha encontram pronto o que foi adiantado: nenhuma chave diferente (D285)", async () => {
  await prefetchPatientOverview(ID, "c1");
  const failed = queryClient.getQueryCache().getAll().filter((q) => q.state.status !== "success").map((q) => JSON.stringify(q.queryKey));
  const keys = new Set(queryClient.getQueryCache().getAll().map((q) => q.queryHash));
  expect(keys.size).toBe(25);
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
  renderHook(() => {
    useAdherenceSnapshot(ID); useProgressPhotos(ID); useBodyAssessments(ID); useWeightSeries(ID); useCareSchedule(ID);
    useMedOverview(ID); useAiSummaries(ID); useLastFinalizedConsult(ID); usePreConsultas(ID); usePatientRoutine(ID);
    usePatientMission(ID); usePatientReengagementLine(ID); usePatientReminders(ID); usePatientExamOrders(ID); useWorkoutPlan(ID);
    useNutritionPlan(ID); useMuscleRecovery(ID); useHydrationDaily(ID, RISK_THRESHOLDS.waterWindowDays); usePatientTeam(ID); useIsClinicAdmin("c1"); useGuideModels(); useQuery(weekPointsQuery(ID));
  }, { wrapper });
  await waitFor(() => expect(queryClient.isFetching()).toBe(0));
  const extra = queryClient.getQueryCache().getAll().filter((q) => !keys.has(q.queryHash)).map((q) => JSON.stringify(q.queryKey));
  expect(extra).toEqual([]);
  expect(keys.has(queryClient.getQueryCache().find({ queryKey: patientAdherenceQuery(ID, 7).queryKey })?.queryHash ?? "")).toBe(true);
  expect(failed.length).toBeLessThan(24);
  expect(h.calls.length).toBeGreaterThan(20);
});
