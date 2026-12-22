import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { AiDraftBanner } from "@/components/patient/AiDraftBanner";
import { useDisciplinePermissions } from "@/hooks/useDisciplines";
import { useEditorLibrary } from "@/hooks/useEditorLibrary";
import { useMuscleKeywords, useSuggestHistory, useSuggestionEvents } from "@/hooks/useWorkoutSuggest";
import { useSaveWorkoutPlan } from "@/hooks/usePlanMutations";
import { addClinicExercises } from "@/lib/api/exerciseLibraryEditor";
import { applyLibraryIds, freeExerciseFromText, matchTyped, pendingLibraryExercises } from "@/lib/domain/freeExercise";
import { useDiscardWorkoutPlanDraft, useSaveWorkoutPlanDraft, useWorkoutPlanDraft } from "@/hooks/useWorkoutPlanDraft";
import { emptyWorkoutMessage, nextWorkoutLetter, parseEmptyWorkout, workoutLabel } from "@/lib/domain/workoutEmpty";
import { DISCIPLINE_REASON, isDisciplineDenied, writeDeniedMessage } from "@/lib/domain/disciplines";
import { captureException } from "@/lib/observability/sentry";
import { workoutFormFromPayload, type AiPlanDraft } from "@/lib/domain/planDraft";
import {
  addExercise, duplicateExercise, exerciseFromItem, hasLibraryItem, emptyPlan, emptyWorkout, filterLibrary, inputsFromPlan, libraryIdsIn, moveExercise,
  patchExercise, payloadFromLegacyForm, planFromInputs, removeExercise, toDraftPayload, toSaveInput, toggleLibraryItem, validatePlan, workoutGroups, workoutSummary,
  type EditorExercise, type EditorItem, type EditorPlan, type EditorWorkout,
} from "@/lib/domain/workoutEditor";
import type { PatientDetail, WorkoutPlanFull } from "@/types/db";
import { alternativesFor, detectGroups, suggestExercises, withoutInWorkout } from "@/lib/domain/workoutSuggest";
import { useApproveMobility, useMobilityMap } from "@/hooks/useMobilityMap";
import { suggestMobility } from "@/lib/domain/mobilitySuggest";
import { MobilityBox } from "./MobilityBox";
import { WeekBlocksEditor } from "./WeekBlocksEditor";
import { LibraryPanel, type LibraryFilters } from "./LibraryPanel";
import { SuggestionBox } from "./SuggestionBox";
import { WorkoutPanel } from "./WorkoutPanel";

/** "09/12 14:05" em horário de Brasília. */
const stamp = (iso: string): string => {
  const p = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(new Date(iso));
  const g = (t: string) => p.find((x) => x.type === t)?.value ?? "";
  return `${g("day")}/${g("month")} ${g("hour")}:${g("minute")}`;
};

export interface WorkoutEditorProps {
  patient: PatientDetail;
  existing: WorkoutPlanFull | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** A8: rascunho da Vertexa IA em revisão (pré-preenche; só vira treino quando o profissional salva). */
  draft?: AiPlanDraft | null;
  /** Chamado depois de salvar o treino com sucesso a partir do rascunho da IA. */
  onDraftSaved?: (draft: AiPlanDraft) => void;
  /** Confirmação curta depois de salvar ("Plano salvo…" ou "Rascunho guardado…"). */
  onSaved?: (message: string) => void;
}

const NO_FILTERS: LibraryFilters = { query: "", groups: new Set(), equipment: new Set() };

export function WorkoutEditorDialog({ patient, existing, open, onOpenChange, draft, onDraftSaved, onSaved }: WorkoutEditorProps) {
  const lib = useEditorLibrary(open);
  const libReady = lib.isSuccess || lib.isError;
  const [plan, setPlanRaw] = useState<EditorPlan>(emptyPlan);
  const [active, setActive] = useState(0);
  const [filters, setFilters] = useState<LibraryFilters>(NO_FILTERS);
  const [error, setError] = useState<string | null>(null);
  const [emptyAt, setEmptyAt] = useState<{ wi: number; message: string } | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [stored, setStored] = useState<{ saved_at: string; saved_by_name: string } | null>(null);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [swaps, setSwaps] = useState<Record<string, EditorItem>>({});
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [similar, setSimilar] = useState<{ text: string; item: EditorItem } | null>(null);
  const [libBusy, setLibBusy] = useState(false);
  const openedAt = useRef(0);
  const shownSig = useRef("");
  const touched = useRef(false);
  const initialised = useRef(false);
  const storedApplied = useRef(false);
  const toastTimer = useRef<ReturnType<typeof setTimeout>>();
  const freeNameRef = useRef(new Map<string, HTMLInputElement | null>());

  const keywords = useMuscleKeywords(open);
  const record = useSuggestionEvents(patient.id);
  const save = useSaveWorkoutPlan(patient.id);
  const saveDraft = useSaveWorkoutPlanDraft(patient.id);
  const discard = useDiscardWorkoutPlanDraft(patient.id);
  const { perms, disciplines } = useDisciplinePermissions();
  const mobilityData = useMobilityMap(open);
  const approve = useApproveMobility();
  const canEdit = perms.canEditWorkout;
  const publishedFlow = existing != null && existing.is_draft !== true && !draft;
  const replacesPublished = existing != null && existing.is_draft !== true && !!draft;
  const storedQ = useWorkoutPlanDraft(patient.id, open && publishedFlow);
  const busy = save.isPending || saveDraft.isPending || discard.isPending || libBusy;

  const setPlan = useCallback((u: EditorPlan | ((p: EditorPlan) => EditorPlan)) => {
    touched.current = true;
    setEmptyAt(null);
    setPlanRaw(u);
  }, []);
  /** Fechar (Cancelar, Esc ou clique fora) com mudança não salva pede confirmação; sem mudança fecha direto. */
  const handleOpenChange = useCallback((next: boolean) => {
    if (!next && touched.current && !busy) { setConfirmLeave(true); return; }
    onOpenChange(next);
  }, [busy, onOpenChange]);
  const say = useCallback((m: string) => {
    setToast(m);
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 1600);
  }, []);
  useEffect(() => () => clearTimeout(toastTimer.current), []);

  const build = useCallback((): EditorPlan => {
    const payload = draft && draft.payload.kind === "treino" ? payloadFromLegacyForm(workoutFormFromPayload(draft.payload)) : existing ? inputsFromPlan(existing) : null;
    return payload ? planFromInputs(payload, lib.index, lib.byId) : emptyPlan();
  }, [draft, existing, lib.index, lib.byId]);

  // Abre uma vez por abertura (e só depois da biblioteca, para casar plano antigo); o plano que volta do servidor não apaga o que a pessoa já mexeu.
  useEffect(() => {
    if (!open) { initialised.current = false; storedApplied.current = false; return; }
    if (!libReady || initialised.current) return;
    initialised.current = true;
    touched.current = false;
    setPlanRaw(build());
    openedAt.current = Date.now(); shownSig.current = ""; setSwaps({});
    setActive(0); setFilters(NO_FILTERS); setError(null); setEmptyAt(null); setStored(null); setConfirmDiscard(false);
  }, [open, libReady, build]);

  // Rascunho guardado do plano publicado: abre uma vez por abertura, depois da leitura, se ainda não mexeu em nada.
  const storedData = storedQ.data;
  useEffect(() => {
    if (!open || !publishedFlow || !libReady || !initialised.current || storedApplied.current || !storedQ.isSuccess || storedQ.isFetching) return;
    storedApplied.current = true;
    if (storedData && !touched.current) {
      setPlanRaw(planFromInputs(storedData.payload, lib.index, lib.byId));
      setStored({ saved_at: storedData.saved_at, saved_by_name: storedData.saved_by_name });
    }
  }, [open, publishedFlow, libReady, storedQ.isSuccess, storedQ.isFetching, storedData, lib.index, lib.byId]);

  const w = plan.workouts[Math.min(active, plan.workouts.length - 1)];
  const wi = plan.workouts.indexOf(w);
  const inWorkout = useMemo(() => libraryIdsIn(w), [w]);
  const results = useMemo(() => filterLibrary(lib.prepared, filters), [lib.prepared, filters]);
  const detected = useMemo(() => detectGroups(w?.name ?? "", keywords), [w?.name, keywords]);
  const history = useSuggestHistory(detected, open && canEdit);
  const baseSuggestion = useMemo(() => suggestExercises(detected, lib.items, history), [detected, lib.items, history]);
  const suggestion = useMemo(() => withoutInWorkout(baseSuggestion.map((s) => (swaps[s.item.id] ? { ...s, item: swaps[s.item.id], fromHistory: false } : s)), inWorkout), [baseSuggestion, swaps, inWorkout]);
  const sig = `${w?.key}|${detected.join(",")}`;
  // 'shown': a caixa apareceu com itens (uma vez por treino e conjunto de grupos)
  useEffect(() => {
    if (!open || !canEdit || detected.length === 0 || baseSuggestion.length === 0 || shownSig.current === sig) return;
    shownSig.current = sig;
    record({ kind: "shown", n: baseSuggestion.length });
  }, [open, canEdit, detected.length, baseSuggestion.length, sig, record]);

  // Quadro #3428 (C08): as sugestões completam 2 mobilidades no treino aberto; saem só da tabela fixa, com animação.
  const mobility = useMemo(() => {
    if (!w) return [];
    const have = w.exercises.filter((e) => e.block?.kind === "mobilidade").length;
    const muscles = workoutGroups(w);
    return have >= 2 ? [] : suggestMobility(muscles.length ? muscles : detected, mobilityData, lib.items, inWorkout, 2 - have);
  }, [w, detected, mobilityData, lib.items, inWorkout]);
  const updateWorkout = (fn: (x: EditorWorkout) => EditorWorkout) => setPlan((p) => ({ ...p, workouts: p.workouts.map((x, i) => (i === wi ? fn(x) : x)) }));

  function onToggle(item: EditorItem) {
    const r = toggleLibraryItem(w, item);
    setPlan((p) => ({ ...p, workouts: p.workouts.map((x, i) => (i === wi ? r.workout : x)) }));
    say(`${r.added ? "Adicionado ao" : "Removido do"} treino ${w.letter.trim() || wi + 1}`);
  }
  function onPatchWorkout(patch: Partial<EditorWorkout>) {
    updateWorkout((x) => ({ ...x, ...patch }));
    if (patch.name !== undefined) {
      setSwaps({});
      const g = detectGroups(patch.name, keywords);
      if (g.length > 0) setFilters((f) => ({ ...f, query: "", groups: new Set(g) })); // a biblioteca ao lado filtra pelos mesmos grupos
    }
  }
  function addSuggested(items: EditorItem[], kind: "added" | "added_all") {
    const label = w.letter.trim() || String(wi + 1);
    const fresh = items.filter((i) => !hasLibraryItem(w, i.id));
    if (fresh.length === 0) return;
    updateWorkout((x) => fresh.reduce((acc, i) => addExercise(acc, exerciseFromItem(i)), x));
    say(kind === "added" ? `Adicionado ao treino ${label}` : `Sugestão adicionada ao treino ${label}`);
    if (kind === "added") record({ kind: "added", libraryId: fresh[0].id });
    else record({ kind: "added_all", n: fresh.length });
  }
  function swapSuggested(from: EditorItem, to: EditorItem) {
    setSwaps((m) => ({ ...m, [from.id]: to }));
    record({ kind: "swapped", libraryId: to.id, fromLibraryId: from.id });
  }
  /** Quadro #2705: botão "+ Adicionar ‘texto’" ou Enter na busca. Já existe igual na biblioteca → usa o da biblioteca; parecido → "Você quis dizer…?"; senão entra como digitado. */
  function onAddTyped(text: string) {
    const m = matchTyped(lib.items, text);
    if (m.kind === "exact") {
      if (hasLibraryItem(w, m.item.id)) { say(`${m.item.name} já está no treino ${w.letter.trim() || wi + 1}`); }
      else onToggle(m.item);
      setFilters((f) => ({ ...f, query: "" })); setSimilar(null);
      return;
    }
    if (m.kind === "similar") { setSimilar({ text, item: m.item }); return; }
    addTyped(text);
  }
  function addTyped(text: string) {
    const ex = freeExerciseFromText(text, keywords);
    if (!ex) return;
    updateWorkout((x) => addExercise(x, ex));
    setSimilar(null); setFilters((f) => ({ ...f, query: "" }));
    say(`Adicionado ao treino ${w.letter.trim() || wi + 1}`);
  }
  function useSimilar() {
    if (!similar) return;
    if (hasLibraryItem(w, similar.item.id)) say(`${similar.item.name} já está no treino ${w.letter.trim() || wi + 1}`); else onToggle(similar.item);
    setSimilar(null); setFilters((f) => ({ ...f, query: "" }));
  }
  function addWorkout() {
    setPlan((p) => ({ ...p, workouts: [...p.workouts, emptyWorkout(nextWorkoutLetter(p.workouts.map((x) => x.letter)))] }));
    setActive(plan.workouts.length);
  }
  function removeWorkout() {
    setPlan((p) => ({ ...p, workouts: p.workouts.filter((_, i) => i !== wi) }));
    setActive(Math.max(0, wi - 1));
  }

  function fail(err: unknown, fallback: string) {
    if (isDisciplineDenied(err)) {
      captureException(err, { source: "authz", scope: "workout" });
      setError(writeDeniedMessage(err, "workout"));
      return;
    }
    const empty = parseEmptyWorkout(err);
    if (empty) {
      const at = plan.workouts.findIndex((x) => x.name.trim() === empty.name && x.letter.trim() === empty.letter);
      const message = emptyWorkoutMessage(workoutLabel(empty.letter, empty.name));
      if (at >= 0) { setActive(at); setEmptyAt({ wi: at, message }); setError(null); } else setError(message);
      return;
    }
    setError(fallback);
  }

  function check(mode: "plan" | "draft"): boolean {
    if (!canEdit) { setError(DISCIPLINE_REASON.workout); return false; }
    const c = validatePlan(plan, mode);
    if (c.ok) return true;
    if (c.kind === "empty" && c.workoutIndex != null) { setActive(c.workoutIndex); setError(null); setEmptyAt({ wi: c.workoutIndex, message: c.message }); return false; }
    if (c.workoutIndex != null) setActive(c.workoutIndex);
    setError(c.message);
    return false;
  }

  async function handleSavePlan() {
    if (!check("plan")) return;
    setError(null);
    // Quadro #2705: os digitados com "Salvar na biblioteca da clínica" viram item da clínica ANTES de gravar o plano (uma chamada em lote, sem N+1).
    let toSave = plan;
    let libWarn = "";
    const pending = pendingLibraryExercises(plan);
    if (pending.length > 0) {
      setLibBusy(true);
      try {
        const res = await addClinicExercises(pending.map((e) => ({ name: e.name.trim(), group: e.group, equipment: e.equipment })));
        toSave = applyLibraryIds(plan, pending, res);
        setPlanRaw(toSave);
        void lib.refetch?.();
      } catch (err) {
        captureException(err, { source: "exercise-library", scope: "add-clinic" });
        libWarn = " Não foi possível guardar o exercício digitado na biblioteca da clínica; ele ficou só neste plano.";
      } finally { setLibBusy(false); }
    }
    save.mutate(toSaveInput(toSave, patient.id, patient.professionals[0]?.id ?? null), {
      onSuccess: () => {
        if (draft) onDraftSaved?.(draft);
        record({ kind: "saved", ms: Math.max(0, Date.now() - openedAt.current), n: toSave.workouts.reduce((a, x) => a + workoutSummary(x).exercises, 0) });
        onSaved?.((publishedFlow || replacesPublished ? "Plano salvo. O paciente já vê esta versão no app." : "Plano salvo como rascunho. Publique para o paciente ver.") + libWarn);
        onOpenChange(false);
      },
      onError: (err) => fail(err, "Não foi possível salvar o plano. Tente novamente."),
    });
  }
  function handleSaveDraft() {
    if (!check("draft")) return;
    setError(null);
    saveDraft.mutate(toDraftPayload(plan), {
      onSuccess: () => {
        onSaved?.("Rascunho guardado. O paciente continua vendo a versão publicada.");
        onOpenChange(false);
      },
      onError: (err) => {
        const msg = (err as { message?: string } | null)?.message ?? "";
        if (/NO_PUBLISHED_PLAN/.test(msg)) setError("Este plano ainda não está publicado: use Salvar plano.");
        else if (/DRAFT_TOO_LARGE/.test(msg)) setError("O rascunho ficou grande demais para guardar. Remova algum item e tente de novo.");
        else fail(err, "Não foi possível guardar o rascunho. Tente novamente.");
      },
    });
  }
  function handleDiscard() {
    discard.mutate(undefined, {
      onSuccess: () => { touched.current = false; setPlanRaw(build()); setStored(null); setConfirmDiscard(false); setError(null); setEmptyAt(null); },
      onError: () => setError("Não foi possível descartar o rascunho. Tente novamente."),
    });
  }

  // Ctrl+S (⌘+S) = Salvar rascunho. Sem plano publicado, o "Salvar plano" já é rascunho (o paciente não vê); na troca do publicado pela IA não salva sozinho.
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s")) return;
    e.preventDefault();
    if (busy) return;
    if (publishedFlow) handleSaveDraft();
    else if (replacesPublished) say("Use Salvar e substituir o publicado");
    else handleSavePlan();
  };

  const isDraftMode = !!draft;
  const title = draft ? "Revisar rascunho do treino" : existing ? "Editar plano de treino" : "Novo plano de treino";
  const primary = save.isPending ? "Salvando…" : draft ? (replacesPublished ? "Salvar e substituir o publicado" : "Salvar rascunho do treino") : "Salvar plano";

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="h-[min(94vh,60rem)] max-h-[94vh] w-[min(98vw,82rem)] max-w-none" onKeyDown={onKeyDown}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            {isDraftMode
              ? replacesPublished
                ? "Já existe um treino publicado: ao salvar, este rascunho passa a valer na hora no lugar dele. Revise tudo antes."
                : "Revise e ajuste. Ao salvar, o treino fica como rascunho; o paciente só vê depois de Publicar treino."
              : publishedFlow
                ? "Este plano já está publicado. Salvar rascunho guarda sem mudar o que o paciente vê; Salvar plano publica na hora."
                : "Escolha os exercícios na biblioteca ao lado, clicando. Salve como rascunho e use Publicar treino quando estiver pronto."}
          </DialogDescription>
        </DialogHeader>

        <DialogBody className="p-0 lg:overflow-hidden">
          <div className="grid min-h-0 grid-cols-[minmax(0,1fr)] lg:h-full lg:grid-cols-[21.5rem_minmax(0,1fr)]">
            <div className="min-h-0 lg:overflow-y-auto">
              <LibraryPanel
                items={lib.items} results={results} filters={filters} onFilters={(f) => { setSimilar(null); setFilters(f); }} inWorkout={inWorkout} workoutLetter={w?.letter.trim() ?? ""}
                onToggle={onToggle} onAddTyped={onAddTyped} similar={similar} onUseSimilar={useSimilar} onKeepTyped={() => similar && addTyped(similar.text)} loading={!libReady} failed={lib.isError} disabled={!canEdit}
              />
            </div>
            <div className="min-h-0 min-w-0 lg:overflow-y-auto">
              <div className="space-y-4 px-4 pt-4 lg:px-5 lg:pt-5">
                {draft ? <AiDraftBanner draft={draft} hasPublished={replacesPublished} /> : null}
                {stored ? (
                  <div data-testid="rascunho-guardado" role="status" className="min-w-0 space-y-2 rounded-lg border bg-muted/40 p-3 text-sm">
                    <p className="break-words text-foreground">Rascunho salvo em {stamp(stored.saved_at)} por {stored.saved_by_name}. O paciente ainda vê a versão publicada.</p>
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
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="wp-title">Título</Label>
                    <Input id="wp-title" autoFocus aria-invalid={Boolean(error) && !plan.title.trim()} value={plan.title} onChange={(e) => setPlan((p) => ({ ...p, title: e.target.value }))} placeholder="Ex.: Treino de emagrecimento" />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="wp-goal">Objetivo</Label>
                    <Input id="wp-goal" value={plan.goal} onChange={(e) => setPlan((p) => ({ ...p, goal: e.target.value }))} placeholder="Ex.: Déficit + preservação de massa" />
                  </div>
                </div>
              </div>
              <WorkoutPanel
                workouts={plan.workouts} active={wi} onActive={setActive}
                onPatchWorkout={onPatchWorkout}
                onAddWorkout={addWorkout} onRemoveWorkout={removeWorkout}
                onPatchExercise={(next: EditorExercise) => updateWorkout((x) => patchExercise(x, next.key, next))}
                onDuplicate={(key) => updateWorkout((x) => duplicateExercise(x, key))}
                onRemoveExercise={(key) => updateWorkout((x) => removeExercise(x, key))}
                onMove={(from, to) => updateWorkout((x) => moveExercise(x, from, to))}
                suggestion={detected.length > 0 || mobility.length > 0 ? (<>
                  {mobility.length > 0 ? (
                    <MobilityBox items={mobility} disabled={!canEdit} onAdd={(s) => { const it = lib.byId.get(s.item.id); if (it) updateWorkout((x) => addExercise(x, exerciseFromItem(it))); }}
                      onApprove={disciplines?.includes("medico") ? (m) => approve.mutate(m) : undefined} approving={approve.isPending} approveError={approve.isError} />
                  ) : null}
                  {detected.length > 0 ? <SuggestionBox
                    groups={detected} items={suggestion} allInWorkout={baseSuggestion.length > 0 && suggestion.length === 0} fromHistory={suggestion.some((x) => x.fromHistory)} disabled={!canEdit}
                    alternatives={(it) => alternativesFor(it, lib.items, { inWorkout, shown: new Set([...baseSuggestion.map((b) => b.item.id), ...Object.values(swaps).map((x) => x.id)]), history })}
                    onAdd={(it) => addSuggested([it], "added")} onAddAll={() => addSuggested(suggestion.map((x) => x.item), "added_all")} onSwap={swapSuggested}
                  /> : null}
                </>) : null}
                byId={lib.byId} emptyMessage={emptyAt?.wi === wi ? emptyAt.message : null} disabled={!canEdit}
                nameRef={(key, el) => { freeNameRef.current.set(key, el); }}
              />
              <WeekBlocksEditor blocks={plan.weekBlocks} items={lib.items} onChange={(weekBlocks) => setPlan((p) => ({ ...p, weekBlocks }))} />
              <div className="mx-4 mb-4 space-y-1.5 lg:mx-5">
                <Label htmlFor="wp-notes">Observação geral do treino</Label>
                <Textarea id="wp-notes" rows={3} maxLength={1000} value={plan.notes ?? ""} onChange={(e) => setPlan((p) => ({ ...p, notes: e.target.value }))} placeholder="Opcional. Aparece no PDF e no app do paciente." />
              </div>
              {!canEdit ? <p className="mx-4 mb-3 text-sm text-muted-foreground lg:mx-5" role="note">{DISCIPLINE_REASON.workout}</p> : null}
              {error ? <p className="mx-4 mb-3 text-sm text-destructive lg:mx-5" role="alert">{error}</p> : null}
            </div>
          </div>
          {toast ? <div role="status" data-testid="toast" className="pointer-events-none fixed bottom-24 left-1/2 z-[60] -translate-x-1/2 rounded-lg bg-foreground px-4 py-2 text-sm font-semibold text-background shadow-lg">{toast}</div> : null}
        </DialogBody>

        <DialogFooter className="items-center">
          <span className="mr-auto hidden text-xs text-muted-foreground sm:block">
            {publishedFlow ? "Plano publicado: Salvar plano atualiza o app do paciente na hora. " : ""}<kbd className="rounded border px-1">Ctrl</kbd> + <kbd className="rounded border px-1">S</kbd> salva o rascunho
          </span>
          <Button variant="outline" onClick={() => handleOpenChange(false)} disabled={busy}>Cancelar</Button>
          {publishedFlow ? (
            <Button variant="outline" onClick={handleSaveDraft} disabled={!canEdit || busy} aria-busy={saveDraft.isPending}>
              {saveDraft.isPending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
              {saveDraft.isPending ? "Guardando…" : "Salvar rascunho"}
            </Button>
          ) : null}
          <Button onClick={handleSavePlan} disabled={!canEdit || busy} aria-busy={save.isPending}>
            {save.isPending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
            {primary}
          </Button>
        </DialogFooter>
      </DialogContent>
      <AlertDialog open={confirmLeave} onOpenChange={setConfirmLeave}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Sair sem salvar?</AlertDialogTitle>
            <AlertDialogDescription>As mudanças deste plano ainda não foram salvas e serão perdidas.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Continuar editando</AlertDialogCancel>
            <AlertDialogAction onClick={() => { setConfirmLeave(false); touched.current = false; onOpenChange(false); }}>Sair sem salvar</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Dialog>
  );
}
