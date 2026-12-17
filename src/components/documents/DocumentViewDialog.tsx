import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Copy, Loader2 } from "lucide-react";

import { DemoBanner } from "@/components/documents/DemoBanner";
import { ErrorState } from "@/components/feedback/ErrorState";
import { LoadingState } from "@/components/feedback/LoadingState";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useDocMutations } from "@/hooks/useClinicalDocs";
import { getDocument } from "@/lib/api/clinicalDocs";
import { getMemedPdfUrl } from "@/lib/api/memed";
import { memedErrorMessage } from "@/lib/domain/memed";
import { DOC_TYPE_LABEL, dateTimeBR, docErrorMessage, formatCpf, isoDateBR } from "@/lib/domain/clinicalDocs";
import { ReasonDialog } from "@/pages/finance/appointments/ReasonDialog";

/** Documento aberto: conteúdo, itens prescritos, dados do momento da assinatura. Cada abertura vai ao log de auditoria (no servidor). */
export function DocumentViewDialog({ id, onClose }: { id: string; onClose: () => void }) {
  const q = useQuery({ queryKey: ["docs", "full", id], queryFn: () => getDocument(id), staleTime: 0, gcTime: 0 });
  const { invalidate } = useDocMutations();
  const [inval, setInval] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const d = q.data;

  async function pdf() {
    if (!d) return;
    setPdfBusy(true); setError(null);
    try { const { downloadClinicalDocumentPdf } = await import("@/lib/pdf/generateClinicalDocumentPdf"); await downloadClinicalDocumentPdf(d); }
    catch (e) { setError(docErrorMessage(e)); } finally { setPdfBusy(false); }
  }

  // Documento da Memed: o PDF assinado é o que a Memed gerou (guardado no servidor); o PDF local não tem a assinatura dela.
  async function memedPdf() {
    if (!d) return;
    setPdfBusy(true); setError(null);
    try { const { url } = await getMemedPdfUrl(d.id); window.open(url, "_blank", "noopener,noreferrer"); }
    catch (e) { setError(e instanceof Error && (e as { code?: string }).code === "sem_pdf" ? "O PDF da Memed não foi guardado para este documento." : memedErrorMessage(e)); } finally { setPdfBusy(false); }
  }

  async function copy() {
    if (!d) return;
    setError(null); setCopied(false);
    try { await navigator.clipboard.writeText(d.content); setCopied(true); } catch { setError("Não foi possível copiar. Selecione o texto e copie."); }
  }

  return (
    <Dialog open onOpenChange={(o) => (!o ? onClose() : undefined)}>
      <DialogContent className="max-w-[calc(100vw-1.5rem)] sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{d ? d.title : "Documento"}</DialogTitle>
          <DialogDescription>{d ? `${DOC_TYPE_LABEL[d.doc_type]} · ${d.doc_type === "declaracao" ? "emitido" : "assinado"} em ${dateTimeBR(d.signed_at)}` : "Carregando…"}</DialogDescription>
        </DialogHeader>
        <DialogBody className="min-w-0 space-y-4">
          {q.isLoading ? <LoadingState /> : q.isError || !d ? <ErrorState onRetry={() => void q.refetch()} /> : (
            <>
              {d.is_demo ? <DemoBanner /> : null}
              {d.invalidated ? <p className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive" role="status"><Badge tone="destructive">Invalidado</Badge> em {dateTimeBR(d.invalidated_at)} — {d.invalidated_reason}</p> : null}
              <div className="grid min-w-0 gap-3 text-sm sm:grid-cols-2">
                <div className="min-w-0"><p className="text-xs text-muted-foreground">Paciente</p><p className="break-words font-medium">{d.patient.name}</p><p className="break-words text-xs text-muted-foreground">Nascimento {isoDateBR(d.patient.birth_date)}{d.patient.cpf ? ` · CPF ${formatCpf(d.patient.cpf)}` : ""}</p>{d.patient.address ? <p className="break-words text-xs text-muted-foreground">{d.patient.address}</p> : null}</div>
                <div className="min-w-0"><p className="text-xs text-muted-foreground">Profissional</p><p className="break-words font-medium">{d.professional.name}</p><p className="break-words text-xs text-muted-foreground">{[d.professional.registry_number, d.professional.specialty].filter(Boolean).join(" · ")}</p>{d.sncr_number ? <p className="text-xs text-muted-foreground">SNCR {d.sncr_number}</p> : d.doc_type === "declaracao" || d.provider === "memed" ? null : <p className="text-xs text-muted-foreground">Número SNCR: não se aplica (demonstração)</p>}</div>
              </div>
              {d.items.length > 0 ? (
                <ul aria-label="Itens prescritos" className="min-w-0 divide-y rounded-md border text-sm">
                  {d.items.map((it, i) => (
                    <li key={i} className="min-w-0 px-3 py-2"><p className="break-words font-medium">{it.name}</p>{it.dose || it.posology || it.quantity ? <p className="break-words text-muted-foreground">{[it.dose, it.posology, it.quantity ? `Quantidade: ${it.quantity}` : ""].filter(Boolean).join(" — ")}</p> : null}</li>
                  ))}
                </ul>
              ) : null}
              {d.content.trim() ? <p className="whitespace-pre-wrap break-words rounded-md border bg-muted/20 px-3 py-2 text-sm">{d.content}</p> : null}
              {copied ? <p className="text-sm text-success" role="status">Texto copiado.</p> : null}
              {error ? <p className="text-sm text-destructive" role="alert">{error}</p> : null}
            </>
          )}
        </DialogBody>
        <DialogFooter className="flex-wrap gap-2">
          {d && !d.invalidated ? <Button type="button" variant="outline" onClick={() => setInval(true)}>Invalidar</Button> : null}
          {d && d.doc_type === "exames" ? <Button type="button" variant="outline" onClick={() => void copy()}><Copy className="h-4 w-4" aria-hidden /> Copiar texto</Button> : null}
          {d ? <Button type="button" variant="outline" onClick={() => void (d.provider === "memed" ? memedPdf() : pdf())} disabled={pdfBusy}>{pdfBusy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null} {d.provider === "memed" ? "Abrir PDF da Memed" : "Baixar PDF"}</Button> : null}
          <Button type="button" onClick={onClose}>Fechar</Button>
        </DialogFooter>
        {inval && d ? (
          <ReasonDialog title="Invalidar documento" label="Motivo da invalidação" submitLabel="Invalidar" pending={invalidate.isPending} error={error}
            description="O documento continua guardado, com a marca de invalidado, o motivo e quem invalidou. Nada é apagado."
            onClose={() => setInval(false)}
            onSubmit={(reason) => { setError(null); invalidate.mutate({ id: d.id, reason }, { onSuccess: () => { setInval(false); void q.refetch(); }, onError: (e) => setError(docErrorMessage(e)) }); }} />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
