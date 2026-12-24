import { tidyDayName } from "@/lib/domain/dayName";
import { useState } from "react";
import { Dumbbell, Pencil, Plus, Rocket, Send } from "lucide-react";

import { AiFirstDraftSection } from "./AiFirstDraftSection";
import { AsyncSection } from "./AsyncSection";
import { DocImportSection } from "./docimport/DocImportSection";
import { ExerciseMedia } from "@/components/exercise/ExerciseMedia";
import { GatedAction } from "./GatedAction";
import { MobilityWeekCard } from "./MobilityWeekCard";
import { MuscleMapCard } from "./MuscleMapCard";
import { TrainingWeekCard } from "./TrainingWeekCard";
import { WorkoutHistoryCard } from "./WorkoutHistoryCard";
import { PublishWorkoutDialog } from "./PublishWorkoutDialog";
import { workoutReviewIssues } from "@/lib/pdf/dataRules";
import { SendToPatientDialog } from "./SendToPatientDialog";
import { useSentNotice } from "@/hooks/useSentNotice";
import { preparePlanPdf, warmPdfEngines } from "@/lib/pdf/preparePlanPdf";
import { WorkoutEditorDialog as WorkoutPlanEditor } from "@/components/workout-editor/WorkoutEditorDialog";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useWorkoutPlan } from "@/hooks/usePlans";
import { useWorkoutPlanDraft } from "@/hooks/useWorkoutPlanDraft";
import { useExerciseLibrary } from "@/hooks/useExerciseLibrary";
import { findLibraryExercise } from "@/lib/domain/exerciseLibrary";
import { formatNumber, formatWeight } from "@/lib/domain/format";
import { formatReps, visibleColumns } from "@/lib/domain/workoutDisplay";
import { BLOCK_KIND_LABEL, blockSummary, isExtraBlock, kindOf, weeklyText } from "@/lib/domain/trainingBlocks";
import { muscleGroupLabel } from "@/lib/domain/muscleRecovery";
import { muscleGroupLabelSafe } from "@/lib/domain/reportLabels";
import { useDisciplinePermissions } from "@/hooks/useDisciplines";
import { useCurrentProfessional, useCurrentProfessionalName } from "@/hooks/useCurrentProfessional";
import { DISCIPLINE_REASON } from "@/lib/domain/disciplines";
import { canSendKind, SEND_DENIED_REASON } from "@/lib/domain/deliveries";
import { canPublishWorkout, publicationOf, PUBLICATION_BADGE, summarizePublish } from "@/lib/domain/workoutPublish";
import { isoDateBRText } from "@/lib/domain/patientReminders";
import { todayIsoBR } from "@/lib/domain/stockMoves";
import type { PatientDetail } from "@/types/db";
import { setPlanText, type SetEntry } from "@/lib/domain/workoutEditor";
import { effortText } from "@/lib/domain/effort";

export function WorkoutTab({ patient }: { patient: PatientDetail }) {
  const { data, isLoading, isError, refetch } = useWorkoutPlan(patient.id);
  const [editing, setEditing] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [sending, setSending] = useState(false);
  const [sentNotice, showSentNotice] = useSentNotice();
  const { perms } = useDisciplinePermissions();
  const { data: professional } = useCurrentProfessional();
  const { data: myName } = useCurrentProfessionalName();
  const canEdit = perms.canEditWorkout;
  const library = useExerciseLibrary();
  const state = publicationOf(data);
  // Quadro #2693: edição guardada de um plano já publicado (o paciente ainda vê a versão publicada)
  const { data: storedDraft } = useWorkoutPlanDraft(patient.id, Boolean(data) && state === "publicado");
  const summary = data ? summarizePublish(data.workouts, (name, gif) => Boolean(gif) || Boolean(findLibraryExercise(library.index, name))) : null;
  const patientName = patient.profile?.full_name ?? "Paciente";
  const prewarm = () => {
    if (data) void preparePlanPdf("treino", data, { patientName, professionalName: myName ?? null }).catch(() => undefined);
    else warmPdfEngines();
  };

  return (
    <>
      {sentNotice ? (
        <p role="status" className="mb-3 text-sm text-success">
          {sentNotice}
        </p>
      ) : null}
      <div className="mb-4">
        <TrainingWeekCard patientId={patient.id} />
      </div>
      <div className="mb-4">
        <WorkoutHistoryCard patientId={patient.id} />
      </div>
      <div className="mb-4">
        <MobilityWeekCard patientId={patient.id} />
      </div>
      <div className="mb-4">
        <MuscleMapCard patientId={patient.id} />
      </div>
      <div className="mb-4">
        <DocImportSection patient={patient} kind="treino" />
      </div>
      <div className="mb-4">
        <AiFirstDraftSection patient={patient} kind="treino" existing={data ?? null} />
      </div>
      <AsyncSection
        isLoading={isLoading}
        isError={isError}
        isEmpty={!data}
        onRetry={() => refetch()}
        emptyIcon={Dumbbell}
        emptyTitle="Nenhum plano de treino"
        emptyDescription="Crie um treino para o paciente executar no app."
        emptyAction={
          <GatedAction
            canEdit={canEdit}
            reason={DISCIPLINE_REASON.workout}
            wrapperClassName="items-center"
            onClick={() => setEditing(true)}
          >
            <Plus className="h-4 w-4" />
            Criar plano
          </GatedAction>
        }
      >
        {data ? (
          <div className="space-y-6">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="min-w-0 break-words text-lg font-semibold text-foreground">{data.title}</h2>
                  <Badge tone={state === "publicado" ? "success" : "warning"}>{PUBLICATION_BADGE[state]}</Badge>
                </div>
                {data.goal ? <span className="block min-w-0 break-words text-sm text-muted-foreground">{data.goal}</span> : null}
                <p className="mt-1 text-xs text-muted-foreground">
                  {state === "rascunho"
                    ? "O paciente ainda não vê este treino no app. Publique para liberar todos os dias."
                    : `Todos os dias liberados no app${data.published_at ? ` · publicado em ${isoDateBRText(todayIsoBR(new Date(data.published_at)))}` : ""}.`}
                </p>
              </div>
              <div className="flex flex-wrap items-start justify-end gap-2">
                <GatedAction
                  canEdit={canEdit}
                  reason={DISCIPLINE_REASON.workout}
                  wrapperClassName="items-end"
                  variant="outline"
                  className="shrink-0"
                  onClick={() => setEditing(true)}
                >
                  <Pencil className="h-4 w-4" />
                  Editar
                </GatedAction>
                {state === "rascunho" ? (
                  <GatedAction
                    canEdit={canPublishWorkout(perms)}
                    reason={DISCIPLINE_REASON.workout}
                    wrapperClassName="items-end"
                    className="shrink-0"
                    onClick={() => setPublishing(true)}
                  >
                    <Rocket className="h-4 w-4" />
                    Publicar treino
                  </GatedAction>
                ) : (
                  <GatedAction
                    canEdit={canSendKind("treino", perms, Boolean(professional?.id))}
                    reason={SEND_DENIED_REASON.treino}
                    wrapperClassName="items-end"
                    variant="outline"
                    className="shrink-0"
                    onClick={() => setSending(true)}
                    onPointerEnter={prewarm}
                    onFocus={prewarm}
                    onTouchStart={prewarm}
                  >
                    <Send className="h-4 w-4" />
                    Enviar ao paciente
                  </GatedAction>
                )}
              </div>
            </div>

          {storedDraft ? (
            <div data-testid="aviso-rascunho" role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-muted/40 px-3 py-2 text-sm">
              <span className="min-w-0 break-words text-muted-foreground">Há um rascunho não publicado deste plano. O paciente continua vendo a versão publicada.</span>
              <GatedAction canEdit={canEdit} reason={DISCIPLINE_REASON.workout} wrapperClassName="items-end" variant="outline" size="sm" className="shrink-0" onClick={() => setEditing(true)}>
                <Pencil className="h-4 w-4" />
                Continuar editando
              </GatedAction>
            </div>
          ) : null}
          {data.notes?.trim() ? (
            <p data-testid="observacao-treino" className="whitespace-pre-line break-words rounded-lg border bg-muted/30 px-3 py-2 text-sm text-foreground"><span className="font-semibold">Observação do treino: </span>{data.notes.trim()}</p>
          ) : null}
          {(data.week_blocks ?? []).length > 0 ? (
            <Card data-testid="blocos-semana">
              <CardHeader className="space-y-0">
                <CardTitle className="text-base">Na semana toda</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 pt-0">
                {(data.week_blocks ?? []).map((b, i) => (
                  <div key={i} className="min-w-0 text-sm">
                    <Badge tone="muted">{BLOCK_KIND_LABEL[kindOf(b)]}</Badge>{" "}
                    <span className="font-medium text-foreground">{b.name}</span>
                    <span className="text-muted-foreground"> · {[weeklyText(b.times_per_week), blockSummary(b)].filter(Boolean).join(" · ")}</span>
                    {b.notes ? <p className="mt-0.5 text-xs text-muted-foreground">{b.notes}</p> : null}
                  </div>
                ))}
              </CardContent>
            </Card>
          ) : null}
          {data.workouts.map((w) => {
            const cols = visibleColumns(w.workout_exercises);
            return (
            <Card key={w.id}>
              <CardHeader className="min-w-0 flex-row flex-wrap items-center justify-between gap-x-3 gap-y-1 space-y-0">
                <CardTitle className="flex min-w-0 max-w-full items-center gap-2 text-base">
                  {w.letter ? (
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-primary/10 text-sm font-bold text-primary">
                      {w.letter}
                    </span>
                  ) : null}
                  <span className="min-w-0 break-words">{tidyDayName(w.name)}</span>
                </CardTitle>
                <span className="min-w-0 break-words text-xs text-muted-foreground">
                  {w.primary_muscle_group ? muscleGroupLabelSafe(w.primary_muscle_group) : ""}
                  {w.estimated_minutes ? ` · ${w.estimated_minutes} min` : ""}
                </span>
              </CardHeader>
              {w.workout_exercises.length === 0 ? (
                <CardContent data-testid="treino-vazio" className="space-y-1 pb-6 pt-2 text-sm">
                  <p className="font-medium text-foreground">Nenhum exercício neste treino.</p>
                  <p className="text-muted-foreground">O paciente não vê este treino no app. Edite o plano para adicionar exercícios ou remova o treino.</p>
                </CardContent>
              ) : (
              <CardContent className="relative overflow-x-auto p-0">
                <table className="w-full text-left text-sm">
                  <thead className="border-y bg-muted/40 text-xs font-medium uppercase tracking-wide text-muted-foreground">
                    <tr>
                      <th scope="col" className="px-3 py-2 sm:px-6">Exercício</th>
                      <th scope="col" className="px-3 py-2 sm:px-4">Séries × Reps</th>
                      {cols.load ? <th scope="col" className="hidden px-4 py-2 sm:table-cell">Carga</th> : null}
                      {cols.groups ? <th scope="col" className="hidden px-6 py-2 sm:table-cell">Grupos</th> : null}
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {w.workout_exercises.map((ex) => (
                      <tr key={ex.id}>
                        <td className="px-3 py-3 font-medium text-foreground sm:px-6">
                          <div className="flex items-center gap-3">
                            {(() => {
                              const match = findLibraryExercise(library.index, ex.name);
                              return match ? (
                                <ExerciseMedia item={match} zoom className="h-10 w-12 shrink-0 rounded-md" />
                              ) : null;
                            })()}
                            <div className="min-w-0">
                              <span>{ex.name}</span>
                              {ex.notes?.trim() ? <p className="mt-0.5 text-xs font-normal text-muted-foreground">{ex.notes.trim()}</p> : null}
                              {/* No celular, carga e grupos vão embaixo do nome (sem coluna cortada nem rolagem lateral). */}
                              {(cols.load && ex.load_kg != null && ex.load_kg > 0) || (cols.groups && (ex.muscle_groups ?? []).length > 0) ? (
                                <div className="mt-1 flex flex-wrap items-center gap-1 text-xs font-normal text-muted-foreground sm:hidden">
                                  {cols.load && ex.load_kg != null && ex.load_kg > 0 ? <span>Carga {formatWeight(ex.load_kg)}</span> : null}
                                  {cols.groups ? (ex.muscle_groups ?? []).map((g) => (
                                    <Badge key={g} tone="muted">{muscleGroupLabel(g)}</Badge>
                                  )) : null}
                                </div>
                              ) : null}
                            </div>
                          </div>
                        </td>
                        <td className="px-3 py-3 text-muted-foreground sm:whitespace-nowrap sm:px-4">
                          {isExtraBlock(ex.kind) ? (
                            <span data-testid="bloco-resumo" className="flex flex-wrap items-center gap-x-1 gap-y-0.5 break-words">
                              <Badge tone="muted">{BLOCK_KIND_LABEL[kindOf(ex)]}</Badge>{" "}
                              {blockSummary(ex) || "—"}
                            </span>
                          ) : (
                            ex.set_plan && ex.set_plan.length > 0 ? (
                            <span data-testid="series-por-tipo" className="break-words">{[setPlanText(ex.set_plan as SetEntry[]), effortText(ex.rir)].filter(Boolean).join(" · ")}</span>
                          ) : (
                            <>{ex.sets != null ? formatNumber(Number(ex.sets), 1) : "—"} × {formatReps(ex.reps) ?? "—"}</>
                          )
                          )}
                        </td>
                        {cols.load ? (
                          <td className="hidden px-4 py-3 text-muted-foreground sm:table-cell">
                            {ex.load_kg != null && ex.load_kg > 0 ? formatWeight(ex.load_kg) : "—"}
                          </td>
                        ) : null}
                        {cols.groups ? (
                          <td className="hidden px-6 py-3 sm:table-cell">
                            <div className="flex flex-wrap gap-1">
                              {(ex.muscle_groups ?? []).map((g) => (
                                <Badge key={g} tone="muted">
                                  {muscleGroupLabel(g)}
                                </Badge>
                              ))}
                            </div>
                          </td>
                        ) : null}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </CardContent>
              )}
            </Card>
            );
          })}
        </div>
      ) : null}
      </AsyncSection>

      {data && summary ? (
        <>
          <PublishWorkoutDialog
            open={publishing}
            onOpenChange={setPublishing}
            patientId={patient.id}
            patientName={patientName}
            planId={data.id}
            summary={summary}
          />
          <SendToPatientDialog
            open={sending}
            onOpenChange={setSending}
            kind="treino"
            patientId={patient.id}
            patientName={patientName}
            professionalId={professional?.id ?? null}
            planTitle={data.title}
            review={workoutReviewIssues([{ exercises: data.workouts.flatMap((w) => w.workout_exercises).map((e) => ({ ...e, block: isExtraBlock(e.kind) })) }])}
            build={() => preparePlanPdf("treino", data, { patientName, professionalName: myName ?? null })}
            onSent={showSentNotice}
          />
        </>
      ) : null}

      <WorkoutPlanEditor
        patient={patient}
        existing={data ?? null}
        open={editing}
        onOpenChange={setEditing}
        onSaved={showSentNotice}
      />
    </>
  );
}
