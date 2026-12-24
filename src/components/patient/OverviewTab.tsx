import { useQuery } from "@tanstack/react-query";
import { patientAdherenceQuery } from "@/hooks/patientAdherenceQuery";
import { adherenceValue, NOT_RECORDED } from "@/lib/domain/adherenceAreas";
import { AlertTriangle, CheckCircle2, Dumbbell, Target, Utensils } from "lucide-react";

import { AdherenceByAreaCard } from "./AdherenceByAreaCard";
import { PointsCard } from "./PointsCard";
import { PrepButton } from "./PrepButton";
import { PatientTeamSection } from "./PatientTeamSection";
import { PreConsultaCard } from "./PreConsultaCard";
import { ReturnSummaryCard } from "./ReturnSummaryCard";
import { ReengagementLine } from "./ReengagementLine";
import { MedicationSummaryCard } from "@/components/medication/MedicationSummaryCard";
import { ExamOrdersCard } from "./ExamOrdersCard";
import { RemindersCard } from "./RemindersCard";
import { ReturnReportCard } from "./ReturnReportCard";
import { CareScheduleCard } from "@/components/care/CareScheduleCard";
import { MissionCard, RoutineCard } from "@/components/routine/PatientRoutineCards";
import { RiskSignalsPanel } from "./RiskSignalsPanel";
import { WeeklyNoteCard } from "./WeeklyNoteCard";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useLatestWeight } from "@/hooks/useBodyAssessments";
import { useNutritionPlan, useWorkoutPlan } from "@/hooks/usePlans";
import { formatWeight } from "@/lib/domain/format";
import { streakLabel } from "@/lib/domain/plural";
import { publicationOf } from "@/lib/domain/workoutPublish";
import type { AdherenceSnapshot, PatientDetail } from "@/types/db";

interface OverviewTabProps {
  patient: PatientDetail;
  snapshot: AdherenceSnapshot | null;
  onGoToTab: (value: string) => void;
}

function SummaryCard({ label, value }: { label: string; value: string }) {
  return (
    <Card>
      <CardContent className="p-4">
        <p className="text-xs uppercase tracking-wide text-muted-foreground">{label}</p>
        <p className="mt-1 text-lg font-semibold text-foreground">{value}</p>
      </CardContent>
    </Card>
  );
}

export function OverviewTab({ patient, snapshot, onGoToTab }: OverviewTabProps) {
  const latestWeight = useLatestWeight(patient);
  const workout = useWorkoutPlan(patient.id);
  const nutrition = useNutritionPlan(patient.id);

  // a mesma leitura do cartão de adesão logo abaixo: o cálculo guardado é diário e podia discordar dele
  const week = useQuery(patientAdherenceQuery(patient.id, 7));
  const training = week.data?.find((r) => r.area === "treino");
  const weekTraining = week.isLoading ? "Carregando…" : week.isError ? "—" : training ? adherenceValue(training) : NOT_RECORDED;

  const risks = snapshot?.risk_factors ?? [];
  const positives = snapshot?.positive_factors ?? [];

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <h2 className="text-base font-semibold text-foreground">Resumo do paciente</h2>
        <PrepButton patientId={patient.id} clinicId={patient.clinic_id ?? null} />
      </div>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <SummaryCard label="Objetivo" value={patient.goal ?? "—"} />
        <SummaryCard
          label="Peso"
          value={latestWeight.isLoading ? "Carregando…" : `${formatWeight(latestWeight.current)} → ${formatWeight(patient.target_weight)}`}
        />
        <SummaryCard label="Sequência" value={streakLabel(snapshot?.streak)} />
        <SummaryCard label="Treino na semana" value={weekTraining} />
      </div>

      <AdherenceByAreaCard patientId={patient.id} />

      <PreConsultaCard patientId={patient.id} />

      <ReturnSummaryCard patientId={patient.id} />

      <CareScheduleCard patientId={patient.id} patientName={patient.profile?.full_name ?? "Paciente"} clinicId={patient.clinic_id ?? null} />

      <RemindersCard patientId={patient.id} patientName={patient.profile?.full_name ?? "Paciente"} />

      <ReturnReportCard patientId={patient.id} />

      <ExamOrdersCard patientId={patient.id} patientName={patient.profile?.full_name ?? "Paciente"} />

      <MedicationSummaryCard patientId={patient.id} onOpen={() => onGoToTab("medications")} />

      <PointsCard patient={patient} />

      <WeeklyNoteCard patientId={patient.id} />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <RoutineCard patientId={patient.id} patientName={patient.profile?.full_name ?? "Paciente"} />
        <MissionCard patientId={patient.id} />
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Sinais recentes</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {risks.length === 0 && positives.length === 0 ? (
              <p className="text-sm text-muted-foreground">Sem sinais relevantes no momento.</p>
            ) : null}
            {risks.map((r) => (
              <div key={r} className="flex items-center gap-2 text-sm">
                <AlertTriangle className="h-4 w-4 shrink-0 text-destructive" aria-hidden />
                <span className="text-foreground">{r}</span>
              </div>
            ))}
            {positives.map((p) => (
              <div key={p} className="flex items-center gap-2 text-sm">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-success" aria-hidden />
                <span className="text-muted-foreground">{p}</span>
              </div>
            ))}
            <ReengagementLine patientId={patient.id} />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Planos ativos</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Dumbbell className="h-4 w-4 text-muted-foreground" aria-hidden />
                <span className="text-sm font-medium text-foreground">Treino</span>
                <Badge tone={workout.data ? (publicationOf(workout.data) === "rascunho" ? "warning" : "success") : "muted"}>
                  {workout.isLoading ? "…" : workout.data ? (publicationOf(workout.data) === "rascunho" ? "Rascunho" : "Ativo") : "Pendente"}
                </Badge>
              </div>
              <Button
                variant="ghost"
                size="sm"
                aria-label="Ver treino"
                onClick={() => onGoToTab("workout")}
              >
                Ver
              </Button>
            </div>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Utensils className="h-4 w-4 text-muted-foreground" aria-hidden />
                <span className="text-sm font-medium text-foreground">Plano alimentar</span>
                <Badge tone={nutrition.data ? "success" : "muted"}>
                  {nutrition.isLoading ? "…" : nutrition.data ? "Ativo" : "Pendente"}
                </Badge>
              </div>
              <Button
                variant="ghost"
                size="sm"
                aria-label="Ver plano alimentar"
                onClick={() => onGoToTab("nutrition")}
              >
                Ver
              </Button>
            </div>
            <div className="flex items-center gap-2 pt-1 text-sm text-muted-foreground">
              <Target className="h-4 w-4 shrink-0" aria-hidden />
              Acompanhe a evolução em Evolução › Antropometria.
            </div>
          </CardContent>
        </Card>
      </div>

      <RiskSignalsPanel patientId={patient.id} />

      {/* WP-2bi-UI — âncora da desativação de vínculo. Fica aqui, e não no header nem na tela de
          Equipe da clínica, porque o objeto é o VÍNCULO com ESTA paciente (não o membro da
          clínica) e é a única lista do produto que mostra vínculo inativo. */}
      <PatientTeamSection patientId={patient.id} clinicId={patient.clinic_id ?? null} patientSex={patient.sex} />
    </div>
  );
}
