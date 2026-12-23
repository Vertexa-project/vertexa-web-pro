import { useQueryClient } from "@tanstack/react-query";
import { ClipboardPaste, FileUp, Loader2 } from "lucide-react";
import { useMemo, useRef, useState } from "react";

import { preloadPdfRenderer } from "./pdfRenderer";
import { SupplementConference } from "./SupplementConference";
import { GatedAction } from "../GatedAction";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useCurrentProfessional } from "@/hooks/useCurrentProfessional";
import { useDisciplinePermissions } from "@/hooks/useDisciplines";
import { useFinAccess } from "@/hooks/useFin";
import { friendlyDocReadError, readSupplementsFile, readSupplementsText, warmDocReader } from "@/lib/api/docRead";
import { ConferenceBlockedError } from "@/lib/api/docImportConfirm";
import { getDocumentSignedUrl, removeDocumentObject, uploadPatientDocumentObject } from "@/lib/api/documents";
import { confirmSupplementImport, discardSupplementImport, freshApplyProgress, type ApplyProgress } from "@/lib/api/supplementImportApply";
import { isDisciplineDenied, writeDeniedMessage } from "@/lib/domain/disciplines";
import { IMPORT_ACCEPT, prepareImportFile } from "@/lib/domain/docImportFile";
import {
  initSupplementImport, planImport, SUPPLEMENT_DONE_PDF, SUPPLEMENT_DONE_TEXT, SUPPLEMENT_IMPORT_LABEL, SUPPLEMENT_PASTE_LABEL, supplementImportAccess,
  type ImportState, type SuppReadResult,
} from "@/lib/domain/supplementImport";
import { MAX_PASTED_TEXT } from "../../../../supabase/functions/_shared/docread/supplements";
import { qk } from "@/lib/queryKeys";
import { todayIsoBR } from "@/lib/domain/stockMoves";
import type { PatientDetail, Supplement } from "@/types/db";

interface Session {
  readId: string;
  /** null = texto colado. */
  path: string | null;
  fileName: string | null;
  mime: string | null;
  size: number | null;
  result: SuppReadResult;
  state: ImportState;
  previewUrl: string | null;
  isImage: boolean;
  pdfBytes: ArrayBuffer | null;
  docText: string | null;
}

function uploadErrorMessage(e: unknown): string {
  const m = e instanceof Error ? e.message : "";
  if (/Formato n|muito grande|vazio|HEIC/i.test(m)) return m;
  return "Não foi possível enviar o arquivo. Verifique sua permissão e tente de novo.";
}

/**
 * Aba Suplementos: importar de PDF/foto ou colar o texto da prescrição. Nada vai para a lista antes de o profissional conferir
 * e confirmar; Recepção/Financeiro/Estoquista nem veem o botão, e sem a disciplina de suplementos ele fica travado com o motivo.
 */
export function SupplementImportSection({ patient, existing }: { patient: PatientDetail; existing: readonly Supplement[] }) {
  const qc = useQueryClient();
  const { data: me, isLoading: meLoading } = useCurrentProfessional();
  const { perms, isLoading: permLoading } = useDisciplinePermissions();
  const { access, isLoading: accLoading } = useFinAccess(me?.clinicId ?? null);
  const gate = supplementImportAccess(perms, access.isAdmin, access.roles.map((r) => r.role), meLoading || permLoading || accLoading);

  const fileRef = useRef<HTMLInputElement>(null);
  const progress = useRef<ApplyProgress>(freshApplyProgress());
  const [session, setSession] = useState<Session | null>(null);
  const [reading, setReading] = useState<string | null>(null);
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasted, setPasted] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const today = todayIsoBR();

  const planned = useMemo(() => (session ? planImport(session.result, session.state, existing, today) : []), [session, existing, today]);

  if (!gate.visible) return null;

  const patchState = (state: ImportState) => setSession((cur) => (cur ? { ...cur, state } : cur));

  async function onPick(file: File | undefined) {
    if (!file) return;
    setError(null);
    setDone(null);
    setReading(file.name);
    let path: string | null = null;
    try {
      const ready = await prepareImportFile(file);
      path = await uploadPatientDocumentObject(patient.id, ready);
      const isImage = ready.type.startsWith("image/");
      const [answer, previewUrl, pdfBytes] = await Promise.all([
        readSupplementsFile(patient.id, path),
        getDocumentSignedUrl(path).catch(() => null),
        ready.type !== "application/pdf" || typeof ready.arrayBuffer !== "function" ? Promise.resolve(null) : ready.arrayBuffer().catch(() => null),
      ]);
      progress.current = freshApplyProgress();
      setSession({ readId: answer.read_id, path, fileName: ready.name, mime: ready.type || null, size: ready.size, result: answer.result, state: initSupplementImport(answer.result, today), previewUrl, isImage, pdfBytes, docText: answer.doc_text ?? null });
    } catch (e) {
      if (path) void removeDocumentObject(path);
      setError(path ? friendlyDocReadError(e instanceof Error ? e.message : "") : uploadErrorMessage(e));
    } finally {
      setReading(null);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  async function onReadText() {
    const text = pasted.trim();
    if (!text) return setError("Cole o texto da suplementação antes de ler.");
    setError(null);
    setDone(null);
    setReading("o texto colado");
    try {
      const answer = await readSupplementsText(patient.id, text);
      progress.current = freshApplyProgress();
      setSession({ readId: answer.read_id, path: null, fileName: null, mime: null, size: null, result: answer.result, state: initSupplementImport(answer.result, today), previewUrl: null, isImage: false, pdfBytes: null, docText: text });
      setPasteOpen(false);
      setPasted("");
    } catch (e) {
      setError(friendlyDocReadError(e instanceof Error ? e.message : ""));
    } finally {
      setReading(null);
    }
  }

  async function onConfirm() {
    if (!session) return;
    setBusy(true);
    setError(null);
    try {
      const out = await confirmSupplementImport({
        patientId: patient.id, professionalId: me?.id ?? null, canWrite: gate.canWrite, readId: session.readId, path: session.path, mime: session.mime, size: session.size,
        result: session.result, state: session.state, planned, today,
      }, progress.current);
      void qc.invalidateQueries({ queryKey: qk.patientSupplements(patient.id) });
      const base = session.path ? SUPPLEMENT_DONE_PDF : SUPPLEMENT_DONE_TEXT;
      const counts = `${out.created} ${out.created === 1 ? "criado" : "criados"}${out.replaced ? `, ${out.replaced} ${out.replaced === 1 ? "substituído" : "substituídos"}` : ""}${out.kept ? `, ${out.kept} ${out.kept === 1 ? "mantido como estava" : "mantidos como estavam"}` : ""}.`;
      setDone(`${counts} ${base}`);
      setSession(null);
      void out.traced.then((ok) => { if (!ok) setDone(`${counts} ${base} O registro de quem confirmou não chegou; avise o suporte.`); });
    } catch (e) {
      void qc.invalidateQueries({ queryKey: qk.patientSupplements(patient.id) });
      if (e instanceof ConferenceBlockedError) setError(e.message);
      else if (isDisciplineDenied(e)) setError(writeDeniedMessage(e, "supplements"));
      else if (progress.current.done.size > 0) setError("Alguns itens já foram criados, mas a gravação parou. Toque em Confirmar de novo: só o que falta será criado.");
      else setError("Não foi possível salvar. Nada foi alterado. Tente novamente.");
    } finally {
      setBusy(false);
    }
  }

  function onDiscard() {
    if (!session) return;
    // Fecha na hora: nada foi gravado na lista; o rastro e a remoção do arquivo seguem em segundo plano.
    const { readId, path } = session;
    setSession(null);
    setDone("Importação descartada. Nada foi salvo.");
    void discardSupplementImport(readId, path);
  }

  const locked = Boolean(reading) || Boolean(session);
  return (
    <div className="mb-4 space-y-3" data-testid="supplement-import">
      <div className="relative flex flex-wrap items-start gap-2">
        <GatedAction
          canEdit={gate.canWrite} disabled={locked} reason={gate.reason ?? ""} wrapperClassName="items-start" variant="outline" className="h-auto min-h-10 whitespace-normal"
          onClick={() => { warmDocReader(); void preloadPdfRenderer().catch(() => undefined); fileRef.current?.click(); }}
        >
          {reading && reading !== "o texto colado" ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <FileUp className="h-4 w-4" aria-hidden />}
          {SUPPLEMENT_IMPORT_LABEL}
        </GatedAction>
        <GatedAction canEdit={gate.canWrite} disabled={locked} reason={gate.reason ?? ""} wrapperClassName="items-start" variant="outline" className="h-auto min-h-10 whitespace-normal" onClick={() => { setPasteOpen((o) => !o); setError(null); }}>
          <ClipboardPaste className="h-4 w-4" aria-hidden />
          {SUPPLEMENT_PASTE_LABEL}
        </GatedAction>
        <input ref={fileRef} type="file" accept={IMPORT_ACCEPT} className="sr-only" aria-label={SUPPLEMENT_IMPORT_LABEL} data-testid="import-file-suplementos" onChange={(e) => void onPick(e.target.files?.[0])} />
      </div>

      {pasteOpen && !session ? (
        <div className="space-y-2 rounded-lg border p-3">
          <Label htmlFor="supimp-paste">Cole aqui a suplementação (receita, manipulado ou texto do ChatGPT)</Label>
          <Textarea
            id="supimp-paste" rows={6} maxLength={MAX_PASTED_TEXT} value={pasted} disabled={Boolean(reading)} onChange={(e) => setPasted(e.target.value)}
            placeholder={"Ex.: Creatina 5 g por dia, de manhã\nManipulado: Magnésio 300 mg + Taurina 500 mg, tomar 1 cápsula 2x ao dia por 60 dias"}
          />
          <div className="flex flex-wrap items-center justify-end gap-2">
            <Button type="button" variant="outline" className="h-auto min-h-10 whitespace-normal" disabled={Boolean(reading)} onClick={() => { setPasteOpen(false); setError(null); }}>Cancelar</Button>
            <Button type="button" disabled={Boolean(reading) || pasted.trim() === ""} onClick={() => void onReadText()}>
              {reading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
              Ler texto
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">Nada é salvo agora: primeiro você confere a lista lida.</p>
        </div>
      ) : null}

      {reading && reading !== "o texto colado" ? <p role="status" className="text-sm text-muted-foreground">Lendo o arquivo {reading}… Separando os suplementos. Pode levar até 1 minuto; deixe esta tela aberta.</p> : null}
      {done ? <p role="status" className="text-sm text-success">{done}</p> : null}
      {error && !session ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
      {session ? (
        <SupplementConference
          result={session.result} state={session.state} planned={planned} existing={existing} today={today} onChange={patchState}
          sourceLabel={session.fileName ? `do arquivo ${session.fileName}` : "do texto colado"} pasted={!session.fileName} previewUrl={session.previewUrl} isImage={session.isImage} pdfBytes={session.pdfBytes} docText={session.docText}
          busy={busy} error={error} onConfirm={() => void onConfirm()} onDiscard={onDiscard}
        />
      ) : null}
    </div>
  );
}
