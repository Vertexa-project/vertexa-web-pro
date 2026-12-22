import { useEffect, useRef, useState } from "react";
import { Loader2, Plus, Trash2 } from "lucide-react";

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
import { useSaveNutritionPlan } from "@/hooks/usePlanMutations";
import { useDisciplinePermissions } from "@/hooks/useDisciplines";
import { DISCIPLINE_REASON, isDisciplineDenied, writeDeniedMessage } from "@/lib/domain/disciplines";
import { captureException } from "@/lib/observability/sentry";
import type { MealInput, SaveNutritionPlanInput } from "@/lib/api/planMutations";
import { MAX_ALTERNATIVES, kcalWarning, parseOptions } from "@/lib/domain/mealOptions";
import { AiDraftBanner } from "./AiDraftBanner";
import { nutritionFormFromPayload, type AiPlanDraft } from "@/lib/domain/planDraft";
import type { NutritionPlanFull, PatientDetail } from "@/types/db";

interface OptionForm {
  items: string;
  calories: string;
  /** Posição desta opção no plano gravado (2..6); os itens calculados e as marcações a acompanham. */
  source?: number;
}
interface MealForm {
  /** Id da refeição no plano gravado: mantê-lo preserva as marcações "Comi esta" do paciente. */
  id?: string;
  time: string;
  name: string;
  items: string;
  calories: string;
  options: OptionForm[];
}
interface PlanForm {
  title: string;
  meals: MealForm[];
}

const emptyMeal = (): MealForm => ({ time: "", name: "", items: "", calories: "", options: [] });

function fromExisting(plan: NutritionPlanFull | null): PlanForm {
  if (!plan) return { title: "", meals: [emptyMeal()] };
  return {
    title: plan.title,
    meals: plan.meals.length
      ? plan.meals.map((m) => ({
          id: m.id,
          time: m.time ?? "",
          name: m.name ?? "",
          items: (m.items ?? []).join("\n"),
          calories: m.calories?.toString() ?? "",
          options: parseOptions(m.options).map((o, k) => ({ items: o.items.join("\n"), calories: o.calories?.toString() ?? "", source: k + 2 })),
        }))
      : [emptyMeal()],
  };
}

interface Props {
  patient: PatientDetail;
  existing: NutritionPlanFull | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** A8: rascunho da Vertexa IA em revisão (pré-preenche o formulário; só vira plano quando o profissional salva). */
  draft?: AiPlanDraft | null;
  /** Chamado depois de salvar o plano com sucesso a partir do rascunho. */
  onDraftSaved?: (draft: AiPlanDraft) => void;
}

/** "450,5" → 451; "1.600" e "1.600,4" → 1600 (ponto de milhar). Não depende do idioma do navegador, que lia "450,5" como 4505. */
export function toKcal(v: string): number | null {
  const t = v.replace(/\s|kcal/gi, "");
  if (!t) return null;
  const n = Number(/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(t) ? t.replace(/\./g, "").replace(",", ".") : t.replace(",", "."));
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : null;
}
/** Ao sair do campo mostra o número que será gravado; o que não é número fica à vista para corrigir. */
const kcalText = (v: string) => toKcal(v)?.toString() ?? v.trim();
const badKcal = (v: string) => Boolean(v.trim()) && toKcal(v) === null;
const kcalId = (meal: number, option: number | null) => `np-kcal-${meal}-${option ?? "base"}`;
const linesOf = (text: string) => text.split("\n").map((s) => s.trim()).filter(Boolean);

function mealInput(m: MealForm): MealInput {
  const options = m.options.map((o) => ({ items: linesOf(o.items), calories: toKcal(o.calories), source: o.source })).filter((o) => o.items.length > 0);
  return {
    ...(m.id ? { id: m.id, optionSources: [1, ...options.map((o) => o.source ?? null)] } : {}),
    time: m.time.trim() || null,
    name: m.name.trim() || null,
    items: linesOf(m.items),
    calories: toKcal(m.calories),
    options: options.map(({ items, calories }) => ({ items, calories })),
  };
}

const minutesOf = (t: string): number | null => {
  const m = /^(\d{1,2})(?::|h)(\d{2})?/i.exec(t.trim());
  return m ? Number(m[1]) * 60 + Number(m[2] ?? 0) : null;
};

/** Refeição nova com horário entra no lugar certo do dia (almoço antes do jantar); as que já existiam mantêm a ordem do profissional. */
export function placeNewMeals<T extends { id?: string | null; time: string }>(meals: T[]): T[] {
  if (!meals.some((m) => m.id)) return meals;
  const out = meals.filter((m) => m.id || minutesOf(m.time) === null);
  for (const m of meals.filter((x) => !x.id && minutesOf(x.time) !== null)) {
    const at = out.findIndex((x) => (minutesOf(x.time) ?? -1) > (minutesOf(m.time) as number));
    out.splice(at < 0 ? out.length : at, 0, m);
  }
  return out;
}

const initialForm = (existing: NutritionPlanFull | null, draft: AiPlanDraft | null | undefined): PlanForm =>
  draft && draft.payload.kind === "dieta" ? nutritionFormFromPayload(draft.payload) : fromExisting(existing);

export function NutritionPlanEditor({ patient, existing, open, onOpenChange, draft, onDraftSaved }: Props) {
  const [form, setForm] = useState<PlanForm>(() => initialForm(existing, draft));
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
    setForm(initialForm(existing, draft));
    setError(null);
    setKcalError(null);
    setRemovedSaved(false);
  }, [open, existing, draft]);

  function patchMeal(i: number, patch: Partial<MealForm>) {
    setForm((f) => ({ ...f, meals: f.meals.map((m, idx) => (idx === i ? { ...m, ...patch } : m)) }));
  }

  function patchOption(i: number, j: number, patch: Partial<OptionForm>) {
    patchMeal(i, { options: form.meals[i].options.map((o, k) => (k === j ? { ...o, ...patch } : o)) });
  }

  const kcalMessage = (i: number, j: number | null, value: string) =>
    kcalError && kcalError.meal === i && kcalError.option === j && badKcal(value) ? (
      <p id={`${kcalId(i, j)}-erro`} className="text-sm text-destructive" role="alert">
        {kcalError.message}
      </p>
    ) : null;

  function handleSave() {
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
    const meals = placeNewMeals(form.meals.filter((m) => m.name.trim() || m.items.trim()));
    if (meals.length === 0) {
      setError("Adicione ao menos uma refeição.");
      return;
    }
    for (const [i, m] of form.meals.entries()) {
      if (!m.name.trim() && !m.items.trim()) continue;
      const option = badKcal(m.calories) ? null : m.options.findIndex((o) => badKcal(o.calories));
      if (option === -1) continue;
      const where = `"${m.name.trim() || "refeição sem nome"}"${option === null ? "" : ` (Opção ${option + 2})`}`;
      setKcalError({ meal: i, option, message: `Confira as calorias de ${where}: use só o número, por exemplo 450.` });
      return;
    }
    const input: SaveNutritionPlanInput = {
      patientId: patient.id,
      professionalId: patient.professionals[0]?.id ?? null,
      title: form.title.trim(),
      meals: meals.map(mealInput),
      expectedAt: expectedAt.current,
    };
    save.mutate(input, {
      onSuccess: () => {
        if (draft) onDraftSaved?.(draft);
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

          {form.meals.map((m, i) => (
            <div key={m.id ?? `new-${i}`} className="space-y-3 rounded-lg border p-4" data-testid="meal-card">
              <div className="flex flex-wrap items-center gap-2 sm:flex-nowrap">
                <Input
                  className="w-24"
                  value={m.time}
                  onChange={(e) => patchMeal(i, { time: e.target.value })}
                  placeholder="07:00"
                  aria-label="Horário"
                />
                <Input
                  className="order-first min-w-0 basis-full sm:order-none sm:basis-auto sm:flex-1"
                  value={m.name}
                  onChange={(e) => patchMeal(i, { name: e.target.value })}
                  placeholder="Nome da refeição (ex.: Café da manhã)"
                  aria-label="Nome da refeição"
                />
                <Input
                  id={kcalId(i, null)}
                  aria-describedby={kcalError?.meal === i && kcalError.option === null && badKcal(m.calories) ? `${kcalId(i, null)}-erro` : undefined}
                  inputMode="decimal"
                  className="w-28"
                  value={m.calories}
                  aria-invalid={badKcal(m.calories) || undefined}
                  onBlur={(e) => patchMeal(i, { calories: kcalText(e.target.value) })}
                  onChange={(e) => patchMeal(i, { calories: e.target.value })}
                  placeholder="kcal"
                  aria-label="Calorias"
                />
                <Button
                  variant="ghost"
                  size="icon"
                  className="shrink-0 text-muted-foreground hover:text-destructive"
                  aria-label="Remover refeição"
                  disabled={form.meals.length === 1}
                  onClick={() => {
                    if (m.id) setRemovedSaved(true);
                    setForm((f) => ({ ...f, meals: f.meals.filter((_, idx) => idx !== i) }));
                  }}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
              {kcalMessage(i, null, m.calories)}
              <Textarea
                value={m.items}
                onChange={(e) => patchMeal(i, { items: e.target.value })}
                placeholder={"Itens (um por linha)\n2 ovos\n1 fatia de pão integral"}
                aria-label="Itens da refeição"
              />

              {m.options.map((o, j) => {
                const warn = kcalWarning(toKcal(m.calories), toKcal(o.calories));
                return (
                  <div key={j} className="space-y-2 rounded-md border border-dashed p-3" data-testid="meal-option">
                    <div className="flex items-center gap-2">
                      <span className="shrink-0 text-xs font-semibold text-muted-foreground">Opção {j + 2}</span>
                      <Input
                        id={kcalId(i, j)}
                        aria-describedby={kcalError?.meal === i && kcalError.option === j && badKcal(o.calories) ? `${kcalId(i, j)}-erro` : undefined}
                        inputMode="decimal"
                        className="w-28"
                        value={o.calories}
                        aria-invalid={badKcal(o.calories) || undefined}
                        onBlur={(e) => patchOption(i, j, { calories: kcalText(e.target.value) })}
                        onChange={(e) => patchOption(i, j, { calories: e.target.value })}
                        placeholder="kcal"
                        aria-label={`Calorias da opção ${j + 2}`}
                      />
                      <Button
                        variant="ghost"
                        size="icon"
                        className="ml-auto shrink-0 text-muted-foreground hover:text-destructive"
                        aria-label={`Remover opção ${j + 2}`}
                        onClick={() => patchMeal(i, { options: m.options.filter((_, k) => k !== j) })}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                    {kcalMessage(i, j, o.calories)}
                    <Textarea
                      value={o.items}
                      onChange={(e) => patchOption(i, j, { items: e.target.value })}
                      placeholder={"Itens da opção (um por linha)"}
                      aria-label={`Itens da opção ${j + 2}`}
                    />
                    {warn ? <p className="text-xs text-diet" role="note">{warn}</p> : null}
                  </div>
                );
              })}
              {m.options.length < MAX_ALTERNATIVES ? (
                <Button variant="ghost" size="sm" className="h-10 sm:h-9" onClick={() => patchMeal(i, { options: [...m.options, { items: "", calories: "" }] })}>
                  <Plus className="h-4 w-4" />
                  Adicionar opção de troca
                </Button>
              ) : null}
            </div>
          ))}

          <Button variant="outline" onClick={() => setForm((f) => ({ ...f, meals: [...f.meals, emptyMeal()] }))}>
            <Plus className="h-4 w-4" />
            Adicionar refeição
          </Button>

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
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={save.isPending}>
            Cancelar
          </Button>
          <Button onClick={handleSave} disabled={!canEdit || save.isPending} aria-busy={save.isPending}>
            {save.isPending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
            {save.isPending ? "Salvando…" : draft ? "Publicar plano" : "Salvar plano"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
