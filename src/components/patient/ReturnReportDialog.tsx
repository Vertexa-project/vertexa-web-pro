// Relatório de retorno (Quadro #2660 · E5): o profissional gera o rascunho pelo que já está registrado, confere e edita, vê o PDF com a marca da clínica
// e emite. Emitir entrega o PDF ao app do paciente e cria os marcos "daqui a X semanas" (equipe no Hoje e na ficha, paciente no app).
import { useEffect, useMemo, useRef, useState } from "react";
import { Download, Loader2, Plus, Send, Trash2 } from "lucide-react";

import { PdfPagesPreview } from "./docimport/PdfPagesPreview";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { useCurrentProfessional, useCurrentProfessionalName } from "@/hooks/useCurrentProfessional";
import { useIssueReturnReport, useReturnReportSource, useReturnReportState, useSaveReturnReport } from "@/hooks/useReturnReport";
import { refreshDraftMeasures, stripHiddenHypotheses,
  applyClosingReturn, daysLabel,
  buildReturnReportDraft, DEFAULT_MILESTONES, MARCO_KINDS, MARCO_TITLE, MAX_MILESTONES, MAX_WEEKS, milestoneDueIso, normalizeContent, normalizeMilestones,
  returnReportErrorMessage, returnReportFileName, returnReportTitle, SECTION_META, tidyContent, validateForIssue, weeksLabel,
  type ReportMilestone, type ReturnReportContent,
} from "@/lib/domain/returnReport";
import type { CareKind } from "@/lib/domain/careSchedule";
import { isoDateBRText } from "@/lib/domain/patientReminders";
import { todayIsoBR } from "@/lib/domain/stockMoves";
import { captureException } from "@/lib/observability/sentry";

// O gerador de PDF só entra quando a janela abre: junto da ficha, ele atrasava a abertura do paciente (D282).
const loadReportPdf = () => import("@/lib/pdf/generateReturnReportPdf");

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  patientId: string;
  patientName: string;
  /** Quando gerado a partir de um atendimento finalizado, o rascunho usa as anotações dele. */
  encounterId?: string | null;
  onIssued?: (message: string) => void;
}

export function ReturnReportDialog({ open, onOpenChange, patientId, patientName, encounterId = null, onIssued }: Props) {
  const stateQ = useReturnReportState(patientId);
  useEffect(() => {
    if (open) void loadReportPdf().catch(() => undefined);
  }, [open]);
  const draft = stateQ.data?.draft ?? null;
  const today = todayIsoBR();
  const sourceQ = useReturnReportSource({ patientId, patientName, encounterId: encounterId ?? draft?.encounterId ?? null, periodFrom: stateQ.data?.lastIssuedOn ?? null, enabled: open && stateQ.isSuccess });
  const save = useSaveReturnReport(patientId);
  const issue = useIssueReturnReport(patientId);
  const professional = useCurrentProfessional().data;
  const professionalName = useCurrentProfessionalName().data;

  const [content, setContent] = useState<ReturnReportContent | null>(null);
  const [rawMilestones, setMilestones] = useState<ReportMilestone[]>(DEFAULT_MILESTONES);
  const closingReturn = sourceQ.data?.closingReturn ?? null;
  const milestones = useMemo(() => applyClosingReturn(rawMilestones, closingReturn?.dueOn, today), [rawMilestones, closingReturn?.dueOn, today]);
  const [step, setStep] = useState<"edit" | "preview">("edit");
  const [blob, setBlob] = useState<Blob | null>(null);
  const [bytes, setBytes] = useState<ArrayBuffer | null>(null);
  const [building, setBuilding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const reportId = useRef<string | null>(null);
  const savedDoc = useRef<string | null>(null);

  // Abriu: limpa e recomeça (rascunho salvo tem prioridade; sem rascunho, monta por regras assim que a ficha for lida).
  useEffect(() => {
    if (!open) return;
    setContent(null); setStep("edit"); setBlob(null); setBytes(null); setError(null); setSavedAt(null);
    setMilestones(DEFAULT_MILESTONES);
    reportId.current = null; savedDoc.current = null;
  }, [open]);

  useEffect(() => {
    if (!open || content) return;
    if (draft) {
      const fallback = buildReturnReportDraft({ patientName, goal: null, weightKg: null, targetKg: null, heightCm: null, weights: [], exams: [], examDocs: [], facts: {}, workout: null, nutrition: null, supplements: [], periodFrom: stateQ.data?.lastIssuedOn ?? null }, today);
      setContent(normalizeContent(draft.content, fallback));
      setMilestones(draft.milestones.length ? draft.milestones : DEFAULT_MILESTONES);
      reportId.current = draft.id;
    } else if (sourceQ.data) {
      setContent(buildReturnReportDraft(sourceQ.data, today));
    }
  }, [open, content, draft, sourceQ.data, patientName, today, stateQ.data?.lastIssuedOn]);

  // Rascunho salvo: atualiza só os números de peso e IMC pelo que está registrado agora (D238), mantendo o que foi escrito.
  const refreshedFor = useRef<string | null>(null);
  useEffect(() => {
    if (!open) { refreshedFor.current = null; return; }
    if (!draft || !content || !sourceQ.data || refreshedFor.current === draft.id) return;
    refreshedFor.current = draft.id;
    setContent((c) => (c ? stripHiddenHypotheses(refreshDraftMeasures(c, buildReturnReportDraft(sourceQ.data!, today)), sourceQ.data!.hiddenHypotheses ?? []) : c));
  }, [open, draft, content, sourceQ.data, today]);

  const clean = useMemo(() => (content ? tidyContent(content) : null), [content]);
  const check = useMemo(() => (clean ? validateForIssue(clean, milestones) : { errors: [], warnings: [] }), [clean, milestones]);
  const loading = stateQ.isLoading || (!draft && sourceQ.isLoading) || (open && !content && !stateQ.isError && !sourceQ.isError);
  const loadFailed = stateQ.isError || (!draft && sourceQ.isError);
  const busy = save.isPending || issue.isPending || building;

  const patchSection = (key: string, patch: Partial<ReturnReportContent["sections"][number]>) =>
    setContent((c) => (c ? { ...c, sections: c.sections.map((s) => (s.key === key ? { ...s, ...patch } : s)) } : c));
  const patchMilestone = (i: number, patch: Partial<ReportMilestone>) => setMilestones((ms) => ms.map((m, k) => (k === i ? { ...m, ...patch } : m)));

  async function persist(): Promise<string | null> {
    if (!clean) return null;
    try {
      const id = await save.mutateAsync({ encounterId: encounterId ?? closingReturn?.encounterId ?? null, content: clean, milestones: normalizeMilestones(milestones) });
      reportId.current = id;
      setSavedAt(new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" }));
      return id;
    } catch (e) {
      captureException(e, { source: "return-report", scope: "save" });
      setError(returnReportErrorMessage(e));
      return null;
    }
  }

  async function saveDraft() {
    setError(null);
    await persist();
  }

  async function toPreview() {
    if (!clean) return;
    setError(null);
    if (check.errors.length) { setError(check.errors[0]); return; }
    if (!(await persist())) return;
    setBuilding(true);
    try {
      const { buildReturnReportPdf } = await loadReportPdf();
      const b = await buildReturnReportPdf({ patientName, professionalName: professionalName ?? null, content: clean, milestones: normalizeMilestones(milestones) });
      setBytes(await b.arrayBuffer());
      setBlob(b);
      setStep("preview");
    } catch (e) {
      captureException(e, { source: "return-report", scope: "pdf" });
      setError("Não foi possível montar o PDF. Tente novamente.");
    } finally {
      setBuilding(false);
    }
  }

  const fileName = returnReportFileName(patientName, today);

  function download() {
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = fileName;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function emit() {
    if (!blob || !professional?.id || !reportId.current) return;
    setError(null);
    issue.mutate(
      { patientId, professionalId: professional.id, reportId: reportId.current, blob, fileName, title: returnReportTitle(today), documentId: savedDoc.current },
      {
        onSuccess: (r) => {
          const n = r.milestones;
          onIssued?.(`Relatório enviado. Ele já está no app do paciente${n ? ` e ${n} ${n === 1 ? "lembrete foi criado" : "lembretes foram criados"} para a equipe e para o paciente` : ""}.`);
          onOpenChange(false);
        },
        onError: (e) => {
          captureException(e, { source: "return-report", scope: "issue" });
          const doc = (e as { documentId?: string }).documentId;
          if (doc) savedDoc.current = doc; // o PDF já está em Documentos: a nova tentativa não sobe outro arquivo
          setError(returnReportErrorMessage(e));
        },
      },
    );
  }

  const rebuild = () => {
    if (!window.confirm("Montar de novo pelo que está registrado? As suas edições deste rascunho serão trocadas.")) return;
    if (sourceQ.data) setContent(buildReturnReportDraft(sourceQ.data, today));
    else setContent(null);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle>{step === "edit" ? "Relatório de retorno" : "Conferir o PDF"}</DialogTitle>
          <DialogDescription>
            {step === "edit"
              ? "Montado com o que já está registrado. Confira, edite o que quiser e escolha quando você quer saber como o paciente está."
              : "Confira a prévia. Ao emitir, o paciente recebe o PDF no app e os lembretes são criados."}
          </DialogDescription>
        </DialogHeader>
        <DialogBody className="space-y-4">
          {loading ? (
            <div role="status" aria-label="Montando o rascunho" className="space-y-2" data-testid="rr-loading">
              <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Lendo a ficha do paciente…</p>
              <Skeleton className="h-16 w-full" /><Skeleton className="h-16 w-full" />
            </div>
          ) : loadFailed ? (
            <p role="alert" className="text-sm text-destructive">Não foi possível ler a ficha do paciente. Feche e tente novamente.</p>
          ) : step === "preview" ? (
            building || !bytes ? <Skeleton className="h-48 w-full" /> : (
              <div className="relative max-h-[55vh] overflow-y-auto overflow-x-hidden rounded-md border bg-muted/30"><PdfPagesPreview bytes={bytes} /></div>
            )
          ) : content ? (
            <>
              {sourceQ.data?.demoEncounter ? <p role="status" className="rounded-md border border-warning/40 bg-warning/15 p-2 text-xs text-warning-foreground dark:text-warning">Atendimento de demonstração: entram as condutas, a hipótese visível e a data de retorno do fechamento. A anotação simulada fica fora.</p> : null}
              <p className="rounded-md border bg-muted/30 p-2 text-xs text-muted-foreground">
                Texto montado pelo sistema só com o que está registrado (modo demonstração, sem IA). Seção sem dado fica vazia para você escrever. Nada é enviado antes de você emitir.
              </p>
              {content.sections.map((s) => (
                <fieldset key={s.key} className="space-y-2 rounded-md border p-3" data-testid={`rr-section-${s.key}`}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <legend className="float-left text-sm font-semibold">{s.title}</legend>
                    <label className="flex items-center gap-2 text-xs text-muted-foreground">
                      <input type="checkbox" checked={s.include} onChange={(e) => patchSection(s.key, { include: e.target.checked })} aria-label={`Incluir "${s.title}" no PDF`} className="h-4 w-4" />
                      Incluir no PDF
                    </label>
                  </div>
                  {s.include ? (
                    <div className="clear-both space-y-2">
                      <Label htmlFor={`rr-text-${s.key}`} className="text-xs text-muted-foreground">Texto</Label>
                      <Textarea id={`rr-text-${s.key}`} value={s.text} rows={3} placeholder={SECTION_META[s.key].placeholder} onChange={(e) => patchSection(s.key, { text: e.target.value })} />
                      <Label htmlFor={`rr-items-${s.key}`} className="text-xs text-muted-foreground">Lista (uma linha por item)</Label>
                      <Textarea id={`rr-items-${s.key}`} value={s.items.join("\n")} rows={Math.min(8, Math.max(2, s.items.length + 1))} onChange={(e) => patchSection(s.key, { items: e.target.value.split("\n") })} />
                    </div>
                  ) : null}
                </fieldset>
              ))}

              <fieldset className="space-y-3 rounded-md border p-3" data-testid="rr-milestones">
                <legend className="px-1 text-sm font-semibold">Quando quero saber como o paciente está</legend>
                <p className="text-xs text-muted-foreground">Cada marco vira lembrete na ficha e no Hoje da equipe e um aviso no app do paciente. A data conta a partir de hoje ({isoDateBRText(today)}).</p>
                {milestones.length === 0 ? <p className="text-sm text-muted-foreground">Nenhum marco. O relatório sai sem cronograma.</p> : null}
                {milestones.map((m, i) => (
                  <div key={i} className="flex flex-wrap items-end gap-2" data-testid="rr-milestone-row">
                    <div className="w-full min-w-0 sm:w-56">
                      <Label htmlFor={`rr-m-kind-${i}`} className="text-xs text-muted-foreground">O que</Label>
                      <Select value={m.kind} onValueChange={(v) => patchMilestone(i, { kind: v as CareKind })}>
                        <SelectTrigger id={`rr-m-kind-${i}`} className="w-full"><SelectValue /></SelectTrigger>
                        <SelectContent>{MARCO_KINDS.map((k) => <SelectItem key={k} value={k}>{MARCO_TITLE[k]}</SelectItem>)}</SelectContent>
                      </Select>
                    </div>
                    {m.dueOn ? null : <div className="w-24">
                      <Label htmlFor={`rr-m-weeks-${i}`} className="text-xs text-muted-foreground">Semanas</Label>
                      <Input id={`rr-m-weeks-${i}`} type="number" inputMode="numeric" min={1} max={MAX_WEEKS} value={Number.isFinite(m.weeks) ? m.weeks : ""} onChange={(e) => patchMilestone(i, { weeks: e.target.value === "" ? NaN : Number(e.target.value) })} />
                    </div>}
                    <p className="min-w-0 flex-1 pb-2 text-sm" aria-live="polite">
                      {m.dueOn ? <span className="block">{`${daysLabel(today, m.dueOn)} · ${isoDateBRText(m.dueOn)}`}</span> : null}
                      {m.dueOn ? <span className="block text-xs text-muted-foreground">Prazo do fechamento da consulta.</span> : Number.isInteger(m.weeks) && m.weeks >= 1 && m.weeks <= MAX_WEEKS ? `${weeksLabel(m.weeks)} · ${isoDateBRText(milestoneDueIso(today, m.weeks))}` : `Use de 1 a ${MAX_WEEKS} semanas`}
                    </p>
                    <Button type="button" size="icon" variant="ghost" aria-label={`Remover marco ${MARCO_TITLE[m.kind]}`} onClick={() => setMilestones((ms) => ms.filter((_, k) => k !== i))}>
                      <Trash2 className="h-4 w-4" aria-hidden />
                    </Button>
                  </div>
                ))}
                <Button type="button" size="sm" variant="outline" disabled={milestones.length >= MAX_MILESTONES} onClick={() => setMilestones((ms) => [...ms, { kind: "contact", weeks: 2 }])}>
                  <Plus className="h-4 w-4" aria-hidden /> Adicionar marco
                </Button>
              </fieldset>
              {check.warnings.length ? <ul className="list-disc space-y-1 pl-5 text-xs text-diet dark:text-diet">{check.warnings.map((w) => <li key={w}>{w}</li>)}</ul> : null}
            </>
          ) : null}
        </DialogBody>
        <div>
          {/* Fora da área que rola: quem salva no topo do relatório também vê o retorno (D283). */}
          {error ? <p role="alert" className="px-6 pt-2 text-sm text-destructive">{error}</p> : null}
          {savedAt && step === "edit" && !error ? <p role="status" className="px-6 pt-2 text-xs text-muted-foreground">Rascunho salvo às {savedAt}.</p> : null}
          <DialogFooter className="flex-wrap gap-2">
            {step === "edit" ? (
              <>
                <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>Fechar</Button>
                {sourceQ.data ? <Button variant="ghost" onClick={rebuild} disabled={busy || !content}>Montar de novo</Button> : null}
                <Button variant="outline" onClick={saveDraft} disabled={busy || !content}>{save.isPending ? "Salvando…" : "Salvar rascunho"}</Button>
                <Button onClick={toPreview} disabled={busy || !content} aria-busy={building}>{building ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}Conferir o PDF</Button>
              </>
            ) : (
              <>
                <Button variant="outline" onClick={() => { setStep("edit"); setError(null); }} disabled={issue.isPending}>Voltar e editar</Button>
                <Button variant="outline" onClick={download} disabled={!blob}><Download className="h-4 w-4" aria-hidden />Baixar PDF</Button>
                <Button onClick={emit} disabled={!blob || !professional?.id || issue.isPending} aria-busy={issue.isPending}>
                  {issue.isPending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Send className="h-4 w-4" aria-hidden />}
                  {issue.isPending ? "Enviando…" : "Emitir e enviar ao paciente"}
                </Button>
              </>
            )}
          </DialogFooter>
        </div>
      </DialogContent>
    </Dialog>
  );
}
