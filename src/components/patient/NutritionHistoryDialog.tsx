import { useState } from "react";
import { History, Loader2, RotateCcw } from "lucide-react";

import { AsyncSection } from "./AsyncSection";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useNutritionPlanHistory, useRestoreNutritionPlan } from "@/hooks/usePlanHistory";
import type { PlanVersion } from "@/lib/api/planHistory";
import { formatDate, formatNumber } from "@/lib/domain/format";
import { optionLabel, parseOptions } from "@/lib/domain/mealOptions";
import type { NutritionPlanFull } from "@/types/db";

const when = (iso: string) => `${formatDate(iso)} às ${new Date(iso).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}`;
const by = (name: string | null | undefined) => name?.trim() || "autor não registrado";

function VersionMeals({ version }: { version: PlanVersion }) {
  return (
    <ul className="space-y-2 border-t pt-2">
      {(version.snapshot.meals ?? []).map((m) => (
        <li key={m.id} className="break-words text-sm text-muted-foreground">
          <p className="font-medium text-foreground">
            {[m.time, m.name ?? "Refeição"].filter(Boolean).join(" · ")}
            {m.calories != null ? ` · ${formatNumber(Number(m.calories), 0)} kcal` : ""}
          </p>
          <p>{(m.items ?? []).join("; ")}</p>
          {parseOptions(m.options).map((o, k) => (
            <p key={k} className="text-xs">
              {optionLabel(k + 2, o.code, o.name)}: {o.items.join("; ")}
            </p>
          ))}
          {m.marks?.length ? <p className="text-xs">Marcações do paciente guardadas: {m.marks.length}</p> : null}
        </li>
      ))}
    </ul>
  );
}

function VersionList({ patientId, plan, canEdit }: { patientId: string; plan: NutritionPlanFull; canEdit: boolean }) {
  const history = useNutritionPlanHistory(patientId, true);
  const restore = useRestoreNutritionPlan(patientId);
  const [seen, setSeen] = useState<string | null>(null);
  const [asking, setAsking] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const versions = history.data ?? [];
  const current = (versions[0]?.version ?? 0) + 1;

  function run(v: PlanVersion) {
    setMessage(null);
    restore.mutate(
      { versionId: v.id, expectedAt: plan.created_at },
      {
        onSuccess: () => {
          setAsking(null);
          setMessage(`Versão ${v.version} restaurada como versão nova.`);
        },
        onError: (e) =>
          setMessage((e as { hint?: string }).hint === "PLAN_CHANGED" ? "O plano mudou enquanto você olhava. Feche e abra o histórico de novo." : "Não foi possível restaurar. Tente novamente."),
      },
    );
  }

  return (
    <AsyncSection isLoading={history.isLoading} isError={history.isError} isEmpty={false} onRetry={() => history.refetch()} emptyIcon={History} emptyTitle="" emptyDescription="">
      <div className="space-y-3">
        {message ? (
          <p role="status" className="text-sm text-foreground">
            {message}
          </p>
        ) : null}
        <div className="rounded-lg border border-primary/40 bg-primary/5 p-3">
          <p className="text-sm font-semibold text-foreground">Versão {current} (atual)</p>
          <p className="break-words text-xs text-muted-foreground">
            {plan.title} · {when(plan.created_at)} · {by(plan.saved_by_name)}
          </p>
        </div>
        {versions.map((v) => (
          <div key={v.id} className="space-y-2 rounded-lg border p-3" data-testid="plan-version">
            <p className="text-sm font-semibold text-foreground">Versão {v.version}</p>
            <p className="break-words text-xs text-muted-foreground">
              {v.title} · {when(v.saved_at)} · {by(v.saved_by_name)}
            </p>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" className="h-10" aria-expanded={seen === v.id} aria-label={`Ver versão ${v.version}`} onClick={() => setSeen(seen === v.id ? null : v.id)}>
                {seen === v.id ? "Ocultar" : "Ver"}
              </Button>
              {canEdit && asking !== v.id ? (
                <Button variant="outline" className="h-10" aria-label={`Restaurar versão ${v.version}`} onClick={() => setAsking(v.id)}>
                  <RotateCcw className="h-4 w-4" />
                  Restaurar
                </Button>
              ) : null}
            </div>
            {asking === v.id ? (
              <div className="space-y-2 rounded-md bg-muted p-3">
                <p className="text-sm text-foreground">A versão {v.version} vira a versão atual e o paciente passa a vê-la. A de agora continua no histórico.</p>
                <div className="flex flex-wrap gap-2">
                  <Button className="h-10" disabled={restore.isPending} onClick={() => run(v)}>
                    {restore.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                    Restaurar como nova versão
                  </Button>
                  <Button variant="ghost" className="h-10" disabled={restore.isPending} onClick={() => setAsking(null)}>
                    Cancelar
                  </Button>
                </div>
              </div>
            ) : null}
            {seen === v.id ? <VersionMeals version={v} /> : null}
          </div>
        ))}
        {versions.length === 0 ? <p className="text-sm text-muted-foreground">Ainda não há versões anteriores. A partir da próxima alteração, a de agora fica guardada aqui.</p> : null}
      </div>
    </AsyncSection>
  );
}

export function NutritionHistoryDialog({ patientId, plan, canEdit, open, onOpenChange }: { patientId: string; plan: NutritionPlanFull; canEdit: boolean; open: boolean; onOpenChange: (o: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="grid-rows-[auto_minmax(0,1fr)]">
        <DialogHeader>
          <DialogTitle>Histórico do plano alimentar</DialogTitle>
          <DialogDescription>Cada alteração guarda a versão anterior. O paciente vê sempre a atual.</DialogDescription>
        </DialogHeader>
        <DialogBody>{open ? <VersionList patientId={patientId} plan={plan} canEdit={canEdit} /> : null}</DialogBody>
      </DialogContent>
    </Dialog>
  );
}
