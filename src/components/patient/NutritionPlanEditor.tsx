import { useEffect, useRef, useState } from "react";
import { Loader2, Plus } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { TemplateBar } from "./dietLibrary/TemplateBar";
import { MealFields, badKcal, kcalId } from "./planEditor/MealFields";
import { usePlanCalc } from "./planEditor/usePlanCalc";
import {
  caloriesText, emptyComplement, emptyMeal, fromExisting, fromTemplate, mealItems, placeNewMeals, toKcal, toMealInput,
  type MealForm, type PlanForm,
} from "./planEditor/model";
import { addTotals, linesOf, macrosText, missingNote, totalsOf } from "@/lib/domain/planNutrition";
import { useSaveNutritionPlan } from "@/hooks/usePlanMutations";
import { useDisciplinePermissions } from "@/hooks/useDisciplines";
import { DISCIPLINE_REASON, isDisciplineDenied, writeDeniedMessage } from "@/lib/domain/disciplines";
import { captureException } from "@/lib/observability/sentry";
import type { SaveNutritionPlanInput } from "@/lib/api/planMutations";
import { AiDraftBanner } from "./AiDraftBanner";
import { nutritionFormFromPayload, type AiPlanDraft } from "@/lib/domain/planDraft";
import type { NutritionPlanFull, PatientDetail } from "@/types/db";

export { toKcal, placeNewMeals };

const initialForm = (existing: NutritionPlanFull | null, draft: AiPlanDraft | null | undefined): PlanForm => {
  if (!draft || draft.payload.kind !== "dieta") return fromExisting(existing);
  const f = nutritionFormFromPayload(draft.payload);
  return {
    title: f.title,
    notes: existing?.notes ?? "",
    // o número já vem calculado pela base no servidor; vale enquanto os itens forem os mesmos
    meals: f.meals.map((m) => ({ ...emptyMeal(), time: m.time, name: m.name, items: m.items, orig: { items: m.items, calories: m.calories }, options: m.options.map((o) => ({ items: o.items, calories: null, orig: { items: o.items, calories: o.calories } })) })),
  };
};

interface Props {
  patient: PatientDetail;
  existing: NutritionPlanFull | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** A8: rascunho da Vertexa IA em revisão (pré-preenche o formulário; só vira plano quando o profissional salva). */
  draft?: AiPlanDraft | null;
  /** Chamado depois de salvar o plano com sucesso a partir do rascunho. */
  onDraftSaved?: (draft: AiPlanDraft) => void;
  /** Formulário já conferido (texto livre): abre preenchido e só grava quando o profissional salva. */
  prefill?: PlanForm | null;
  onSaved?: () => void;
}

export function NutritionPlanEditor({ patient, existing, open, onOpenChange, draft, onDraftSaved, prefill, onSaved }: Props) {
  const [form, setForm] = useState<PlanForm>(() => prefill ?? initialForm(existing, draft));
  const [error, setError] = useState<string | null>(null);
  // Campo de calorias que impediu o salvar: o aviso fica junto dele, com foco e rolagem (a janela é alta e o rodapé some).
  const [kcalError, setKcalError] = useState<{ meal: number; option: number | null; message: string } | null>(null);
  useEffect(() => {
    if (!kcalError) return;
    const el = document.getElementById(kcalId(kcalError.meal, kcalError.option));
    el?.focus({ preventScroll: true });
    el?.scrollIntoView?.({ block: "center" });
  }, [kcalError]);
  const save = useSaveNutritionPlan(patient.id);
  const { perms } = useDisciplinePermissions();
  const canEdit = perms.canEditNutrition;

  // O formulário é montado só ao abrir (ou ao trocar de rascunho): uma atualização dos dados no meio da edição não apaga o que foi digitado.
  const seededFor = useRef<string | null>(null);
  const expectedAt = useRef<string | null>(existing?.created_at ?? null);
  const [removedSaved, setRemovedSaved] = useState(false);
  useEffect(() => {
    if (!open) {
      seededFor.current = null;
      return;
    }
    const key = draft?.id ?? "plan";
    if (seededFor.current === key) return;
    seededFor.current = key;
    expectedAt.current = existing?.created_at ?? null;
    setForm(prefill ?? initialForm(existing, draft));
    setError(null);
    setKcalError(null);
    setRemovedSaved(false);
  }, [open, existing, draft, prefill]);

  const texts = form.meals.flatMap((m) => [m.items, ...m.options.map((o) => o.items)]);
  const calc = usePlanCalc(open, texts, form.meals.flatMap((m) => (m.id ? [m.id] : [])));
  const src = { cache: calc.cache, stored: calc.stored };
  const [preparing, setPreparing] = useState(false);
  const saving = preparing || save.isPending;
  // dia = opção 1 de cada refeição + complemento
  const dayParts = form.meals.map((m) => ({ totals: totalsOf(mealItems(m, src)), meal: m })).filter((p) => linesOf(p.meal.items).length > 0);
  const day = addTotals(dayParts.map((p) => p.totals));
  const dayKcal = dayParts.reduce((a, p) => a + (toKcal(caloriesText(p.meal, p.totals)) ?? Math.round(p.totals.kcal)), 0);
  const dayPartial = dayParts.some((p) => toKcal(caloriesText(p.meal, p.totals)) === null);

  function patchMeal(i: number, patch: Partial<MealForm>) {
    setForm((f) => ({ ...f, meals: f.meals.map((m, idx) => (idx === i ? { ...m, ...patch } : m)) }));
  }

  async function handleSave() {
    setError(null);
    setKcalError(null);
    if (!canEdit) {
      setError(DISCIPLINE_REASON.nutrition);
      return;
    }
    if (!form.title.trim()) {
      setError("Dê um título ao plano.");
      return;
    }
    const meals = placeNewMeals(form.meals.filter((m) => linesOf(m.items).length > 0 || (!m.complement && m.name.trim())));
    if (meals.length === 0) {
      setError("Adicione ao menos uma refeição.");
      return;
    }
    for (const [i, m] of form.meals.entries()) {
      if (linesOf(m.items).length === 0 && (m.complement || !m.name.trim())) continue;
      const option = badKcal(m.calories ?? "") ? null : m.options.findIndex((o) => badKcal(o.calories ?? ""));
      if (option === -1) continue;
      const where = `"${m.name.trim() || "refeição sem nome"}"${option === null ? "" : ` (Opção ${option + 2})`}`;
      setKcalError({ meal: i, option, message: `Confira as calorias de ${where}: use só o número, por exemplo 450.` });
      return;
    }
    setError(null);
    setPreparing(true);
    // o que ainda não foi calculado é calculado antes de gravar; sem a calculadora, o item vai "sem dado"
    // limite de 3 s: salvar não pode ficar preso numa calculadora lenta
    const late = new Promise<null>((done) => setTimeout(() => done(null), 3000));
    const [, stored] = await Promise.all([
      Promise.race([calc.ensure(meals.flatMap((m) => [m.items, ...m.options.map((o) => o.items)])), late]),
      Promise.race([calc.loadStored(), late]),
    ]);
    setPreparing(false);
    const input: SaveNutritionPlanInput = {
      patientId: patient.id,
      professionalId: patient.professionals[0]?.id ?? null,
      title: form.title.trim(),
      notes: form.notes.trim(),
      // sem a leitura dos itens gravados, a RPC mantém os das opções que não mudaram
      meals: meals.map((m) => toMealInput(m, { cache: calc.cache, stored }, stored !== null)),
      expectedAt: expectedAt.current,
    };
    save.mutate(input, {
      onSuccess: () => {
        if (draft) onDraftSaved?.(draft);
        onSaved?.();
        onOpenChange(false);
      },
      onError: (err) => {
        if ((err as { hint?: string } | null)?.hint === "PLAN_CHANGED") {
          setError("Este plano foi alterado enquanto você editava. Feche, abra de novo e refaça a mudança.");
        } else if (isDisciplineDenied(err)) {
          captureException(err, { source: "authz", scope: "nutrition" });
          setError(writeDeniedMessage(err, "nutrition"));
        } else {
          setError("Não foi possível salvar o plano. Tente novamente.");
        }
      },
    });
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{draft ? "Revisar rascunho do plano alimentar" : existing ? "Editar plano alimentar" : "Novo plano alimentar"}</DialogTitle>
          <DialogDescription>
            {draft ? "Revise tudo e ajuste. O paciente só vê o plano depois que você clicar em Publicar plano." : "Um item por linha em cada refeição. O paciente verá no app."}
          </DialogDescription>
        </DialogHeader>

        <DialogBody className="space-y-5">
          {draft ? <AiDraftBanner draft={draft} hasPublished={existing != null} /> : null}
          <div className="space-y-2">
            <Label htmlFor="np-title">Título</Label>
            <Input
              id="np-title"
              autoFocus
              aria-invalid={Boolean(error) && !form.title.trim()}
              value={form.title}
              onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
              placeholder="Ex.: Plano 1600 kcal"
            />
          </div>

          <TemplateBar
            title={form.title.trim()}
            meals={() => form.meals.filter((m) => linesOf(m.items).length > 0).map((m) => toMealInput(m, src, false))}
            onUse={(t) => { setRemovedSaved(form.meals.some((m) => m.id)); setForm((f) => fromTemplate(t, f.notes)); }}
          />

          {form.meals.map((m, i) => (
            <MealFields
              key={m.id ?? `new-${i}`}
              meal={m}
              index={i}
              kcalError={kcalError?.meal === i ? kcalError : null}
              src={src}
              canRemove={form.meals.length > 1}
              onChange={(patch) => patchMeal(i, patch)}
              onRemove={() => {
                if (m.id) setRemovedSaved(true);
                setForm((f) => ({ ...f, meals: f.meals.filter((_, idx) => idx !== i) }));
              }}
            />
          ))}

          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => setForm((f) => ({ ...f, meals: [...f.meals, emptyMeal()] }))}>
              <Plus className="h-4 w-4" />
              Adicionar refeição
            </Button>
            {form.meals.some((m) => m.complement) ? null : (
              <Button variant="outline" onClick={() => setForm((f) => ({ ...f, meals: [...f.meals, emptyComplement()] }))}>
                <Plus className="h-4 w-4" />
                Complemento diário
              </Button>
            )}
          </div>

          <div className="space-y-2">
            <Label htmlFor="np-notes">Observações do plano (o paciente lê)</Label>
            <Textarea id="np-notes" value={form.notes} maxLength={2000} onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))} />
          </div>

          {day.items > 0 ? (
            <div className="rounded-lg border bg-muted/40 p-3 text-sm" data-testid="plan-day-total">
              <p className="font-semibold text-foreground">Total do dia: {dayKcal.toLocaleString("pt-BR")} kcal{dayPartial ? " (parcial)" : ""}</p>
              <p className="text-muted-foreground">{macrosText(day)}</p>
              {missingNote(day) ? <p className="break-words text-xs text-warning-foreground dark:text-warning">{missingNote(day)}</p> : null}
              <p className="text-xs text-muted-foreground">Soma a opção 1 de cada refeição e o complemento.</p>
            </div>
          ) : null}
          {calc.failed ? <p role="status" className="text-sm text-muted-foreground">Não consegui calcular agora. Os itens ficam sem dado; você pode digitar as calorias.</p> : null}

          {removedSaved ? (
            <p role="status" className="text-sm text-muted-foreground">
              Ao salvar, as marcações do paciente nas refeições removidas ficam guardadas no Histórico.
            </p>
          ) : null}

          {!canEdit ? (
            <p className="text-sm text-muted-foreground" role="note">
              {DISCIPLINE_REASON.nutrition}
            </p>
          ) : null}
          {error ? (
            <p className="text-sm text-destructive" role="alert">
              {error}
            </p>
          ) : null}
        </DialogBody>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>
            Cancelar
          </Button>
          <Button onClick={() => void handleSave()} disabled={!canEdit || saving} aria-busy={saving}>
            {saving ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
            {saving ? "Salvando…" : draft ? "Publicar plano" : "Salvar plano"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
