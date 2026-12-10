// «Documento ao paciente» (#2570 E7): escolher o modelo → conferir os campos que se preencheram sozinhos e revisar o texto → emitir (fica no histórico, imutável) → baixar ou imprimir o PDF.
import { useEffect, useMemo, useRef, useState } from "react";
import { CheckCircle2, Download, Loader2, Printer } from "lucide-react";
import { Link } from "react-router-dom";

import { NativeSelect } from "@/components/clinical/templates/NativeSelect";
import { Field } from "@/components/fin/FinUi";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useDocMutations } from "@/hooks/useClinicalDocs";
import { usePdocContext, usePdocTemplates } from "@/hooks/usePatientDocs";
import { getDocument } from "@/lib/api/clinicalDocs";
import { issuePdoc, type PdocTemplateRow } from "@/lib/api/patientDocs";
import { formatCpf } from "@/lib/domain/clinicalDocs";
import {
  buildFieldValues, combineBrt, dateInputValue, fieldLabel, pdocErrorMessage, pendingFields, renderTemplate, timeInputValue, validateIssue, type PdocContext, type PdocInputs,
} from "@/lib/domain/patientDocs";

export interface PatientDocumentTarget { patientId: string; patientName?: string; encounterId?: string | null; agendaAppointmentId?: string | null }

const MANUAL = "manual";
const fmtOption = (a: PdocContext["recent_appointments"][number]): string =>
  `${dateInputValue(a.start).split("-").reverse().join("/")} ${timeInputValue(a.start)}${a.end ? `–${timeInputValue(a.end)}` : ""}${a.title ? ` · ${a.title}` : ""}`;

function IssueForm({ target, ctx, template, onBack, onIssued }: { target: PatientDocumentTarget; ctx: PdocContext; template: PdocTemplateRow | null; onBack: () => void; onIssued: (id: string) => void }) {
  const initialEvent = ctx.event;
  const [source, setSource] = useState<string>(initialEvent?.source === "agenda" && initialEvent.agenda_appointment_id ? initialEvent.agenda_appointment_id : MANUAL);
  const [inputs, setInputs] = useState<PdocInputs>({
    eventDate: dateInputValue(initialEvent?.start), startTime: timeInputValue(initialEvent?.start), endTime: timeInputValue(initialEvent?.end),
    place: initialEvent?.place || ctx.default_place, cpf: "", patientAddress: "",
  });
  const values = useMemo(() => buildFieldValues(ctx, inputs), [ctx, inputs]);
  const base = useMemo(() => renderTemplate(template?.body ?? "", values), [template, values]);
  const [title, setTitle] = useState(template?.title ?? "Declaração");
  const [text, setText] = useState(base);
  const [edited, setEdited] = useState(false);
  const [errors, setErrors] = useState<ReturnType<typeof validateIssue>>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const requestId = useRef<string>(crypto.randomUUID());
  const { refresh } = useDocMutations();
  const bodyRef = useRef<HTMLDivElement>(null);

  // o texto acompanha os campos enquanto você não mexer nele à mão
  useEffect(() => { if (!edited) setText(base); }, [base, edited]);

  const set = <K extends keyof PdocInputs>(k: K, v: PdocInputs[K]) => setInputs((x) => ({ ...x, [k]: v }));
  function pickSource(id: string) {
    setSource(id);
    const a = ctx.recent_appointments.find((x) => x.id === id);
    if (a) setInputs((x) => ({ ...x, eventDate: dateInputValue(a.start), startTime: timeInputValue(a.start), endTime: timeInputValue(a.end), place: a.place || ctx.default_place }));
  }
  const missing = pendingFields(text);

  async function emit() {
    const e = validateIssue({ title, text, cpf: inputs.cpf, eventDate: inputs.eventDate, startTime: inputs.startTime, endTime: inputs.endTime });
    setErrors(e);
    if (Object.keys(e).length > 0) { bodyRef.current?.querySelector<HTMLElement>("[role=alert]")?.scrollIntoView?.({ block: "center" }); return; }
    setServerError(null); setPending(true);
    try {
      const agendaId = source !== MANUAL ? source : null;
      const r = await issuePdoc({
        patientId: target.patientId, templateId: template?.id ?? null, title: title.trim(), content: text.trim(),
        eventStart: combineBrt(inputs.eventDate, inputs.startTime), eventEnd: inputs.endTime ? combineBrt(inputs.eventDate, inputs.endTime) : null, place: inputs.place,
        agendaAppointmentId: agendaId, encounterId: initialEvent?.source === "encounter" ? initialEvent.encounter_id ?? target.encounterId ?? null : target.encounterId ?? null,
        cpf: inputs.cpf, address: inputs.patientAddress, requestId: requestId.current,
      });
      await refresh();
      onIssued(r.document_id);
    } catch (err) { setServerError(pdocErrorMessage(err)); } finally { setPending(false); }
  }

  return (
    <form className="contents" noValidate onSubmit={(ev) => { ev.preventDefault(); void emit(); }}>
      <DialogBody className="min-w-0 space-y-4">
        <div ref={bodyRef} className="min-w-0 space-y-4">
          <section aria-label="Dados já preenchidos" className="grid min-w-0 gap-3 rounded-md border bg-muted/30 p-3 text-sm sm:grid-cols-2">
            <div className="min-w-0"><p className="text-xs text-muted-foreground">Paciente</p><p className="break-words font-medium">{ctx.patient.name}</p></div>
            <div className="min-w-0"><p className="text-xs text-muted-foreground">Profissional</p><p className="break-words font-medium">{ctx.professional?.name ?? "—"}</p><p className="break-words text-xs text-muted-foreground">{ctx.professional?.registry_number ?? "Sem registro cadastrado"}</p></div>
          </section>
          <div className="grid min-w-0 gap-3 sm:grid-cols-2">
            <Field label="Consulta" htmlFor="pdoc-source" className="sm:col-span-2" hint="Escolha a consulta para trazer o dia e a hora, ou informe à mão.">
              <NativeSelect id="pdoc-source" value={source} onChange={(e) => pickSource(e.target.value)}>
                <option value={MANUAL}>Informar o dia e a hora à mão</option>
                {ctx.recent_appointments.map((a) => <option key={a.id} value={a.id}>{fmtOption(a)}</option>)}
              </NativeSelect>
            </Field>
            <Field label="Dia da consulta" htmlFor="pdoc-date"><Input id="pdoc-date" type="date" value={inputs.eventDate} onChange={(e) => set("eventDate", e.target.value)} /></Field>
            <div className="grid min-w-0 grid-cols-2 gap-3">
              <Field label="Das" htmlFor="pdoc-start"><Input id="pdoc-start" type="time" value={inputs.startTime} onChange={(e) => set("startTime", e.target.value)} /></Field>
              <Field label="Às" htmlFor="pdoc-end" error={errors.time}><Input id="pdoc-end" type="time" value={inputs.endTime} onChange={(e) => set("endTime", e.target.value)} /></Field>
            </div>
            <Field label="Local" htmlFor="pdoc-place" className="sm:col-span-2"><Input id="pdoc-place" value={inputs.place} maxLength={200} onChange={(e) => set("place", e.target.value)} /></Field>
            <Field label="CPF do paciente" htmlFor="pdoc-cpf" error={errors.cpf} hint="O CPF não fica cadastrado: digite se o documento precisar.">
              <Input id="pdoc-cpf" inputMode="numeric" value={inputs.cpf} placeholder="000.000.000-00" onChange={(e) => set("cpf", e.target.value)} onBlur={() => set("cpf", formatCpf(inputs.cpf))} />
            </Field>
            <Field label="Endereço do paciente (opcional)" htmlFor="pdoc-addr"><Input id="pdoc-addr" value={inputs.patientAddress} maxLength={240} onChange={(e) => set("patientAddress", e.target.value)} /></Field>
          </div>
          {!ctx.professional?.registry_number ? (
            <p className="rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-sm" role="status">Seu registro (CRM etc.) ainda não está cadastrado. <Link className="font-medium underline" to="/configuracoes/modelos-documento">Cadastre aqui</Link> para poder emitir.</p>
          ) : null}
          <Field label="Título" htmlFor="pdoc-title" error={errors.title}><Input id="pdoc-title" value={title} maxLength={160} onChange={(e) => setTitle(e.target.value)} /></Field>
          <Field label="Texto do documento" htmlFor="pdoc-text" error={errors.text} hint="Revise e ajuste o que precisar. Depois de emitido, o documento não muda mais.">
            <Textarea id="pdoc-text" rows={10} value={text} maxLength={20000} onChange={(e) => { setText(e.target.value); setEdited(true); }} />
          </Field>
          {missing.length > 0 && !errors.text ? <p className="text-xs text-warning" role="status">Falta preencher: {missing.map(fieldLabel).join(", ")}.</p> : null}
          {edited ? <Button type="button" variant="ghost" size="sm" onClick={() => { setEdited(false); setText(base); }}>Refazer o texto a partir do modelo</Button> : null}
          {serverError ? <p className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive" role="alert">{serverError}</p> : null}
        </div>
      </DialogBody>
      <DialogFooter className="flex-wrap gap-2">
        <Button type="button" variant="outline" onClick={onBack} disabled={pending}>Trocar modelo</Button>
        <Button type="submit" disabled={pending}>{pending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null} Emitir documento</Button>
      </DialogFooter>
    </form>
  );
}

export function PatientDocumentDialog({ target, onClose }: { target: PatientDocumentTarget; onClose: () => void }) {
  const templates = usePdocTemplates(false);
  const ctxQ = usePdocContext(target.patientId, target.agendaAppointmentId ?? null, target.encounterId ?? null);
  const [chosen, setChosen] = useState<PdocTemplateRow | null>(null);
  const [issuedId, setIssuedId] = useState<string | null>(null);
  const [busy, setBusy] = useState<"pdf" | "print" | null>(null);
  const [pdfError, setPdfError] = useState<string | null>(null);

  async function pdfAction(kind: "pdf" | "print") {
    if (!issuedId) return;
    setBusy(kind); setPdfError(null);
    try {
      const [doc, gen] = await Promise.all([getDocument(issuedId), import("@/lib/pdf/generateClinicalDocumentPdf")]);
      await (kind === "pdf" ? gen.downloadClinicalDocumentPdf(doc) : gen.printClinicalDocumentPdf(doc));
    } catch (e) { setPdfError(pdocErrorMessage(e)); } finally { setBusy(null); }
  }

  const loading = templates.isLoading || ctxQ.isLoading;
  const failed = templates.isError || ctxQ.isError;
  const list = templates.data ?? [];
  return (
    <Dialog open onOpenChange={(o) => (!o ? onClose() : undefined)}>
      <DialogContent className="max-w-[calc(100vw-1.5rem)] sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{`Documento ao paciente${target.patientName ? ` — ${target.patientName}` : ""}`}</DialogTitle>
          <DialogDescription>{issuedId ? "Documento emitido e guardado no histórico do paciente." : chosen ? "Confira os dados, revise o texto e emita." : "Escolha o modelo do documento."}</DialogDescription>
        </DialogHeader>
        {issuedId ? (
          <>
            <DialogBody className="min-w-0 space-y-3">
              <p className="flex items-start gap-2 text-sm" role="status"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success" aria-hidden /> Documento emitido. Ele já está na aba Documentos do paciente; baixe ou imprima o PDF com a marca da clínica.</p>
              {pdfError ? <p className="text-sm text-destructive" role="alert">{pdfError}</p> : null}
            </DialogBody>
            <DialogFooter className="flex-wrap gap-2">
              <Button type="button" variant="outline" onClick={() => void pdfAction("print")} disabled={busy !== null}>{busy === "print" ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Printer className="h-4 w-4" aria-hidden />} Imprimir</Button>
              <Button type="button" variant="outline" onClick={() => void pdfAction("pdf")} disabled={busy !== null}>{busy === "pdf" ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Download className="h-4 w-4" aria-hidden />} Baixar PDF</Button>
              <Button type="button" onClick={onClose}>Fechar</Button>
            </DialogFooter>
          </>
        ) : loading ? (
          <DialogBody className="flex items-center gap-2 text-sm text-muted-foreground" role="status"><Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Carregando…</DialogBody>
        ) : failed || !ctxQ.data ? (
          <>
            <DialogBody className="min-w-0"><p className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive" role="alert">{ctxQ.error ? pdocErrorMessage(ctxQ.error) : "Não foi possível carregar os modelos. Tente novamente."}</p></DialogBody>
            <DialogFooter><Button type="button" onClick={onClose}>Fechar</Button></DialogFooter>
          </>
        ) : chosen ? (
          <IssueForm key={chosen.id} target={target} ctx={ctxQ.data} template={chosen} onBack={() => setChosen(null)} onIssued={setIssuedId} />
        ) : (
          <DialogBody className="min-w-0 space-y-3">
            {list.length === 0 ? <p className="rounded-md border border-dashed p-4 text-sm text-muted-foreground">Nenhum modelo disponível. Crie um em <Link className="font-medium underline" to="/configuracoes/modelos-documento">Configurações › Modelos de documento ao paciente</Link>.</p> : (
              <div className="grid gap-2 sm:grid-cols-2">
                {list.map((t) => (
                  <Button key={t.id} type="button" variant="outline" className="h-auto min-w-0 flex-col items-start gap-0.5 whitespace-normal py-3 text-left" onClick={() => setChosen(t)}>
                    <span className="break-words font-medium">{t.title}</span>
                    <span className="line-clamp-2 break-words text-xs font-normal text-muted-foreground">{t.body}</span>
                  </Button>
                ))}
              </div>
            )}
            <p className="text-xs text-muted-foreground">Para criar ou mudar modelos: <Link className="underline" to="/configuracoes/modelos-documento">Configurações › Modelos de documento ao paciente</Link>.</p>
          </DialogBody>
        )}
      </DialogContent>
    </Dialog>
  );
}
