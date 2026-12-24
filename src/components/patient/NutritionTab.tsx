import { parseOptions, optionLabel } from "@/lib/domain/mealOptions";
import { lazy, Suspense, useState } from "react";
import { BookOpen, FileText, History, Pencil, Plus, Send, Type, Utensils } from "lucide-react";

import { AiFirstDraftSection } from "./AiFirstDraftSection";
import { AsyncSection } from "./AsyncSection";
import { DocImportSection } from "./docimport/DocImportSection";
import { FoodDiaryCard } from "./FoodDiaryCard";
import { GatedAction } from "./GatedAction";
import { NutritionHistoryDialog } from "./NutritionHistoryDialog";
import { NutritionPlanEditor } from "./NutritionPlanEditor";
import { MyFoodsDialog } from "./dietLibrary/MyFoodsDialog";
import { TextDietSection } from "./TextDietSection";
import { NutritionSimulatorCard } from "./NutritionSimulatorCard";
import { SendToPatientDialog } from "./SendToPatientDialog";
import { useSentNotice } from "@/hooks/useSentNotice";
import { preparePlanPdf, warmPdfEngines } from "@/lib/pdf/preparePlanPdf";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { useNutritionPlan } from "@/hooks/usePlans";
import { useDisciplinePermissions } from "@/hooks/useDisciplines";
import { useCurrentProfessional, useCurrentProfessionalName } from "@/hooks/useCurrentProfessional";
import { canSendKind, SEND_DENIED_REASON } from "@/lib/domain/deliveries";
import { DISCIPLINE_REASON } from "@/lib/domain/disciplines";
import { formatNumber } from "@/lib/domain/format";
import { energyLabel, mealKcal, planEnergy, planStructureIssues } from "@/lib/domain/planEnergy";
import type { PatientDetail } from "@/types/db";

const MealShareDialog = lazy(() => import("./mealShare/MealShareDialog").then((m) => ({ default: m.MealShareDialog })));

export function NutritionTab({ patient }: { patient: PatientDetail }) {
  const { data, isLoading, isError, refetch } = useNutritionPlan(patient.id);
  const [editing, setEditing] = useState(false);
  const [sending, setSending] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [history, setHistory] = useState(false);
  const [writing, setWriting] = useState(false);
  const [myFoods, setMyFoods] = useState(false);
  const [sentNotice, showSentNotice] = useSentNotice();
  const { perms } = useDisciplinePermissions();
  const { data: professional } = useCurrentProfessional();
  const { data: myName } = useCurrentProfessionalName();
  const canEdit = perms.canEditNutrition;

  const prewarm = () => {
    const who = { patientName: patient.profile?.full_name ?? "Paciente", professionalName: myName ?? null };
    if (data) void preparePlanPdf("plano_alimentar", data, who).catch(() => undefined);
    else warmPdfEngines();
  };
  const energy = planEnergy(data?.meals ?? []);
  const issues = data ? planStructureIssues(data.meals) : [];

  return (
    <>
      {sentNotice ? (
        <p role="status" className="mb-3 text-sm text-success">
          {sentNotice}
        </p>
      ) : null}
      <div className="mb-4">
        <DocImportSection patient={patient} kind="dieta" />
      </div>
      {/* três modos de montar: com IA, manual e texto livre (Quadro #3428, C07) */}
      <div className="mb-4 space-y-3">
        <AiFirstDraftSection patient={patient} kind="dieta" existing={data ?? null} />
        {canEdit ? (
          <div className="flex flex-wrap gap-2" data-testid="plan-modes">
            <Button variant="outline" className="h-10" onClick={() => setEditing(true)}>
              <Pencil className="h-4 w-4" aria-hidden />
              Montar manualmente
            </Button>
            <Button variant="outline" className="h-10" aria-pressed={writing} onClick={() => setWriting((v) => !v)}>
              <Type className="h-4 w-4" aria-hidden />
              Escrever em texto livre
            </Button>
            <Button variant="ghost" className="h-10" onClick={() => setMyFoods(true)}>
              <BookOpen className="h-4 w-4" aria-hidden />
              Meus alimentos
            </Button>
          </div>
        ) : null}
        <TextDietSection patient={patient} existing={data ?? null} open={writing && canEdit} onClose={() => setWriting(false)} />
      </div>
      {myFoods ? <MyFoodsDialog open={myFoods} onOpenChange={setMyFoods} /> : null}
      <AsyncSection
        isLoading={isLoading}
        isError={isError}
        isEmpty={!data}
        onRetry={() => refetch()}
        emptyIcon={Utensils}
        emptyTitle="Nenhum plano alimentar"
        emptyDescription="Crie um plano alimentar para o paciente seguir no app."
        emptyAction={
          <GatedAction
            canEdit={canEdit}
            reason={DISCIPLINE_REASON.nutrition}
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
                <h2 className="break-words text-lg font-semibold text-foreground">{data.title}</h2>
                <span className="text-sm text-muted-foreground" data-testid="plan-energy">{energyLabel(energy)}</span>
              </div>
              <div className="flex flex-wrap items-start justify-end gap-2">
                <GatedAction
                  canEdit={canSendKind("plano_alimentar", perms, Boolean(professional?.id)) && issues.length === 0}
                  reason={issues.length > 0 ? "Revise o plano antes de enviar (veja o aviso abaixo)." : SEND_DENIED_REASON.plano_alimentar}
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
                <GatedAction
                  canEdit={canEdit}
                  reason={DISCIPLINE_REASON.nutrition}
                  wrapperClassName="items-end"
                  variant="outline"
                  className="shrink-0"
                  onClick={() => setSharing(true)}
                >
                  <FileText className="h-4 w-4" />
                  Gerar PDF para o paciente
                </GatedAction>
                <GatedAction
                  canEdit={canEdit}
                  reason={DISCIPLINE_REASON.nutrition}
                  wrapperClassName="items-end"
                  variant="outline"
                  className="shrink-0"
                  onClick={() => setEditing(true)}
                >
                  <Pencil className="h-4 w-4" />
                  Editar
                </GatedAction>
                <Button variant="outline" className="shrink-0" onClick={() => setHistory(true)}>
                  <History className="h-4 w-4" />
                  Histórico
                </Button>
              </div>
            </div>

          {issues.length > 0 ? (
            <div role="alert" data-testid="plan-issues" className="rounded-md border border-warning/40 bg-warning/15 px-3 py-2 text-sm text-warning-foreground dark:text-warning">
              <p className="font-medium">Este plano está ambíguo para o paciente e não pode ser enviado assim:</p>
              <ul className="mt-1 list-inside list-disc">
                {issues.map((t) => (
                  <li key={t} className="break-words">{t}</li>
                ))}
              </ul>
            </div>
          ) : null}
          {data.notes ? <p className="whitespace-pre-line break-words rounded-md border px-3 py-2 text-sm text-muted-foreground" data-testid="plan-notes">{data.notes}</p> : null}
          <div className="space-y-3">
            {data.meals.map((meal) => (
              <Card key={meal.id}>
                <CardContent className="flex items-start justify-between gap-4 p-5">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      {meal.time ? (
                        <span className="rounded-md bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground">
                          {meal.time}
                        </span>
                      ) : null}
                      <h3 className="font-medium text-foreground">{meal.name ?? "Refeição"}</h3>
                      {meal.kind === "complemento" ? <span className="rounded-md border px-2 py-0.5 text-xs text-muted-foreground">Sem horário</span> : null}
                    </div>
                    {meal.items && meal.items.length > 0 && parseOptions(meal.options).length > 0 ? (
                      <p className="mt-2 text-xs font-medium text-foreground">{optionLabel(1, (meal as { code?: string | null }).code, (meal as { dish?: string | null }).dish)}</p>
                    ) : null}
                    {meal.items && meal.items.length > 0 ? (
                      <ul className="mt-2 list-inside list-disc text-sm text-muted-foreground">
                        {meal.items.map((item, i) => (
                          <li key={i}>{item}</li>
                        ))}
                      </ul>
                    ) : null}
                    {parseOptions(meal.options).length > 0 ? (
                      <>
                        <p className="mt-2 text-xs text-muted-foreground" data-testid="meal-options-count">
                          + {parseOptions(meal.options).length} {parseOptions(meal.options).length === 1 ? "opção de troca" : "opções de troca"}
                        </p>
                        <div className="mt-1 space-y-1" data-testid="meal-options-list">
                          {parseOptions(meal.options).map((o, k) => (
                            <p key={k} className="break-words text-xs text-muted-foreground">
                              <span className="font-medium text-foreground">{optionLabel(k + 2, o.code, o.name)}{o.calories != null ? ` · ${formatNumber(o.calories, 0)} kcal` : ""}:</span> {o.items.join("; ")}
                            </p>
                          ))}
                        </div>
                      </>
                    ) : null}
                    {meal.notes ? <p className="mt-2 whitespace-pre-line break-words text-xs text-muted-foreground" data-testid="meal-notes">Observação: {meal.notes}</p> : null}
                  </div>
                  {mealKcal(meal) != null ? (
                    <span className="shrink-0 text-right text-sm font-medium text-foreground">
                      {formatNumber(Number(mealKcal(meal)), 1)} kcal
                      {meal.calories == null ? <span className="block text-xs font-normal text-muted-foreground">parcial</span> : null}
                    </span>
                  ) : null}
                </CardContent>
              </Card>
            ))}
          </div>
          <NutritionSimulatorCard key={`${data.id}:${data.created_at}`} patientId={patient.id} planId={data.id} canEdit={canEdit} />
        </div>
      ) : null}
      </AsyncSection>

      <FoodDiaryCard patientId={patient.id} />

      {data ? (
        <SendToPatientDialog
          open={sending}
          onOpenChange={setSending}
          kind="plano_alimentar"
          patientId={patient.id}
          patientName={patient.profile?.full_name ?? "Paciente"}
          professionalId={professional?.id ?? null}
          planTitle={data.title}
          build={() => preparePlanPdf("plano_alimentar", data, { patientName: patient.profile?.full_name ?? "Paciente", professionalName: myName ?? null })}
          onSent={showSentNotice}
        />
      ) : null}

      {data && sharing ? (
        <Suspense fallback={null}>
          <MealShareDialog open={sharing} onOpenChange={setSharing} patient={patient} plan={data} />
        </Suspense>
      ) : null}

      {data ? <NutritionHistoryDialog patientId={patient.id} plan={data} canEdit={canEdit} open={history} onOpenChange={setHistory} /> : null}

      <NutritionPlanEditor
        patient={patient}
        existing={data ?? null}
        open={editing}
        onOpenChange={setEditing}
      />
    </>
  );
}
