// «Novo pedido de exames» (#2660 E3): escolher modelos → a IA escreve a justificativa de cada exame a partir do atendimento → revisar/editar → emitir
// (documento do Vertexa + fila de exames da Secretária) → baixar o PDF ou copiar o texto. Sem assinatura digital nesta entrega.
import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Copy, Loader2, Sparkles } from "lucide-react";

import { ExamBlockEditor, type EditableBlock } from "@/components/exams/ExamBlockEditor";
import { ExamCidPanel } from "@/components/exams/ExamCidPanel";
import { ExamLabPicker } from "@/components/exams/ExamLabPicker";
import { ExamPackBar } from "@/components/exams/ExamPackBar";
import { countRequestedExams } from "@/lib/domain/labExamCatalog";
import { ExamTemplatePicker } from "@/components/exams/ExamTemplatePicker";
import { Field } from "@/components/fin/FinUi";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useDocMutations } from "@/hooks/useClinicalDocs";
import { useExamTemplates } from "@/hooks/useExamTemplates";
import { getDocument } from "@/lib/api/clinicalDocs";
import { generateJustifications, issueExamRequest, type JustificationResult } from "@/lib/api/examRequest";
import type { ExamTemplateRow } from "@/lib/api/examTemplates";
import { cidsToText, effectiveCidsText, examErrorMessage, MAX_BLOCKS, orientationsToText, parseCidsText, parseOrientationsText, validateBlocks, type ExamBlock } from "@/lib/domain/examRequest";
import { addAllLabs, LAB_BLOCK_TITLE, labBaseJustification, labRequestsText } from "@/lib/domain/labExamCatalog";
import type { Selection } from "@/lib/domain/examPack";
import { qk } from "@/lib/queryKeys";

type Step = "choose" | "writing" | "review" | "done";
type Tab = "modelos" | "lab";

// Bloco «Exames laboratoriais» (#2684): sem modelo salvo; a justificativa parte de um texto-base editável. Exame avulso (#3428) idem.
const labBlock = (exams: string[]): EditableBlock => ({
  key: "lab", templateId: null, title: LAB_BLOCK_TITLE, requests: labRequestsText(exams), justification: labBaseJustification(exams.length), cidsText: "", orientationsText: "", notes: [], ai: false,
});

const looseBlock = (name: string): EditableBlock => ({
  key: `avulso:${name}`, templateId: null, title: name, requests: name, justification: "", cidsText: "", orientationsText: "", notes: [], ai: false,
});

const toEditable = (t: ExamTemplateRow, text: string, notes: string[], ai: boolean): EditableBlock => ({
  key: t.id, templateId: t.id, title: t.title, requests: t.requests, justification: text, cidsText: cidsToText(t.cids), orientationsText: orientationsToText(t.orientations), notes, ai,
});

export function ExamRequestDialog({ patientId, patientName, encounterId, onClose }: { patientId: string; patientName?: string; encounterId?: string | null; onClose: () => void }) {
  const templates = useExamTemplates(false);
  const qc = useQueryClient();
  const { refresh } = useDocMutations();
  const requestId = useRef<string>(crypto.randomUUID());
  const [step, setStep] = useState<Step>("choose");
  const [selected, setSelected] = useState<string[]>([]);
  const [tab, setTab] = useState<Tab>("modelos");
  const [labPicked, setLabPicked] = useState<string[]>([]);
  const [labAdded, setLabAdded] = useState<string[] | null>(null);
  const [loose, setLoose] = useState<string[]>([]);
  const [blocks, setBlocks] = useState<EditableBlock[]>([]);
  const [context, setContext] = useState<JustificationResult | null>(null);
  const [dueOn, setDueOn] = useState("");
  const [orderCids, setOrderCids] = useState("");
  const [cidOk, setCidOk] = useState<string | null>(null); // códigos que ela confirmou; mudou o CID, pede de novo
  const [cidError, setCidError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [errors, setErrors] = useState<{ general: string | null; byIndex: Record<number, string>; cids: Record<number, string> }>({ general: null, byIndex: {}, cids: {} });
  const [pending, setPending] = useState(false);
  const [docId, setDocId] = useState<string | null>(null);
  const [busy, setBusy] = useState<"pdf" | "copy" | null>(null);
  const [copied, setCopied] = useState(false);

  function addLab() {
    if (labPicked.length === 0) { setLabAdded(null); setError(null); return; }
    if (labAdded === null && selected.length + loose.length >= MAX_BLOCKS) { setError(`No máximo ${MAX_BLOCKS} exames por pedido. Tire um modelo para incluir os exames laboratoriais.`); return; }
    setError(null); setLabAdded([...labPicked]);
  }

  const selection: Selection = { templates: selected, labs: labAdded ?? [], loose };
  function applySelection(s: Selection) {
    setSelected(s.templates); setLoose(s.loose);
    // o que o bloco trouxe entra no pedido; o que ela só marcou na aba, sem adicionar, continua marcado
    if (s.labs.length !== (labAdded?.length ?? 0)) { setLabAdded(s.labs.length ? s.labs : null); setLabPicked(addAllLabs(labPicked, s.labs)); }
  }

  async function write() {
    const chosen = selected.map((id) => (templates.data ?? []).find((t) => t.id === id)).filter((t): t is ExamTemplateRow => Boolean(t));
    const lab = labAdded && labAdded.length > 0 ? labBlock(labAdded) : null;
    const extras = [...loose.map(looseBlock), ...(lab ? [lab] : [])];
    if (chosen.length === 0 && extras.length === 0) return;
    setStep("writing"); setError(null);
    try {
      const r = await generateJustifications(patientId, chosen.map((t) => t.id), encounterId, ...(extras.length ? [extras.map((b) => ({ key: b.key, title: b.title, requests: b.requests, base: b.justification }))] : []));
      setContext(r);
      setBlocks([...chosen.map((t) => {
        const it = r.items.find((i) => i.template_id === t.id);
        return toEditable(t, it?.justification ?? t.base_justification, it?.notes ?? [], it?.mode === "openai");
      }), ...extras.map((b) => {
        const it = r.items.find((i) => i.template_id === b.key);
        return it ? { ...b, justification: it.justification, notes: it.notes, ai: it.mode === "openai" } : b;
      })]);
    } catch (e) {
      // sem a IA: o texto de partida é a justificativa do modelo, para a médica não ficar travada
      setContext(null);
      setBlocks([...chosen.map((t) => toEditable(t, t.base_justification, [], false)), ...extras]);
      setError(examErrorMessage(e).startsWith("Não foi possível concluir") ? "Não consegui escrever as justificativas agora. Deixei o texto de partida de cada exame para você ajustar." : examErrorMessage(e));
    }
    setStep("review");
  }

  async function issue() {
    const cidErr: Record<number, string> = {};
    const eb: ExamBlock[] = blocks.map((b, i) => {
      const c = parseCidsText(effectiveCidsText(b, orderCids));
      if (c.error) cidErr[i] = c.error;
      return { templateId: b.templateId, title: b.title, requests: b.requests, justification: b.justification, cids: c.cids, orientations: parseOrientationsText(b.orientationsText) };
    });
    const v = validateBlocks(eb);
    setErrors({ general: v.general, byIndex: v.byIndex, cids: cidErr });
    const unconfirmed = usedCids.length > 0 && cidOk !== cidKey;
    setCidError(unconfirmed ? "Confirme o CID antes de emitir." : null);
    if (v.general || Object.keys(v.byIndex).length || Object.keys(cidErr).length || unconfirmed) return;
    setPending(true); setError(null);
    try {
      const r = await issueExamRequest({ patientId, encounterId: encounterId ?? null, blocks: eb, dueOn: dueOn || null, requestId: requestId.current });
      await refresh();
      await qc.invalidateQueries({ queryKey: qk.secretaryAll });
      setDocId(r.document_id); setStep("done");
    } catch (e) { setError(examErrorMessage(e)); } finally { setPending(false); }
  }

  async function downloadPdf() {
    if (!docId) return;
    setBusy("pdf"); setError(null);
    try {
      const [doc, { downloadClinicalDocumentPdf }] = await Promise.all([getDocument(docId), import("@/lib/pdf/generateClinicalDocumentPdf")]);
      await downloadClinicalDocumentPdf(doc);
    } catch (e) { setError(examErrorMessage(e)); } finally { setBusy(null); }
  }
  async function copyText() {
    if (!docId) return;
    setBusy("copy"); setError(null); setCopied(false);
    try { const doc = await getDocument(docId); await navigator.clipboard.writeText(doc.content); setCopied(true); }
    catch { setError("Não foi possível copiar. Abra o documento e copie o texto de lá."); } finally { setBusy(null); }
  }

  const usedCids = blocks.flatMap((b) => parseCidsText(effectiveCidsText(b, orderCids)).cids.map((c) => c.code));
  const cidKey = [...new Set(usedCids)].sort().join(",");
  const count = selected.length + loose.length + (labAdded?.length ?? 0);
  const title = step === "done" ? "Pedido de exames emitido" : "Novo pedido de exames";
  const description = step === "choose" ? `${patientName ? `${patientName}. ` : ""}Marque um exame só, vários, ou um bloco salvo.`
    : step === "writing" ? "Escrevendo a justificativa de cada exame…"
    : step === "review" ? "Revise e edite cada justificativa antes de emitir." : "O documento está na ficha do paciente e os exames entraram na fila de pendentes.";

  return (
    <Dialog open onOpenChange={(o) => { if (!o && !pending) onClose(); }}>
      <DialogContent className="max-w-[calc(100vw-1.5rem)] sm:max-w-3xl">
        <DialogHeader><DialogTitle>{title}</DialogTitle><DialogDescription>{description}</DialogDescription></DialogHeader>

        {step === "choose" ? (
          <>
            <DialogBody className="min-w-0 space-y-3">
              <ExamPackBar value={selection} titles={(templates.data ?? []).filter((t) => selected.includes(t.id)).map((t) => t.title)} available={new Set((templates.data ?? []).map((t) => t.id))} onChange={applySelection} />
              <div role="tablist" aria-label="Como escolher os exames" className="flex gap-1 rounded-md bg-muted p-1">
                {([["modelos", `Modelos${selected.length ? ` (${selected.length})` : ""}`], ["lab", `Exames laboratoriais${labAdded ? ` (${labAdded.length})` : ""}`]] as const).map(([id, label]) => (
                  <button key={id} type="button" role="tab" id={`exam-tab-${id}`} aria-selected={tab === id} aria-controls={`exam-panel-${id}`} onClick={() => setTab(id)}
                    className={`min-h-10 min-w-0 flex-1 rounded-sm px-2 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${tab === id ? "bg-background text-foreground shadow-sm" : "text-muted-foreground"}`}>{label}</button>
                ))}
              </div>
              <div role="tabpanel" id="exam-panel-modelos" aria-labelledby="exam-tab-modelos" hidden={tab !== "modelos"}><ExamTemplatePicker selected={selected} onChange={setSelected} /></div>
              <div role="tabpanel" id="exam-panel-lab" aria-labelledby="exam-tab-lab" hidden={tab !== "lab"}><ExamLabPicker picked={labPicked} onChange={setLabPicked} added={labAdded} onAdd={addLab} /></div>
              {error ? <p className="text-sm text-destructive" role="alert">{error}</p> : null}
            </DialogBody>
            <DialogFooter className="flex-wrap gap-2">
              <span className="mr-auto text-sm text-muted-foreground" aria-live="polite">{count} {count === 1 ? "exame escolhido" : "exames escolhidos"}</span>
              <Button type="button" variant="outline" onClick={onClose}>Cancelar</Button>
              <Button type="button" disabled={count === 0 || templates.isLoading} onClick={() => void write()}><Sparkles className="h-4 w-4" aria-hidden /> Escrever as justificativas</Button>
            </DialogFooter>
          </>
        ) : null}

        {step === "writing" ? (
          <DialogBody className="flex items-center gap-2 text-sm text-muted-foreground" role="status"><Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Lendo o atendimento e escrevendo a justificativa de cada exame…</DialogBody>
        ) : null}

        {step === "review" ? (
          <form className="contents" noValidate onSubmit={(ev) => { ev.preventDefault(); void issue(); }}>
            <DialogBody className="min-w-0 space-y-4">
              {context ? (
                <div className="min-w-0 space-y-2 rounded-md border bg-muted/30 p-3 text-sm">
                  {context.mode === "demo" ? <p role="note" className="rounded-md border border-warning/40 bg-warning/15 px-3 py-2 text-xs font-medium text-warning-foreground dark:text-warning">Modo demonstração: a justificativa junta o texto do modelo com o que está registrado no atendimento. Com a IA ligada, ela é reescrita para este paciente.</p> : null}
                  {context.facts.length > 0 ? (
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-muted-foreground">Dados usados{context.encounter_date ? ` (atendimento de ${context.encounter_date})` : ""}</p>
                      <ul className="mt-1 list-disc space-y-0.5 pl-5">{context.facts.map((f) => <li key={f.label} className="break-words"><span className="text-muted-foreground">{f.label}:</span> {f.text}</li>)}</ul>
                    </div>
                  ) : <p className="text-muted-foreground">Não há dados do atendimento para usar. As justificativas partem do texto de cada modelo.</p>}
                </div>
              ) : null}
              <ExamCidPanel value={orderCids} used={usedCids} suggestions={context?.cid?.suggestions ?? []} note={context?.cid?.note ?? null} error={cidError}
                confirmed={cidOk === cidKey} onChange={(v) => { setOrderCids(v); setCidError(null); }} onConfirm={(on) => { setCidOk(on ? cidKey : null); setCidError(null); }} />
              {blocks.map((b, i) => (
                <ExamBlockEditor key={b.key} orderCids={orderCids} block={b} index={i} error={errors.byIndex[i]} cidError={errors.cids[i]} canRemove={blocks.length > 1}
                  onChange={(nb) => setBlocks((all) => all.map((x, j) => (j === i ? nb : x)))} onRemove={() => { if (b.key === "lab") setLabAdded(null); else if (b.templateId) setSelected((x) => x.filter((id) => id !== b.templateId)); else setLoose((x) => x.filter((n) => `avulso:${n}` !== b.key)); setBlocks((all) => all.filter((_, j) => j !== i)); }} />
              ))}
              <Field label="Prazo para trazer os exames (opcional)" htmlFor="exam-due" hint="Entra na fila de pendentes da recepção.">
                <Input id="exam-due" type="date" className="w-auto max-w-full" value={dueOn} onChange={(e) => setDueOn(e.target.value)} />
              </Field>
              {errors.general ? <p className="text-sm text-destructive" role="alert">{errors.general}</p> : null}
              {error ? <p className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive" role="alert">{error}</p> : null}
            </DialogBody>
            <DialogFooter className="flex-wrap gap-2">
              <Button type="button" variant="outline" onClick={() => { setStep("choose"); setError(null); }} disabled={pending}>Voltar</Button>
              <Button type="submit" disabled={pending || blocks.length === 0}>{pending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null} Emitir pedido</Button>
            </DialogFooter>
          </form>
        ) : null}

        {step === "done" ? (
          <>
            <DialogBody className="min-w-0 space-y-3">
              <p className="flex items-start gap-2 text-sm" role="status"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success" aria-hidden /> Pedido emitido com {countRequestedExams(blocks)} {countRequestedExams(blocks) === 1 ? "exame" : "exames"}. Baixe o PDF para imprimir ou copie o texto para colar no CFM/Memed.</p>
              <p className="text-xs text-muted-foreground">Este documento não tem assinatura digital. Para valer como pedido assinado, emita pelo CFM/Memed.</p>
              {copied ? <p className="text-sm text-success" role="status">Texto copiado.</p> : null}
              {error ? <p className="text-sm text-destructive" role="alert">{error}</p> : null}
            </DialogBody>
            <DialogFooter className="flex-wrap gap-2">
              <Button type="button" variant="outline" onClick={() => void copyText()} disabled={busy !== null}>{busy === "copy" ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Copy className="h-4 w-4" aria-hidden />} Copiar texto</Button>
              <Button type="button" variant="outline" onClick={() => void downloadPdf()} disabled={busy !== null}>{busy === "pdf" ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null} Baixar PDF</Button>
              <Button type="button" onClick={onClose}>Fechar</Button>
            </DialogFooter>
          </>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
