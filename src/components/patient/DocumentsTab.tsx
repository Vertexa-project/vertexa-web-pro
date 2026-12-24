import { useRef, useState } from "react";
import { ExternalLink, FileText, Loader2, Pencil, Send, Undo2, Upload } from "lucide-react";

import { AsyncSection } from "./AsyncSection";
import { ClinicalDocumentsPanel } from "@/components/documents/ClinicalDocumentsPanel";
import { Badge } from "@/components/ui/badge";
import { SendLibraryDocDialog } from "@/components/documents/SendLibraryDocDialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useTemplatesAccess } from "@/hooks/useTemplatesAccess";
import { useCurrentProfessional } from "@/hooks/useCurrentProfessional";
import { usePatientDocuments } from "@/hooks/useBodyAssessments";
import { usePatientExams, useUpdateDocumentExam, useUpdateDocumentKind, useUploadPatientDocument } from "@/hooks/useDocuments";
import { useDeliveries, useRevokeDelivery, useSendDocument } from "@/hooks/useDeliveries";
import { useDisciplinePermissions } from "@/hooks/useDisciplines";
import { canSendKind, deliveryStatus, deliveryStatusText, sendErrorMessage, type DeliveryKind } from "@/lib/domain/deliveries";
import {
  ALLOWED_DOCUMENT_MIME,
  getDocumentSignedUrl,
  MAX_DOCUMENT_SIZE_BYTES,
} from "@/lib/api/documents";
import { DOCUMENT_KIND_LABELS, inferDocumentKind, isDocumentKind } from "@/lib/domain/documentKind";
import { documentKindLabel } from "@/lib/domain/reportLabels";
import { documentTitle } from "@/lib/domain/examLabel";
import { Input } from "@/components/ui/input";
import { Dialog, DialogBody, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { formatDate, formatFileSize, formatNumber } from "@/lib/domain/format";
import { isSafeDocumentUrl } from "@/lib/domain/safeUrl";
import type { PatientDocumentKind, PatientDocumentView } from "@/types/db";

const KIND_LABELS = DOCUMENT_KIND_LABELS;
const AUTO_KIND = "auto"; // "Detectar pelo nome" (padrão)

const ACCEPT_ATTR = ".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp";

const METHOD_LABELS: Record<string, string> = {
  bioimpedancia: "Bioimpedância",
  adipometro: "Adipômetro",
  dobras: "Dobras cutâneas",
  circunferencias: "Circunferências",
  dexa: "DEXA",
  manual: "Manual",
};

function laudoTitle(method: string | null): string {
  if (!method) return "Documento";
  return `Laudo · ${METHOD_LABELS[method] ?? method}`;
}

function uploaderLabel(doc: PatientDocumentView): string {
  if (doc.uploaded_by_name) return doc.uploaded_by_name;
  return doc.uploaded_by_role === "patient" ? "Paciente" : "Profissional";
}

/**
 * Aba Documentos do prontuário. Duas seções:
 *  1) EXAMES E DOCUMENTOS (patient_documents): upload real pela web para bucket PRIVADO +
 *     lista com "quem enviou · data · tamanho" e "Abrir" que gera a URL assinada NO CLIQUE.
 *  2) LAUDOS DAS AVALIAÇÕES (body_assessments.document_url): legado, SOMENTE LEITURA — nada some.
 *     URL crua sob allowlist de esquema (isSafeDocumentUrl, dívida #18 até tudo virar signed URL).
 */
export function DocumentsTab({ patientId, patientName }: { patientId: string; patientName?: string }) {
  const exams = usePatientExams(patientId);
  const legacy = usePatientDocuments(patientId);
  const upload = useUploadPatientDocument(patientId);
  const updateKind = useUpdateDocumentKind(patientId);
  const updateExam = useUpdateDocumentExam(patientId);
  const { data: professional } = useCurrentProfessional();
  const libraryAccess = useTemplatesAccess();
  const deliveries = useDeliveries(patientId);
  const sendDoc = useSendDocument(patientId);
  const revoke = useRevokeDelivery(patientId);
  const { perms } = useDisciplinePermissions();
  const deliveryByDoc = new Map((deliveries.data ?? []).map((d) => [d.document_id, d]));
  const [busyDoc, setBusyDoc] = useState<string | null>(null);

  function sendToPatient(doc: PatientDocumentView) {
    const kind: DeliveryKind = doc.kind === "report" ? "relatorio" : "documento";
    setNotice(null);
    setBusyDoc(doc.id);
    sendDoc.mutate(
      { documentId: doc.id, kind, title: documentTitle(doc, documentKindLabel(doc.kind)) },
      {
        onSuccess: () => setNotice({ tone: "success", text: "Enviado ao app do paciente." }),
        onError: (e) => setNotice({ tone: "error", text: sendErrorMessage(e, kind) }),
        onSettled: () => setBusyDoc(null),
      },
    );
  }
  function withdraw(deliveryId: string, docId: string) {
    setNotice(null);
    setBusyDoc(docId);
    revoke.mutate(deliveryId, {
      onSuccess: () => setNotice({ tone: "success", text: "Retirado do app do paciente." }),
      onError: () => setNotice({ tone: "error", text: "Não foi possível retirar do app. Tente novamente." }),
      onSettled: () => setBusyDoc(null),
    });
  }

  const inputRef = useRef<HTMLInputElement>(null);
  const [kind, setKind] = useState<PatientDocumentKind | typeof AUTO_KIND>(AUTO_KIND);
  const [notice, setNotice] = useState<{ tone: "error" | "success"; text: string } | null>(null);
  const [openingId, setOpeningId] = useState<string | null>(null);
  const [exam, setExam] = useState<{ file?: File; docId?: string; toExam?: boolean; name: string; date: string } | null>(null);
  const today = new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
  const examReady = Boolean(exam && exam.name.trim() && exam.date && exam.date <= today);

  function triggerPick() {
    setNotice(null);
    inputRef.current?.click();
  }

  async function handleFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = ""; // permite reenviar o mesmo arquivo
    if (!file) return;

    // Validação client (espelha a api/) para mensagem amigável — a barreira real é o servidor.
    if (!(ALLOWED_DOCUMENT_MIME as readonly string[]).includes(file.type)) {
      setNotice({ tone: "error", text: "Formato não suportado. Envie PDF, JPG, PNG ou WEBP." });
      return;
    }
    if (file.size > MAX_DOCUMENT_SIZE_BYTES) {
      setNotice({ tone: "error", text: "Arquivo muito grande. O limite é 15 MB." });
      return;
    }
    // Não persistir um documento de profissional sem o id de quem enviou (auditoria "quem enviou").
    if (!professional?.id) {
      setNotice({ tone: "error", text: "Perfil do profissional ainda não carregou. Tente novamente em instantes." });
      return;
    }

    const resolved = kind === AUTO_KIND ? inferDocumentKind(file.name) : kind;
    // exame pede nome e data antes de subir: a lista nunca mostra o nome do arquivo
    if (resolved === "exam") {
      setExam({ file, name: "", date: "" });
      return;
    }
    await send(file, resolved);
  }

  async function send(file: File, resolved: string, info?: { name: string; date: string }) {
    if (!professional?.id) return;
    try {
      await upload.mutateAsync({
        file,
        kind: resolved,
        title: info?.name ?? file.name,
        examName: info?.name ?? null,
        examDate: info?.date ?? null,
        uploadedByRole: "professional",
        uploadedByProfessionalId: professional.id,
      });
      setNotice({ tone: "success", text: "Documento enviado." });
    } catch {
      setNotice({ tone: "error", text: "Falha ao enviar o documento. Tente novamente." });
    }
  }

  function saveExam() {
    const x = exam!;
    const info = { name: x.name.trim(), date: x.date };
    setExam(null);
    if (x.file) {
      void send(x.file, "exam", info);
      return;
    }
    updateExam.mutate(
      { id: x.docId!, ...info, ...(x.toExam ? { kind: "exam" as const } : {}) },
      {
        onSuccess: () => setNotice({ tone: "success", text: "Exame atualizado." }),
        onError: () => setNotice({ tone: "error", text: "Não foi possível salvar o nome e a data do exame." }),
      },
    );
  }

  // Abre o documento via URL assinada. Abre a aba ANTES do await (senão o pop-up blocker
  // bloqueia a janela aberta após uma promise). Fecha a aba se a assinatura falhar.
  async function openDocument(doc: PatientDocumentView) {
    setNotice(null);
    setOpeningId(doc.id);
    const win = window.open("about:blank", "_blank");
    if (win) win.opener = null; // mitiga reverse tabnabbing
    try {
      const url = await getDocumentSignedUrl(doc.file_path);
      if (win) win.location.href = url;
      else window.location.href = url; // fallback se o pop-up foi bloqueado
    } catch {
      if (win) win.close();
      setNotice({ tone: "error", text: "Não foi possível abrir o documento. Tente novamente." });
    } finally {
      setOpeningId(null);
    }
  }

  const isUploading = upload.isPending;

  return (
    <div className="space-y-8">
      <Dialog open={exam !== null} onOpenChange={(open) => { if (!open) setExam(null); }}>
        <DialogContent>
          <DialogHeader><DialogTitle>Dados do exame</DialogTitle></DialogHeader>
          <DialogBody className="space-y-3">
            <div className="space-y-1">
              <Label htmlFor="exam-name">Nome do exame</Label>
              <Input id="exam-name" value={exam?.name ?? ""} maxLength={120} placeholder="Ex.: Hemograma" onChange={(e) => setExam((x) => x && { ...x, name: e.target.value })} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="exam-date">Data do exame</Label>
              <Input id="exam-date" type="date" max={today} value={exam?.date ?? ""} onChange={(e) => setExam((x) => x && { ...x, date: e.target.value })} />
              {exam?.date && exam.date > today ? <p className="text-xs text-destructive">A data do exame não pode ser futura.</p> : null}
            </div>
          </DialogBody>
          <DialogFooter>
            <Button variant="outline" onClick={() => setExam(null)}>Cancelar</Button>
            <Button disabled={!examReady || upload.isPending || updateExam.isPending} onClick={saveExam}>{exam?.file ? "Enviar exame" : "Salvar"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── Seção 0 (Entrega 9): documentos clínicos assinados pelo provedor (modo demonstração até a escolha do provedor) ── */}
      <ClinicalDocumentsPanel patientId={patientId} patientName={patientName} />

      {/* ── Seção 1: exames/documentos reais (upload + bucket privado + signed URL) ── */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold">Exames e documentos</h3>
            <p className="text-xs text-muted-foreground">
              PDF ou imagem (até 15 MB). Armazenamento privado; o link é gerado ao abrir.
            </p>
          </div>
          <div className="flex flex-wrap items-end gap-2">
            {professional?.id && professional.clinicId && libraryAccess.canOpen ? <SendLibraryDocDialog patientId={patientId} patientName={patientName ?? ""} clinicId={professional.clinicId} professionalId={professional.id} /> : null}
            <div className="space-y-1">
              <Label htmlFor="doc-kind" className="text-xs text-muted-foreground">
                Tipo
              </Label>
              <Select value={kind} onValueChange={(v) => setKind(v as PatientDocumentKind | typeof AUTO_KIND)}>
                <SelectTrigger id="doc-kind" className="h-9 w-36" disabled={isUploading}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={AUTO_KIND}>Pelo nome do arquivo</SelectItem>
                  {(Object.keys(KIND_LABELS) as PatientDocumentKind[]).map((k) => (
                    <SelectItem key={k} value={k}>
                      {KIND_LABELS[k]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <Button
              size="sm"
              onClick={triggerPick}
              disabled={isUploading || !professional?.id}
              title={!professional?.id ? "Carregando perfil do profissional…" : undefined}
            >
              {isUploading ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Upload className="h-4 w-4" />
              )}
              {isUploading ? "Enviando…" : "Enviar documento"}
            </Button>
            <input
              ref={inputRef}
              type="file"
              accept={ACCEPT_ATTR}
              className="hidden"
              onChange={handleFile}
            />
          </div>
        </div>

        {/* Região viva SEMPRE montada (só o texto muda) — senão o leitor de tela pode não
            anunciar a mensagem inserida junto com o container. */}
        <p
          className={`min-h-[1.25rem] text-sm ${notice?.tone === "error" ? "text-destructive" : "text-muted-foreground"}`}
          role="status"
          aria-live="polite"
        >
          {notice?.text ?? ""}
        </p>

        <AsyncSection
          isLoading={exams.isLoading}
          isError={exams.isError}
          // Não pisca "vazio" durante o refetch pós-upload (mantém a lista até a nova chegar).
          isEmpty={!exams.isFetching && (!exams.data || exams.data.length === 0)}
          onRetry={() => exams.refetch()}
          emptyIcon={FileText}
          emptyTitle="Nenhum exame enviado"
          emptyDescription="Envie um PDF ou imagem de exame/laudo. Ficará disponível para toda a equipe."
        >
          <div className="space-y-3">
            {(exams.data ?? []).map((doc) => (
              <Card key={doc.id}>
                <CardHeader className="flex-row flex-wrap items-center justify-between space-y-0 gap-3" data-testid="doc-row">
                  <div className="flex min-w-0 max-w-full items-center gap-3">
                    <span
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary"
                      aria-hidden
                    >
                      <FileText className="h-5 w-5" />
                    </span>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <CardTitle className="min-w-0 break-words text-base">
                          {documentTitle(doc, KIND_LABELS[doc.kind as PatientDocumentKind] || "Documento")}
                        </CardTitle>
                        <Badge tone="muted" className="shrink-0">
                          {documentKindLabel(doc.kind)}
                        </Badge>
                      </div>
                      <p className="break-words text-xs text-muted-foreground">
                        {uploaderLabel(doc)} · {doc.exam_date ? `exame de ${formatDate(doc.exam_date)} · ` : ""}enviado em {formatDate(doc.uploaded_at)} ·{" "}
                        {formatFileSize(doc.file_size_bytes)}
                      </p>
                      {doc.uploaded_by_role === "professional" ? (
                        <p className="text-xs text-muted-foreground">
                          No app do paciente: {deliveryStatusText(deliveryByDoc.get(doc.id))}
                          {deliveryByDoc.get(doc.id)?.sent_by_name ? ` · por ${deliveryByDoc.get(doc.id)?.sent_by_name}` : ""}
                        </p>
                      ) : null}
                    </div>
                  </div>
                  <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2" data-testid="doc-actions">
                  <Select
                    value={isDocumentKind(doc.kind) ? doc.kind : "other"}
                    onValueChange={(v) => {
                      // virar exame pede nome e data antes de gravar: a lista nunca mostra o nome do arquivo
                      if (v === "exam") {
                        setExam({ docId: doc.id, toExam: true, name: doc.exam_name ?? "", date: doc.exam_date ?? "" });
                        return;
                      }
                      updateKind.mutate(
                        { id: doc.id, kind: v },
                        { onError: () => setNotice({ tone: "error", text: "Não foi possível trocar o tipo do documento." }) },
                      );
                    }}
                    disabled={updateKind.isPending}
                  >
                    <SelectTrigger className="h-8 w-32 text-xs" aria-label={`Tipo do documento ${documentTitle(doc, "")}`.trim()}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {(Object.keys(KIND_LABELS) as PatientDocumentKind[]).map((k) => (
                        <SelectItem key={k} value={k}>
                          {KIND_LABELS[k]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {doc.kind === "exam" ? (
                    <Button variant="outline" size="sm" className="shrink-0" onClick={() => setExam({ docId: doc.id, name: doc.exam_name ?? "", date: doc.exam_date ?? "" })}>
                      <Pencil className="h-4 w-4" />
                      {doc.exam_name && doc.exam_date ? "Editar nome e data" : "Informar nome e data"}
                    </Button>
                  ) : null}
                  <Button
                    variant="outline"
                    size="sm"
                    className="shrink-0"
                    onClick={() => openDocument(doc)}
                    disabled={openingId === doc.id}
                  >
                    {openingId === doc.id ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <ExternalLink className="h-4 w-4" />
                    )}
                    Abrir
                  </Button>
                  {doc.uploaded_by_role === "professional"
                    ? (() => {
                        const d = deliveryByDoc.get(doc.id);
                        const st = deliveryStatus(d);
                        const kind: DeliveryKind = doc.kind === "report" ? "relatorio" : "documento";
                        const allowed = canSendKind(kind, perms, Boolean(professional?.id));
                        if (d && st !== "retirado") {
                          return (
                            <Button variant="outline" size="sm" className="shrink-0" disabled={busyDoc === doc.id} onClick={() => withdraw(d.id, doc.id)}>
                              {busyDoc === doc.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Undo2 className="h-4 w-4" />}
                              Retirar do app
                            </Button>
                          );
                        }
                        return (
                          <Button size="sm" className="shrink-0" disabled={!allowed || busyDoc === doc.id} onClick={() => sendToPatient(doc)}>
                            {busyDoc === doc.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                            {st === "retirado" ? "Enviar de novo" : "Enviar ao paciente"}
                          </Button>
                        );
                      })()
                    : null}
                  </div>
                </CardHeader>
              </Card>
            ))}
          </div>
        </AsyncSection>
      </section>

      {/* ── Seção 2: LEGADO — laudos anexados às avaliações (body_assessments), SÓ LEITURA ── */}
      <section className="space-y-4">
        <div>
          <h3 className="text-sm font-semibold">Laudos das avaliações</h3>
          <p className="text-xs text-muted-foreground">
            Arquivos anexados às avaliações corporais (DEXA, bioimpedância). Somente leitura.
          </p>
        </div>

        <AsyncSection
          isLoading={legacy.isLoading}
          isError={legacy.isError}
          isEmpty={!legacy.data || legacy.data.length === 0}
          onRetry={() => legacy.refetch()}
          emptyIcon={FileText}
          emptyTitle="Sem laudos anexados"
          emptyDescription="Laudos anexados às avaliações do paciente aparecerão aqui."
        >
          <div className="space-y-3">
            {(legacy.data ?? []).map((doc) => (
              <Card key={doc.id}>
                <CardHeader className="flex-row items-center justify-between space-y-0 gap-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <span
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground"
                      aria-hidden
                    >
                      <FileText className="h-5 w-5" />
                    </span>
                    <div className="min-w-0">
                      <CardTitle className="truncate text-base">{laudoTitle(doc.method)}</CardTitle>
                      <p className="text-xs text-muted-foreground">
                        {doc.assessed_at ? formatDate(doc.assessed_at) : "Sem data"}
                      </p>
                    </div>
                  </div>
                  {isSafeDocumentUrl(doc.document_url) ? (
                    <Button asChild variant="outline" size="sm" className="shrink-0">
                      <a href={doc.document_url!} target="_blank" rel="noopener noreferrer">
                        Abrir documento
                      </a>
                    </Button>
                  ) : (
                    // Esquema fora da allowlist → não viramos um link clicável (XSS/phishing).
                    <span className="shrink-0 text-xs text-muted-foreground">Documento indisponível</span>
                  )}
                </CardHeader>
                {doc.body_fat_pct != null || doc.weight != null ? (
                  <CardContent className="flex gap-6 pt-0 text-sm text-muted-foreground">
                    {doc.weight != null ? <span>Peso: {formatNumber(Number(doc.weight), 1)} kg</span> : null}
                    {doc.body_fat_pct != null ? <span>% Gordura: {formatNumber(Number(doc.body_fat_pct), 1)}%</span> : null}
                  </CardContent>
                ) : null}
              </Card>
            ))}
          </div>
        </AsyncSection>
      </section>
    </div>
  );
}
