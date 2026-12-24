// Editor do plano alimentar compartilhável (Quadro #3181): edição à esquerda, prévia ao vivo à direita (no celular, abas Editar/Prévia).
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, Loader2, MessageCircle, Plus, RotateCcw, Save } from "lucide-react";
import { useDeferredValue, useEffect, useMemo, useRef, useState, type MutableRefObject } from "react";

import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useCurrentProfessional, useCurrentProfessionalName } from "@/hooks/useCurrentProfessional";
import { usePdocProfile } from "@/hooks/usePatientDocs";
import { useDeleteGuidanceModel, useFoodCatalog, useGuidanceModels, useMarkMealShareExported, useMealOptionItems, useSaveGuidanceModel, useSaveMealShareDraft, useMealShareDraft } from "@/hooks/useMealShare";
import { baseMeals, sourceKey, withBase, withOrigins } from "@/lib/domain/mealShare/draftBase";
import { runChecks } from "@/lib/domain/mealShare/checks";
import { preparePlan } from "@/lib/domain/mealShare/validatePlan";
import { addMeal, moveMeal, removeMeal, updateFooter, updatePlanFields } from "@/lib/domain/mealShare/editPlan";
import { buildInitialPlan, type InitialResult } from "@/lib/domain/mealShare/initialPlan";
import { matchSavedMeals } from "@/lib/domain/mealShare/savedKcal";
import type { SourceMeal } from "@/lib/domain/mealShare/splitPlan";
import type { Food, SharePlan } from "@/lib/domain/mealShare/types";
import { buildView } from "@/lib/domain/mealShare/view";
import { downloadPdf, mealShareFileName, shareOnWhatsapp } from "@/lib/mealShare/shareFile";
import { loadContext } from "@/lib/pdf/generatePlanPdf";
import { getNutritionPlan } from "@/lib/api/plans";
import { qk } from "@/lib/queryKeys";
import { cn } from "@/lib/utils";
import type { NutritionPlanFull, PatientDetail } from "@/types/db";
import { ChecksPanel } from "./ChecksPanel";
import { decimalText, Field, parseDecimal, TextInput } from "./fields";
import { GuidanceSection } from "./GuidanceSection";
import { LabelFoodDialog } from "./LabelFoodDialog";
import { MealCard } from "./MealCard";
import { PlanPreview } from "./PlanPreview";

export interface MealShareDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  patient: PatientDetail;
  plan: NutritionPlanFull;
}

function isSharePlan(x: unknown): x is SharePlan {
  const p = x as Partial<SharePlan> | null;
  return Boolean(p && p.versao === 1 && Array.isArray(p.refeicoes) && Array.isArray(p.orientacoes) && p.rodape);
}

export function MealShareDialog({ open, onOpenChange, patient, plan }: MealShareDialogProps) {
  // Fechar (X, Esc ou fora) com alterações não salvas pede confirmação.
  const guard = useRef<() => boolean>(() => true);
  return (
    <Dialog open={open} onOpenChange={(o) => (o || guard.current()) && onOpenChange(o)}>
      <DialogContent className="left-0 top-0 h-[100dvh] max-h-none w-screen max-w-none translate-x-0 translate-y-0 gap-0 rounded-none border-0 sm:left-[2vw] sm:top-[2vh] sm:h-[96vh] sm:w-[96vw] sm:rounded-lg sm:border">
        {open ? <FreshPlan patient={patient} plan={plan} guard={guard} /> : null}
      </DialogContent>
    </Dialog>
  );
}

/**
 * Busca o plano gravado antes de montar o PDF. Logo depois de salvar, a tela ainda tem por um instante o plano anterior:
 * o PDF saía com a comida antiga e com o total novo (achado D303).
 */
function FreshPlan({ patient, plan, guard }: { patient: PatientDetail; plan: NutritionPlanFull; guard: MutableRefObject<() => boolean> }) {
  const qc = useQueryClient();
  const [state, setState] = useState<NutritionPlanFull | "loading" | "error">("loading");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let alive = true;
    setState("loading");
    Promise.all([
      qc.fetchQuery({ queryKey: qk.nutritionPlan(patient.id), queryFn: () => getNutritionPlan(patient.id), staleTime: 0 }),
      qc.invalidateQueries({ queryKey: ["mealShare", "optionItems"], refetchType: "none" }),
    ]).then(([fresh]) => alive && setState(fresh ?? plan), () => alive && setState("error"));
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [patient.id, attempt]);
  if (typeof state === "object") return <MealShareEditor patient={patient} source={state} guard={guard} />;
  return (
    <>
      <DialogHeader className="pr-14">
        <DialogTitle>Gerar PDF para o paciente</DialogTitle>
        <DialogDescription>Revise o que o app separou do plano ativo, edite e exporte o PDF de celular.</DialogDescription>
      </DialogHeader>
      <DialogBody>
        {state === "error" ? (
          <div role="alert" className="space-y-2 text-sm">
            <p className="text-destructive">Não foi possível carregar o plano atual.</p>
            <Button type="button" variant="outline" onClick={() => setAttempt((n) => n + 1)}>Tentar de novo</Button>
          </div>
        ) : <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Buscando o plano atual…</p>}
      </DialogBody>
    </>
  );
}

function MealShareEditor({ patient, source, guard }: { patient: PatientDetail; source: NutritionPlanFull; guard: MutableRefObject<() => boolean> }) {
  const patientName = patient.profile?.full_name ?? "Paciente";
  const { data: professional } = useCurrentProfessional();
  const { data: myName } = useCurrentProfessionalName();
  const { data: pdocProfile } = usePdocProfile();
  const registry = pdocProfile?.registry_number ?? "";
  const foodsQ = useFoodCatalog();
  const draftQ = useMealShareDraft(patient.id);
  const mealIds = useMemo(() => source.meals.map((m) => m.id), [source.meals]);
  const itemsQ = useMealOptionItems(mealIds);
  const modelsQ = useGuidanceModels();
  const saveDraft = useSaveMealShareDraft(patient.id);
  const markExported = useMarkMealShareExported(patient.id);
  const saveModel = useSaveGuidanceModel(professional?.clinicId);
  const deleteModel = useDeleteGuidanceModel();

  const foods: Food[] = useMemo(() => foodsQ.data ?? [], [foodsQ.data]);
  const [extraFoods, setExtraFoods] = useState<Food[]>([]);
  const allFoods = useMemo(() => [...foods, ...extraFoods.filter((e) => !foods.some((f) => f.id === e.id))], [foods, extraFoods]);
  const index = useMemo(() => new Map(allFoods.map((f) => [f.id, f])), [allFoods]);

  const [plan, setPlan] = useState<SharePlan | null>(null);
  const [initial, setInitial] = useState<InitialResult["stats"] | null>(null);
  const [savedJson, setSavedJson] = useState("");
  const [oldDraft, setOldDraft] = useState<SharePlan | null>(null);
  const [tab, setTab] = useState<"editar" | "previa">("editar");
  const [phone, setPhone] = useState("");
  const [busy, setBusy] = useState<null | "save" | "download" | "whatsapp">(null);
  const [message, setMessage] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [label, setLabel] = useState<{ name: string; onCreated: (f: Food) => void } | null>(null);

  // itens estruturados (meal_option_items) têm prioridade sobre o texto; sem eles (ou sem leitura), o parser lê o texto do item
  const sourceMeals = (): SourceMeal[] => source.meals.map((m) => ({ ...m, structured: itemsQ.data?.[m.id] ?? null }));
  const fromActive = (): InitialResult => {
    const r = buildInitialPlan(sourceMeals(), allFoods, { patientName, professionalName: myName ?? "", registro: registry });
    // observação do plano (Quadro #3428, C07) entra como orientação
    const notes = source.notes?.trim();
    const built: SharePlan = notes ? { ...r.plan, orientacoes: [{ id: "observacoes-do-plano", emoji: "📝", titulo: "Observações", texto: notes, ordem: 0, refeicao_id: null }] } : r.plan;
    return { ...r, plan: withBase(built, sourceMeals(), notes, index) };
  };

  const currentKey = () => sourceKey(sourceMeals(), source.notes);
  const outdated = plan != null && plan.base?.chave !== currentKey();

  // Primeira montagem: rascunho salvo (se houver) ou separação do plano ativo.
  const started = useRef(false);
  useEffect(() => {
    if (started.current || !foodsQ.isSuccess || !draftQ.isSuccess || !(itemsQ.isSuccess || itemsQ.isError)) return;
    // rascunho ou itens em releitura: o que está guardado pode ser de antes da última gravação
    if (draftQ.isFetching || itemsQ.isFetching) return;
    started.current = true;
    const d = draftQ.data;
    // rascunho de outra versão do plano não abre sozinho: sairia com comida que o plano já não tem (achados D301 e D304)
    const old = d != null && isSharePlan(d.data) && d.data.base?.chave !== currentKey();
    if (d && isSharePlan(d.data) && !old) {
      const saved = withOrigins(d.data, index);
      setPlan(saved);
      setSavedJson(JSON.stringify(saved));
    } else {
      if (d && old) setOldDraft(withOrigins(d.data, index));
      const r = fromActive();
      setPlan(r.plan);
      setInitial(r.stats);
      // a separação inicial é o ponto de partida: só vira "alteração não salva" o que o profissional mudar depois
      setSavedJson(JSON.stringify(r.plan));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [foodsQ.isSuccess, draftQ.isSuccess, draftQ.isFetching, itemsQ.isSuccess, itemsQ.isError, itemsQ.isFetching]);

  // Rodapé: completa nome e registro do profissional quando chegam depois e o campo está vazio.
  // Isso é normalização do estado inicial: se o plano ainda estava igual ao salvo/inicial, o ponto de comparação acompanha.
  useEffect(() => {
    if (!plan) return;
    let next = plan;
    if (!next.rodape.profissional_nome && myName) next = updateFooter(next, { profissional_nome: myName });
    if (!next.rodape.registro && registry) next = updateFooter(next, { registro: registry });
    if (next !== plan) {
      const clean = JSON.stringify(plan) === savedJson;
      setPlan(next);
      if (clean) setSavedJson(JSON.stringify(next));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [registry, myName, plan === null]);

  const ctxQ = useQuery({ queryKey: ["mealShare", "pdfContext"], queryFn: () => loadContext({ patientName, professionalName: myName ?? null }), staleTime: 60_000 });
  const clinicName = ctxQ.data?.clinicName ?? "Clínica";
  const logoUri = ctxQ.data?.brand.logoUri ?? null;
  const color = ctxQ.data?.brand.color ?? null;

  const deferred = useDeferredValue(plan);
  const view = useMemo(() => (deferred ? buildView(deferred, index, baseMeals(deferred)) : null), [deferred, index]);
  const checks = useMemo(() => (plan ? runChecks(plan, index, baseMeals(plan)) : []), [plan, index]);
  const matched = useMemo(() => matchSavedMeals(plan?.refeicoes ?? [], plan ? baseMeals(plan) : []), [plan]);
  const dirty = plan != null && JSON.stringify(plan) !== savedJson;

  const update = (fn: (p: SharePlan) => SharePlan) => setPlan((p) => (p ? fn(p) : p));

  /** Descarta cards vazios e valida como o banco; com dado inválido mostra o motivo e devolve nulo. */
  const readyPlan = (): SharePlan | null => {
    if (!plan) return null;
    const r = preparePlan(plan);
    if (r.plan !== plan) setPlan(r.plan);
    if (!r.ok) {
      setMessage({ kind: "error", text: r.reason });
      return null;
    }
    return r.plan;
  };

  const persist = async (quiet = false, ready: SharePlan | null = readyPlan()): Promise<boolean> => {
    if (!ready) return false;
    try {
      await saveDraft.mutateAsync(ready);
      setSavedJson(JSON.stringify(ready));
      return true;
    } catch {
      if (!quiet) setMessage({ kind: "error", text: "Não foi possível salvar o rascunho. Tente de novo." });
      return false;
    }
  };

  const onSaveDraft = async () => {
    setBusy("save");
    setMessage(null);
    if (await persist()) setMessage({ kind: "ok", text: "Rascunho salvo." });
    setBusy(null);
  };

  const exportPdf = async (kind: "download" | "whatsapp") => {
    setMessage(null);
    const plan = readyPlan();
    if (!plan) return;
    setBusy(kind);
    try {
      const { buildMealSharePdf } = await import("@/lib/pdf/mealShare/generateMealSharePdf");
      const blob = await buildMealSharePdf({ plan, foods: allFoods, patientName: plan.paciente_nome || patientName, professionalName: myName ?? null, savedMeals: baseMeals(plan) });
      const fileName = mealShareFileName(plan.paciente_nome || patientName);
      const res = kind === "download" ? downloadPdf(blob, fileName) : await shareOnWhatsapp(blob, fileName, { patientName: plan.paciente_nome || patientName, phone: phone || null });
      if ("cancelled" in res && res.cancelled) {
        setMessage({ kind: "ok", text: "Compartilhamento cancelado." });
      } else if ("channel" in res) {
        // registra o envio no rascunho (não entrega nada ao app do paciente); se o rascunho não salvar, o PDF já saiu e o aviso diz isso
        const saved = await persist(true, plan);
        if (saved) await markExported.mutateAsync(res.channel).catch(() => undefined);
        const done = kind === "download" ? "PDF baixado." : res.via === "share" ? "PDF enviado para o compartilhamento do aparelho." : "PDF baixado e WhatsApp aberto. Anexe o arquivo à conversa.";
        setMessage(saved ? { kind: "ok", text: done } : { kind: "error", text: `PDF gerado, mas o rascunho não foi salvo. ${done} Use "Salvar rascunho" para tentar de novo.` });
      }
    } catch {
      setMessage({ kind: "error", text: "Não foi possível gerar o PDF. Tente de novo." });
    }
    setBusy(null);
  };

  const redo = () => {
    if (!window.confirm("Refazer a separação a partir do plano alimentar ativo? As edições feitas aqui serão perdidas.")) return;
    const r = fromActive();
    setPlan(r.plan);
    setInitial(r.stats);
    setOldDraft(null);
  };

  guard.current = () => !dirty || window.confirm("Há alterações não salvas. Fechar mesmo assim?");

  const loading = !plan;
  const failed = foodsQ.isError || draftQ.isError;

  return (
    <>
      <DialogHeader className="pr-14">
        <DialogTitle>Gerar PDF para o paciente</DialogTitle>
        <DialogDescription>Revise o que o app separou do plano ativo, edite e exporte o PDF de celular.</DialogDescription>
        <div className="mt-3 grid grid-cols-2 gap-1 rounded-md bg-muted p-1 lg:hidden" role="tablist" aria-label="Editar ou ver a prévia">
          {(["editar", "previa"] as const).map((t) => (
            <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => setTab(t)} className={cn("h-9 rounded text-sm font-medium", tab === t ? "bg-background shadow-sm" : "text-muted-foreground")}>
              {t === "editar" ? "Editar" : "Prévia"}
            </button>
          ))}
        </div>
      </DialogHeader>

      <DialogBody className="min-h-0 overflow-hidden p-0">
        {failed ? (
          <p role="alert" className="p-6 text-sm text-destructive">
            Não foi possível carregar a base de alimentos. Feche e tente de novo.
          </p>
        ) : loading || !view ? (
          <div className="flex items-center gap-2 p-6 text-sm text-muted-foreground" role="status">
            <Loader2 className="h-4 w-4 animate-spin" />
            Lendo o plano alimentar...
          </div>
        ) : (
          <div className="grid h-full min-h-0 lg:grid-cols-[minmax(0,1fr)_26rem]">
            <div className={cn("min-h-0 space-y-4 overflow-y-auto px-3 py-4 sm:px-6", tab === "editar" ? "block" : "hidden lg:block")} data-testid="share-editor">
              {initial ? (
                <p role="status" className="rounded-md bg-muted px-3 py-2 text-sm" data-testid="share-import-summary">
                  Montado a partir do plano ativo: {initial.items} {initial.items === 1 ? "alimento" : "alimentos"}, {initial.linked} ligados à base, {initial.suggested} a confirmar e {initial.free} sem cadastro.
                </p>
              ) : null}
              {oldDraft ? (
                <div role="status" className="space-y-2 rounded-md border px-3 py-2 text-sm" data-testid="share-old-draft">
                  <p>{oldDraft.base ? "O plano mudou depois do último rascunho deste PDF. Montei de novo com o plano atual." : "O último rascunho deste PDF pode ser de antes da última mudança do plano. Montei de novo com o plano atual."}</p>
                  <Button type="button" variant="outline" className="h-auto min-h-10 whitespace-normal" onClick={() => { setPlan(oldDraft); setInitial(null); setOldDraft(null); }}>Usar o rascunho anterior</Button>
                </div>
              ) : null}
              {outdated ? (
                <p role="status" className="rounded-md border px-3 py-2 text-sm" data-testid="share-outdated">
                  Você está usando um rascunho anterior: alimentos e calorias podem ser diferentes do plano atual. Para voltar ao plano atual, use Refazer a partir do plano ativo.
                </p>
              ) : null}
              <ChecksPanel checks={checks} />

              <section className="space-y-3" aria-label="Capa">
                <h3 className="text-base font-semibold">Capa</h3>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Nome do paciente">
                    <TextInput value={plan.paciente_nome} maxLength={120} onChange={(e) => update((p) => updatePlanFields(p, { paciente_nome: e.target.value }))} />
                  </Field>
                  <Field label="Saudação">
                    <TextInput value={plan.saudacao} maxLength={300} onChange={(e) => update((p) => updatePlanFields(p, { saudacao: e.target.value }))} />
                  </Field>
                  <Field label="Faixa de kcal: de">
                    <TextInput inputMode="numeric" value={decimalText(plan.faixa_kcal_min)} onChange={(e) => update((p) => updatePlanFields(p, { faixa_kcal_min: parseDecimal(e.target.value) }))} />
                  </Field>
                  <Field label="Faixa de kcal: até">
                    <TextInput inputMode="numeric" value={decimalText(plan.faixa_kcal_max)} onChange={(e) => update((p) => updatePlanFields(p, { faixa_kcal_max: parseDecimal(e.target.value) }))} />
                  </Field>
                </div>
                <p className="text-sm text-muted-foreground" data-testid="share-day-total">
                  {view.kcalDia ? `Soma do dia com ${view.todasA ? "as opções A" : "a primeira opção de cada refeição"}: ${view.kcalDia} kcal${view.kcalNota ? ` (${view.kcalNota})` : ""}.` : "Sem valores calculados ainda."}
                </p>
              </section>

              <section className="space-y-3" aria-label="Refeições">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-base font-semibold">Refeições</h3>
                  <Button type="button" variant="ghost" size="sm" onClick={redo}>
                    <RotateCcw className="h-4 w-4" />
                    Refazer a partir do plano ativo
                  </Button>
                </div>
                {[...plan.refeicoes]
                  .sort((a, b) => a.ordem - b.ordem)
                  .map((m, i, arr) => (
                    <MealCard
                      key={m.id}
                      meal={m}
                      first={i === 0}
                      last={i === arr.length - 1}
                      foods={allFoods}
                      index={index}
                      source={matched.get(m.id)}
                      update={update}
                      onMove={(dir) => update((p) => moveMeal(p, m.id, dir))}
                      onRemove={() => update((p) => removeMeal(p, m.id))}
                      onRegisterLabel={(name, onCreated) => setLabel({ name, onCreated })}
                    />
                  ))}
                <Button type="button" variant="outline" onClick={() => update((p) => addMeal(p))}>
                  <Plus className="h-4 w-4" />
                  Adicionar refeição
                </Button>
              </section>

              <GuidanceSection
                plan={plan}
                update={update}
                models={modelsQ.data ?? []}
                canSaveModel={Boolean(professional?.clinicId)}
                savingModel={saveModel.isPending}
                onSaveModel={async (name, orientations) => {
                  await saveModel.mutateAsync({ name, orientations });
                }}
              />
              {(modelsQ.data ?? []).some((m) => !m.is_seed) ? (
                <ul className="space-y-1 text-sm" aria-label="Modelos da clínica">
                  {(modelsQ.data ?? [])
                    .filter((m) => !m.is_seed)
                    .map((m) => (
                      <li key={m.id} className="flex items-center justify-between gap-2 rounded border px-2 py-1">
                        <span className="min-w-0 break-words">{m.name}</span>
                        <Button type="button" variant="ghost" size="sm" className="text-destructive" onClick={() => deleteModel.mutate(m.id)}>
                          Apagar modelo
                        </Button>
                      </li>
                    ))}
                </ul>
              ) : null}

              <section className="space-y-3" aria-label="Rodapé">
                <h3 className="text-base font-semibold">Rodapé do PDF</h3>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Nome do profissional">
                    <TextInput value={plan.rodape.profissional_nome} maxLength={120} onChange={(e) => update((p) => updateFooter(p, { profissional_nome: e.target.value }))} />
                  </Field>
                  <Field label="Registro profissional">
                    <TextInput value={plan.rodape.registro} maxLength={60} placeholder="CRN 0000" onChange={(e) => update((p) => updateFooter(p, { registro: e.target.value }))} />
                  </Field>
                </div>
              </section>

              <section className="space-y-2" aria-label="Enviar">
                <h3 className="text-base font-semibold">Enviar</h3>
                <Field label="WhatsApp do paciente (opcional, só para abrir a conversa)" className="max-w-sm">
                  <TextInput inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="(98) 99999-0000" aria-label="WhatsApp do paciente" />
                </Field>
                <p className="text-xs text-muted-foreground">Se o aparelho aceitar, o PDF vai direto para o compartilhamento. Senão, o PDF é baixado e o WhatsApp abre com uma mensagem para você anexar o arquivo.</p>
              </section>
            </div>

            <div className={cn("min-h-0 overflow-y-auto border-l bg-muted/40 px-3 py-4", tab === "previa" ? "block" : "hidden lg:block")} data-testid="share-preview-col">
              <PlanPreview view={view} clinicName={clinicName} logoUri={logoUri} color={color} active={tab} />
            </div>
          </div>
        )}
      </DialogBody>

      <DialogFooter className="flex-col items-stretch gap-2 px-3 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <div className="min-w-0 sm:flex-1" aria-live="polite">
          {message ? (
            <p role={message.kind === "error" ? "alert" : "status"} className={cn("text-sm", message.kind === "error" ? "text-destructive" : "text-success")}>
              {message.text}
            </p>
          ) : dirty ? (
            <p className="text-xs text-muted-foreground">Alterações não salvas.</p>
          ) : null}
        </div>
        <div className="grid grid-cols-2 gap-2 sm:flex">
          <Button type="button" variant="outline" onClick={onSaveDraft} disabled={!plan || busy !== null}>
            {busy === "save" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
            Salvar rascunho
          </Button>
          <Button type="button" variant="outline" onClick={() => exportPdf("download")} disabled={!plan || busy !== null}>
            {busy === "download" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
            Exportar PDF
          </Button>
          <Button type="button" className="col-span-2 sm:col-span-1" onClick={() => exportPdf("whatsapp")} disabled={!plan || busy !== null}>
            {busy === "whatsapp" ? <Loader2 className="h-4 w-4 animate-spin" /> : <MessageCircle className="h-4 w-4" />}
            Compartilhar no WhatsApp
          </Button>
        </div>
      </DialogFooter>

      {label ? (
        <LabelFoodDialog
          open
          onOpenChange={(o) => !o && setLabel(null)}
          clinicId={professional?.clinicId ?? null}
          initialName={label.name}
          onCreated={(f) => {
            setExtraFoods((s) => [...s, f]);
            label.onCreated(f);
          }}
        />
      ) : null}
    </>
  );
}
