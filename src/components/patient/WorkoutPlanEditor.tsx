import { useEffect, useRef, useState, type SetStateAction } from "react";
import { Loader2, Plus, Trash2 } from "lucide-react";

import { ExerciseMedia } from "@/components/exercise/ExerciseMedia";
import { ExerciseNameInput } from "@/components/exercise/ExerciseNameInput";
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
import { useSaveWorkoutPlan } from "@/hooks/usePlanMutations";
import { useDiscardWorkoutPlanDraft, useSaveWorkoutPlanDraft, useWorkoutPlanDraft } from "@/hooks/useWorkoutPlanDraft";
import { useDisciplinePermissions } from "@/hooks/useDisciplines";
import { useExerciseLibrary } from "@/hooks/useExerciseLibrary";
import { findLibraryExercise } from "@/lib/domain/exerciseLibrary";
import { DISCIPLINE_REASON, isDisciplineDenied, writeDeniedMessage } from "@/lib/domain/disciplines";
import { captureException } from "@/lib/observability/sentry";
import { validateRepsInput } from "@/lib/domain/workoutDisplay";
import type { SaveWorkoutPlanInput } from "@/lib/api/planMutations";
import { BLOCK_KIND_LABEL, blockSummary, kindOf } from "@/lib/domain/trainingBlocks";
import { buildWeekBlockInputs, buildWorkoutInputs, emptyExercise, emptyWorkout, formFromDraftPayload, fromExisting, type ExerciseForm, type PlanForm, type WorkoutForm } from "@/lib/domain/workoutPlanForm";
import { emptyWorkoutMessage, namedExerciseCount, nextWorkoutLetter, parseEmptyWorkout, workoutLabel } from "@/lib/domain/workoutEmpty";
import { cn } from "@/lib/utils";
import { AiDraftBanner } from "./AiDraftBanner";
import { workoutFormFromPayload, type AiPlanDraft } from "@/lib/domain/planDraft";
import type { PatientDetail, WorkoutPlanFull } from "@/types/db";

/** "09/12 14:05" em horário de Brasília. */
const draftStamp = (iso: string): string => {
  const p = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(new Date(iso));
  const g = (t: string) => p.find((x) => x.type === t)?.value ?? "";
  return `${g("day")}/${g("month")} ${g("hour")}:${g("minute")}`;
};

interface Props {
  patient: PatientDetail;
  existing: WorkoutPlanFull | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** A8: rascunho da Vertexa IA em revisão (pré-preenche o formulário; só vira treino quando o profissional salva). */
  draft?: AiPlanDraft | null;
  /** Chamado depois de salvar o treino com sucesso a partir do rascunho. */
  onDraftSaved?: (draft: AiPlanDraft) => void;
  /** Confirmação curta depois de salvar ("Plano salvo…" ou "Rascunho guardado…"). */
  onSaved?: (message: string) => void;
}

const initialForm = (existing: WorkoutPlanFull | null, draft: AiPlanDraft | null | undefined): PlanForm =>
  draft && draft.payload.kind === "treino" ? workoutFormFromPayload(draft.payload) : fromExisting(existing);

export function WorkoutPlanEditor({ patient, existing, open, onOpenChange, draft, onDraftSaved, onSaved }: Props) {
  const [form, setFormRaw] = useState<PlanForm>(() => initialForm(existing, draft));
  const [error, setError] = useState<string | null>(null);
  /** Treino com nome e sem exercício com nome: qual é e o que dizer (o cartão fica marcado). */
  const [emptyError, setEmptyError] = useState<{ wi: number; message: string } | null>(null);
  const [stored, setStored] = useState<{ saved_at: string; saved_by_name: string } | null>(null);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const touched = useRef(false);
  const applied = useRef(false);
  const cardRefs = useRef<(HTMLDivElement | null)[]>([]);
  const save = useSaveWorkoutPlan(patient.id);
  const saveDraft = useSaveWorkoutPlanDraft(patient.id);
  const discard = useDiscardWorkoutPlanDraft(patient.id);
  const { perms } = useDisciplinePermissions();
  const canEdit = perms.canEditWorkout;
  const library = useExerciseLibrary();
  /** Plano que o paciente já vê (e não é rascunho da IA): ganha "Salvar rascunho" e o rascunho guardado. */
  const publishedFlow = existing != null && existing.is_draft !== true && !draft;
  const storedQ = useWorkoutPlanDraft(patient.id, open && publishedFlow);
  const busy = save.isPending || saveDraft.isPending || discard.isPending;

  const setForm = (u: SetStateAction<PlanForm>) => {
    touched.current = true;
    setEmptyError(null);
    setFormRaw(u);
  };

  useEffect(() => {
    if (open) {
      touched.current = false;
      applied.current = false;
      setFormRaw(initialForm(existing, draft));
      setError(null);
      setEmptyError(null);
      setStored(null);
      setConfirmDiscard(false);
    }
  }, [open, existing, draft]);

  // Abre o rascunho guardado uma vez por abertura, depois que a leitura terminou (e só se ainda não digitou nada).
  const storedData = storedQ.data;
  useEffect(() => {
    if (!open || !publishedFlow || applied.current || !storedQ.isSuccess || storedQ.isFetching) return;
    applied.current = true;
    if (storedData && !touched.current) {
      setFormRaw(formFromDraftPayload(storedData.payload));
      setStored({ saved_at: storedData.saved_at, saved_by_name: storedData.saved_by_name });
    }
  }, [open, publishedFlow, storedQ.isSuccess, storedQ.isFetching, storedData]);

  function patchWorkout(i: number, patch: Partial<WorkoutForm>) {
    setForm((f) => ({ ...f, workouts: f.workouts.map((w, idx) => (idx === i ? { ...w, ...patch } : w)) }));
  }
  function patchExercise(wi: number, ei: number, patch: Partial<ExerciseForm>) {
    setForm((f) => ({
      ...f,
      workouts: f.workouts.map((w, idx) =>
        idx === wi
          ? { ...w, exercises: w.exercises.map((e, j) => (j === ei ? { ...e, ...patch } : e)) }
          : w,
      ),
    }));
  }

  function showEmpty(wi: number) {
    const w = form.workouts[wi];
    setError(null);
    setEmptyError({ wi, message: emptyWorkoutMessage(workoutLabel(w?.letter?.trim() || String.fromCharCode(65 + wi), w?.name)) });
  }

  // Depois que o alerta aparece no cartão: leva o alerta (não só o cartão) para o meio da área visível, também no celular,
  // e põe o cursor no primeiro exercício sem rolar de novo.
  useEffect(() => {
    if (!emptyError) return;
    const el = cardRefs.current[emptyError.wi];
    const alert = el?.querySelector<HTMLElement>('[role="alert"]') ?? el;
    alert?.scrollIntoView?.({ behavior: "auto", block: "center" });
    el?.querySelector<HTMLInputElement>('input[aria-label="Nome do exercício"]')?.focus({ preventScroll: true });
  }, [emptyError]);

  /** Erro do servidor → mensagem amigável; EMPTY_WORKOUT marca o mesmo cartão. */
  function failWith(err: unknown, fallback: string) {
    if (isDisciplineDenied(err)) {
      captureException(err, { source: "authz", scope: "workout" });
      setError(writeDeniedMessage(err, "workout"));
      return;
    }
    const empty = parseEmptyWorkout(err);
    if (empty) {
      const wi = form.workouts.findIndex((w) => w.name.trim() === empty.name && w.letter.trim() === empty.letter);
      if (wi >= 0) showEmpty(wi);
      else setError(emptyWorkoutMessage(workoutLabel(empty.letter, empty.name)));
      return;
    }
    setError(fallback);
  }

  const muscleFallback = (name: string) => findLibraryExercise(library.index, name)?.muscleGroups ?? [];

  function handleSave() {
    if (!canEdit) {
      setError(DISCIPLINE_REASON.workout);
      return;
    }
    if (!form.title.trim()) {
      setError("Dê um título ao plano.");
      return;
    }
    const workouts = form.workouts.filter((w) => w.name.trim());
    if (workouts.length === 0) {
      setError("Adicione ao menos um treino com nome.");
      return;
    }
    // Quadro #2693: treino com nome e nenhum exercício com nome não é salvo (o paciente veria um treino vazio)
    const emptyAt = form.workouts.findIndex((w) => w.name.trim() && namedExerciseCount(w.exercises) === 0);
    if (emptyAt >= 0) {
      showEmpty(emptyAt);
      return;
    }
    const badReps = workouts.flatMap((w) => w.exercises).filter((e) => e.name.trim()).find((e) => validateRepsInput(e.reps) !== null);
    if (badReps) {
      setError(`${badReps.name.trim()}: repetições devem ser um número inteiro maior que zero.`);
      return;
    }
    const input: SaveWorkoutPlanInput = {
      patientId: patient.id,
      professionalId: patient.professionals[0]?.id ?? null,
      title: form.title.trim(),
      goal: form.goal.trim() || null,
      workouts: buildWorkoutInputs(form.workouts, muscleFallback),
      weekBlocks: buildWeekBlockInputs(form.weekBlocks),
    };
    setError(null);
    save.mutate(input, {
      onSuccess: () => {
        if (draft) onDraftSaved?.(draft);
        onSaved?.("Plano salvo. O paciente já vê esta versão no app.");
        onOpenChange(false);
      },
      onError: (err) => failWith(err, "Não foi possível salvar o plano. Tente novamente."),
    });
  }

  /** Guarda a edição sem publicar. Aceita treino vazio; ignora linha de exercício sem nome; exige só o título. */
  function handleSaveDraft() {
    if (!canEdit) {
      setError(DISCIPLINE_REASON.workout);
      return;
    }
    if (!form.title.trim()) {
      setError("Dê um título ao plano.");
      return;
    }
    setError(null);
    saveDraft.mutate(
      { title: form.title.trim(), goal: form.goal.trim() || null, workouts: buildWorkoutInputs(form.workouts, muscleFallback), weekBlocks: buildWeekBlockInputs(form.weekBlocks) },
      {
        onSuccess: () => {
          onSaved?.("Rascunho guardado. O paciente continua vendo a versão publicada.");
          onOpenChange(false);
        },
        onError: (err) => {
          const msg = (err as { message?: string } | null)?.message ?? "";
          if (/NO_PUBLISHED_PLAN/.test(msg)) setError("Este plano ainda não está publicado: use Salvar plano.");
          else if (/DRAFT_TOO_LARGE/.test(msg)) setError("O rascunho ficou grande demais para guardar. Remova algum item e tente de novo.");
          else failWith(err, "Não foi possível guardar o rascunho. Tente novamente.");
        },
      },
    );
  }

  function handleDiscard() {
    discard.mutate(undefined, {
      onSuccess: () => {
        touched.current = false;
        setFormRaw(fromExisting(existing));
        setEmptyError(null);
        setStored(null);
        setConfirmDiscard(false);
        setError(null);
      },
      onError: () => setError("Não foi possível descartar o rascunho. Tente novamente."),
    });
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{draft ? "Revisar rascunho do treino" : existing ? "Editar plano de treino" : "Novo plano de treino"}</DialogTitle>
          <DialogDescription>
            {draft
              ? existing && existing.is_draft !== true
                ? "Já existe um treino publicado: ao salvar, este rascunho passa a valer na hora no lugar dele. Revise tudo antes."
                : "Revise e ajuste. Ao salvar, o treino fica como rascunho; o paciente só vê depois de Publicar treino."
              : existing && existing.is_draft !== true
              ? "Este plano já está publicado. Salvar rascunho guarda sem mudar o que o paciente vê; Salvar plano publica na hora."
              : "Salve como rascunho e use Publicar treino quando estiver pronto. Escolha o exercício pela lista da Biblioteca para o paciente ver a animação."}
          </DialogDescription>
        </DialogHeader>

        <DialogBody className="space-y-5">
          {draft ? <AiDraftBanner draft={draft} hasPublished={existing != null && existing.is_draft !== true} /> : null}
          {stored ? (
            <div data-testid="rascunho-guardado" role="status" className="min-w-0 space-y-2 rounded-lg border bg-muted/40 p-3 text-sm">
              <p className="break-words text-foreground">
                Rascunho salvo em {draftStamp(stored.saved_at)} por {stored.saved_by_name}. O paciente ainda vê a versão publicada.
              </p>
              {confirmDiscard ? (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-muted-foreground">Descartar o rascunho e voltar ao plano publicado?</span>
                  <Button size="sm" variant="destructive" onClick={handleDiscard} disabled={busy}>Sim, descartar</Button>
                  <Button size="sm" variant="outline" onClick={() => setConfirmDiscard(false)} disabled={busy}>Manter rascunho</Button>
                </div>
              ) : (
                <Button size="sm" variant="outline" onClick={() => setConfirmDiscard(true)} disabled={busy || !canEdit}>Descartar rascunho</Button>
              )}
            </div>
          ) : null}
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="wp-title">Título</Label>
              <Input
                id="wp-title"
                autoFocus
                aria-invalid={Boolean(error) && !form.title.trim()}
                value={form.title}
                onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
                placeholder="Ex.: Treino de emagrecimento"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="wp-goal">Objetivo</Label>
              <Input
                id="wp-goal"
                value={form.goal}
                onChange={(e) => setForm((f) => ({ ...f, goal: e.target.value }))}
                placeholder="Ex.: Déficit + preservação de massa"
              />
            </div>
          </div>

          {form.workouts.map((w, wi) => (
            <div
              key={wi}
              ref={(el) => { cardRefs.current[wi] = el; }}
              data-testid="cartao-treino"
              aria-invalid={emptyError?.wi === wi ? true : undefined}
              className={cn("space-y-3 rounded-lg border p-4", emptyError?.wi === wi && "border-destructive ring-1 ring-destructive")}
            >
              {emptyError?.wi === wi ? (
                <p className="text-sm font-medium text-destructive" role="alert">
                  {emptyError.message}
                </p>
              ) : null}
              <div className="flex items-center gap-2">
                <Input
                  className="w-14"
                  value={w.letter}
                  onChange={(e) => patchWorkout(wi, { letter: e.target.value })}
                  placeholder="A"
                  aria-label="Letra do treino"
                />
                <Input
                  value={w.name}
                  onChange={(e) => patchWorkout(wi, { name: e.target.value })}
                  placeholder="Nome do treino (ex.: Costas e Bíceps)"
                  aria-label="Nome do treino"
                />
                <Button
                  variant="ghost"
                  size="icon"
                  className="shrink-0 text-muted-foreground hover:text-destructive"
                  aria-label="Remover treino"
                  disabled={form.workouts.length === 1}
                  onClick={() =>
                    setForm((f) => ({ ...f, workouts: f.workouts.filter((_, idx) => idx !== wi) }))
                  }
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                <Input
                  value={w.muscle}
                  onChange={(e) => patchWorkout(wi, { muscle: e.target.value })}
                  placeholder="Grupo principal (ex.: Costas)"
                  aria-label="Grupo muscular principal"
                />
                <Input
                  type="number"
                  value={w.minutes}
                  onChange={(e) => patchWorkout(wi, { minutes: e.target.value })}
                  placeholder="Duração (min)"
                  aria-label="Duração estimada"
                />
              </div>

              <div className="space-y-2">
                {w.exercises.map((ex, ei) => {
                  const match = findLibraryExercise(library.index, ex.name);
                  return (
                  <div key={ei} className="grid grid-cols-[1fr_auto] gap-2">
                    <div className="grid gap-2 sm:grid-cols-[minmax(0,3fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)]">
                      <div className="flex min-w-0 items-center gap-2">
                        {match ? (
                          <ExerciseMedia
                            item={match}
                            zoom
                            className="h-10 w-10 shrink-0 rounded-md"
                          />
                        ) : (
                          <span
                            className="h-10 w-10 shrink-0 rounded-md border border-dashed border-border"
                            title="Sem animação: o nome não está na Biblioteca"
                            aria-hidden
                          />
                        )}
                        {ex.block ? (
                          <span className="shrink-0 rounded bg-primary/10 px-1.5 py-0.5 text-xs font-medium text-primary-ink" title={blockSummary({ ...ex.block, sets: ex.sets ? Number(ex.sets) : null, reps: ex.reps ? Number(ex.reps) : null })}>
                            {BLOCK_KIND_LABEL[kindOf(ex.block)]}
                          </span>
                        ) : null}
                        <ExerciseNameInput
                          value={ex.name}
                          items={library.items}
                          onChange={(name) => patchExercise(wi, ei, { name })}
                          onPick={(item) =>
                            patchExercise(wi, ei, { name: item.name, muscleGroups: item.muscleGroups.join(", ") })
                          }
                        />
                      </div>
                      <Input
                        type="number"
                        value={ex.sets}
                        onChange={(e) => patchExercise(wi, ei, { sets: e.target.value })}
                        placeholder="Séries"
                        aria-label="Séries"
                      />
                      <Input
                        type="number"
                        min={1}
                        step={1}
                        value={ex.reps}
                        onChange={(e) => patchExercise(wi, ei, { reps: e.target.value })}
                        placeholder="Reps"
                        aria-label="Repetições"
                      />
                      <Input
                        type="number"
                        value={ex.load}
                        onChange={(e) => patchExercise(wi, ei, { load: e.target.value })}
                        placeholder="Carga"
                        aria-label="Carga (kg)"
                      />
                      <div className="grid gap-2 sm:col-span-4 sm:grid-cols-[minmax(0,1fr)_7rem]">
                        <Input
                          value={ex.notes}
                          maxLength={500}
                          onChange={(e) => patchExercise(wi, ei, { notes: e.target.value })}
                          placeholder="Instrução para o paciente (opcional)"
                          aria-label="Instrução do exercício"
                        />
                        <Input
                          type="number"
                          min={0}
                          max={1800}
                          value={ex.rest}
                          onChange={(e) => patchExercise(wi, ei, { rest: e.target.value })}
                          placeholder="Intervalo (s)"
                          aria-label="Intervalo em segundos"
                        />
                      </div>
                    </div>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="text-muted-foreground hover:text-destructive"
                      aria-label="Remover exercício"
                      onClick={() =>
                        patchWorkout(wi, { exercises: w.exercises.filter((_, j) => j !== ei) })
                      }
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                  );
                })}
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => patchWorkout(wi, { exercises: [...w.exercises, emptyExercise()] })}
                >
                  <Plus className="h-4 w-4" />
                  Exercício
                </Button>
              </div>
            </div>
          ))}

          <Button
            variant="outline"
            onClick={() => setForm((f) => ({ ...f, workouts: [...f.workouts, { ...emptyWorkout(), letter: nextWorkoutLetter(f.workouts.map((w) => w.letter)) }] }))}
          >
            <Plus className="h-4 w-4" />
            Adicionar treino
          </Button>

          {!canEdit ? (
            <p className="text-sm text-muted-foreground" role="note">
              {DISCIPLINE_REASON.workout}
            </p>
          ) : null}
          {error ? (
            <p className="text-sm text-destructive" role="alert">
              {error}
            </p>
          ) : null}
        </DialogBody>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>
            Cancelar
          </Button>
          {publishedFlow ? (
            <Button variant="outline" onClick={handleSaveDraft} disabled={!canEdit || busy} aria-busy={saveDraft.isPending}>
              {saveDraft.isPending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
              {saveDraft.isPending ? "Guardando…" : "Salvar rascunho"}
            </Button>
          ) : null}
          <Button onClick={handleSave} disabled={!canEdit || busy} aria-busy={save.isPending}>
            {save.isPending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
            {save.isPending ? "Salvando…" : draft ? (existing && existing.is_draft !== true ? "Salvar e substituir o publicado" : "Salvar rascunho do treino") : "Salvar plano"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
