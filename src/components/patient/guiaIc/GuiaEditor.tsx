// Editor do guia de IC (Quadro #3183): campos de "Meu plano individual" à esquerda, prévia do PDF à direita (no celular, abas Editar/Prévia).
// Regras: medicamento vem só da prescrição (aqui só se atualiza da prescrição); campo "a confirmar" fica destacado; Aprovar registra quem/quando
// e só então libera Baixar PDF e Enviar no WhatsApp; documento aprovado não se edita (nova versão).
import { AlertTriangle, CheckCircle2, Download, Loader2, MessageCircle, RefreshCw, Save, ShieldCheck, Smartphone } from "lucide-react";
import { useMemo, useState, type MutableRefObject } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DialogBody, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { useGuideDoc, useGuideFacts, useGuideLibrary, useGuideMutations } from "@/hooks/useGuiaIc";
import { useCurrentProfessional } from "@/hooks/useCurrentProfessional";
import { useSendPdf } from "@/hooks/useDeliveries";
import { sendErrorMessage } from "@/lib/domain/deliveries";
import { guideErrorMessage } from "@/lib/api/guiaIc";
import { guiaFileName, guiaWhatsappMessage } from "@/lib/domain/guiaIc";
import { downloadPdf, shareOnWhatsapp } from "@/lib/mealShare/shareFile";
import { cn } from "@/lib/utils";
import { CAMPO_ROTULO, PLANO_CAMPOS, type GuiaDoc, type PlanoCampo } from "../../../../supabase/functions/_shared/guiaIc/types";
import { atualizarMedicamentos, confirmarCampo, editarCampo, medLinha, validarDoc } from "../../../../supabase/functions/_shared/guiaIc/plano";
import { Field, TextInput } from "../mealShare/fields";
import { GuiaPreview } from "./GuiaPreview";

interface Props {
  docId: string;
  patientName: string;
  guard: MutableRefObject<() => boolean>;
  onOpenDoc: (id: string) => void;
}

export function GuiaEditor({ docId, patientName, guard, onOpenDoc }: Props) {
  const docQ = useGuideDoc(docId);
  const row = docQ.data ?? null;
  const libQ = useGuideLibrary(row?.model_key ?? null, row?.library_version);
  const factsQ = useGuideFacts(row?.patient_id ?? "", Boolean(row));
  const m = useGuideMutations(row?.patient_id ?? "");

  const professionalId = useCurrentProfessional().data?.id ?? null;
  const sendPdf = useSendPdf(row?.patient_id ?? "");

  // o que o profissional está editando; nulo = ainda igual ao salvo
  const [local, setLocal] = useState<GuiaDoc | null>(null);
  const [tab, setTab] = useState<"editar" | "previa">("editar");
  const [phone, setPhone] = useState("");
  const [busy, setBusy] = useState<null | "save" | "approve" | "download" | "whatsapp" | "app" | "version">(null);
  const [message, setMessage] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const locked = row?.status !== "rascunho";
  const doc = local ?? row?.content ?? null;
  const dirty = local != null;
  const cadastrado = factsQ.data?.medicamentos ?? null;
  const check = useMemo(() => (doc && libQ.data ? validarDoc(doc, libQ.data, cadastrado) : null), [doc, libQ.data, cadastrado]);

  guard.current = () => !dirty || window.confirm("Há alterações não salvas. Fechar mesmo assim?");

  if (docQ.isError || libQ.isError) {
    return <p role="alert" className="p-6 text-sm text-destructive">Não foi possível abrir o documento. Feche e tente de novo.</p>;
  }
  if (!row || !doc || !libQ.data) {
    return (
      <div className="flex items-center gap-2 p-6 text-sm text-muted-foreground" role="status">
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Abrindo o documento...
      </div>
    );
  }
  const lib = libQ.data;
  const update = (fn: (d: GuiaDoc) => GuiaDoc) => { setMessage(null); setLocal((cur) => fn(cur ?? row.content)); };

  const persist = async (): Promise<boolean> => {
    if (!local) return true;
    try {
      await m.save.mutateAsync({ id: row.id, content: local });
      await docQ.refetch();
      setLocal(null);
      return true;
    } catch (e) {
      setMessage({ kind: "error", text: guideErrorMessage(e) });
      return false;
    }
  };

  const onSave = async () => {
    setBusy("save"); setMessage(null);
    if (await persist()) setMessage({ kind: "ok", text: "Rascunho salvo." });
    setBusy(null);
  };

  const onApprove = async () => {
    setBusy("approve"); setMessage(null);
    if (await persist()) {
      try {
        await m.approve.mutateAsync(row.id);
        await docQ.refetch();
        setMessage({ kind: "ok", text: "Documento aprovado. Já pode baixar ou enviar." });
      } catch (e) {
        setMessage({ kind: "error", text: guideErrorMessage(e) });
      }
    }
    setBusy(null);
  };

  const onNewVersion = async () => {
    setBusy("version"); setMessage(null);
    try { onOpenDoc(await m.newVersion.mutateAsync(row.id)); } catch (e) { setMessage({ kind: "error", text: guideErrorMessage(e) }); }
    setBusy(null);
  };

  const exportPdf = async (kind: "download" | "whatsapp") => {
    if (locked && row.status !== "aprovado") return;
    setBusy(kind); setMessage(null);
    try {
      const { buildGuiaIcPdf } = await import("@/lib/pdf/guiaIc/generateGuiaIcPdf");
      const blob = await buildGuiaIcPdf({ doc: row.content, lib, docId: row.id, version: row.version });
      const fileName = guiaFileName(patientName, row.version);
      const res = kind === "download" ? downloadPdf(blob, fileName)
        : await shareOnWhatsapp(blob, fileName, { patientName, phone: phone || null, message: guiaWhatsappMessage(patientName), title: "Guia de insuficiência cardíaca" });
      if ("cancelled" in res && res.cancelled) setMessage({ kind: "ok", text: "Compartilhamento cancelado." });
      else if ("channel" in res) {
        await m.exported.mutateAsync({ id: row.id, channel: res.channel }).catch(() => undefined);
        setMessage({ kind: "ok", text: kind === "download" ? "PDF baixado." : res.via === "share" ? "PDF enviado para o compartilhamento do aparelho." : "PDF baixado e WhatsApp aberto. Anexe o arquivo à conversa." });
      }
    } catch {
      setMessage({ kind: "error", text: "Não foi possível gerar o PDF. Tente de novo." });
    }
    setBusy(null);
  };

  const sendToApp = async () => {
    if (row.status !== "aprovado" || !professionalId) return;
    setBusy("app"); setMessage(null);
    try {
      const { buildGuiaIcPdf } = await import("@/lib/pdf/guiaIc/generateGuiaIcPdf");
      const blob = await buildGuiaIcPdf({ doc: row.content, lib, docId: row.id, version: row.version });
      try {
        await sendPdf.mutateAsync({ patientId: row.patient_id, professionalId, blob, fileName: guiaFileName(patientName, row.version), kind: "documento", title: lib.modelo.titulo });
        await m.exported.mutateAsync({ id: row.id, channel: "share" }).catch(() => undefined);
        setMessage({ kind: "ok", text: "Enviado. Está em Documentos, no app do paciente." });
      } catch (e) { setMessage({ kind: "error", text: sendErrorMessage(e, "documento") }); }
    } catch { setMessage({ kind: "error", text: "Não foi possível gerar o PDF. Tente de novo." }); }
    setBusy(null);
  };

  const pending = check ? [...check.bloqueios, ...check.erros] : [];
  const canApprove = !locked && check?.ok === true && busy === null;

  return (
    <>
      <DialogHeader className="pr-14">
        <DialogTitle className="flex flex-wrap items-center gap-2">
          {lib.modelo.nome}
          <Badge tone="outline">Versão {row.version}</Badge>
          <Badge tone={row.status === "aprovado" ? "success" : "muted"}>{row.status === "aprovado" ? "Aprovado" : row.status === "substituido" ? "Substituído" : "Rascunho"}</Badge>
          {row.mode === "demo" ? <Badge tone="outline" data-testid="guia-demo">Modo demonstração: sem a IA real</Badge> : null}
        </DialogTitle>
        <DialogDescription>
          Confira o plano individual de {patientName}. Nada vai ao paciente antes da sua aprovação.
        </DialogDescription>
        <div className="mt-3 grid grid-cols-2 gap-1 rounded-md bg-muted p-1 lg:hidden" role="tablist" aria-label="Editar ou ver a prévia">
          {(["editar", "previa"] as const).map((t) => (
            <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => setTab(t)} className={cn("h-9 rounded text-sm font-medium", tab === t ? "bg-background shadow-sm" : "text-muted-foreground")}>
              {t === "editar" ? "Editar" : "Prévia"}
            </button>
          ))}
        </div>
      </DialogHeader>

      <DialogBody className="min-h-0 overflow-hidden p-0">
        <div className="grid h-full min-h-0 lg:grid-cols-[minmax(0,1fr)_26rem]">
          <div className={cn("min-h-0 space-y-4 overflow-y-auto px-3 py-4 sm:px-6", tab === "editar" ? "block" : "hidden lg:block")} data-testid="guia-editor">
            {pending.length > 0 && !locked ? (
              <section aria-label="Pendências" className="rounded-md border border-diet/60 bg-diet-bg px-3 py-2 text-sm dark:bg-diet-bg/30" data-testid="guia-pendencias">
                <p className="flex items-center gap-1.5 font-medium"><AlertTriangle className="h-4 w-4" aria-hidden /> Falta antes de aprovar</p>
                <ul className="mt-1 list-disc space-y-0.5 pl-5">{pending.map((p) => <li key={p}>{p}</li>)}</ul>
              </section>
            ) : null}
            {doc.pendencias.length > 0 ? (
              <section aria-label="Lista de pendências do documento" className="rounded-md bg-muted px-3 py-2 text-sm" data-testid="guia-lista-pendencias">
                <p className="font-medium">Pendências do documento</p>
                <ul className="mt-1 list-disc space-y-0.5 pl-5 text-muted-foreground">{doc.pendencias.map((p) => <li key={p}>{p}</li>)}</ul>
              </section>
            ) : null}
            {locked && row.status === "aprovado" ? (
              <p role="status" className="flex items-center gap-2 rounded-md bg-muted px-3 py-2 text-sm"><ShieldCheck className="h-4 w-4" aria-hidden /> Aprovado: para mudar algo, crie uma nova versão.</p>
            ) : null}

            <section className="space-y-3" aria-label="Meu plano individual">
              <h3 className="text-base font-semibold">Meu plano individual</h3>
              {PLANO_CAMPOS.map((k) => (
                <CampoEditor key={k} k={k} doc={doc} locked={locked} onChange={(v) => update((d) => editarCampo(d, k, v))} onConfirm={(c) => update((d) => confirmarCampo(d, k, c))} />
              ))}
              {!locked && cadastrado ? (
                <Button type="button" variant="outline" size="sm" onClick={() => update((d) => atualizarMedicamentos(d, cadastrado))}>
                  <RefreshCw className="h-4 w-4" aria-hidden /> Atualizar medicamentos da prescrição
                </Button>
              ) : null}
            </section>

            {row.status === "aprovado" ? (
              <section className="space-y-2" aria-label="Enviar">
                <h3 className="text-base font-semibold">Enviar</h3>
                <Field label="WhatsApp do paciente (opcional, só para abrir a conversa)" className="max-w-sm">
                  <TextInput inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="(98) 99999-0000" aria-label="WhatsApp do paciente" />
                </Field>
                <p className="text-xs text-muted-foreground">Se o aparelho aceitar, o PDF vai direto para o compartilhamento. Senão, o PDF é baixado e o WhatsApp abre com uma mensagem para você anexar o arquivo.</p>
              </section>
            ) : null}
            <HistoryNote row={row} />
          </div>

          <div className={cn("min-h-0 overflow-y-auto border-l bg-muted/40 px-3 py-4", tab === "previa" ? "block" : "hidden lg:block")} data-testid="guia-preview-col">
            <GuiaPreview doc={doc} lib={lib} docId={row.id} version={row.version} active={tab} />
          </div>
        </div>
      </DialogBody>

      <DialogFooter className="flex-col items-stretch gap-2 px-3 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <div className="min-w-0 sm:flex-1" aria-live="polite">
          {message ? (
            <p role={message.kind === "error" ? "alert" : "status"} className={cn("text-sm", message.kind === "error" ? "text-destructive" : "text-success")}>{message.text}</p>
          ) : dirty ? <p className="text-xs text-muted-foreground">Alterações não salvas.</p> : null}
        </div>
        <div className="grid grid-cols-2 gap-2 sm:flex">
          {!locked ? (
            <>
              <Button type="button" variant="outline" onClick={onSave} disabled={busy !== null || !dirty}>
                {busy === "save" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />} Salvar rascunho
              </Button>
              <Button type="button" onClick={onApprove} disabled={!canApprove} title={canApprove ? undefined : "Resolva as pendências para aprovar"}>
                {busy === "approve" ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />} Aprovar
              </Button>
            </>
          ) : null}
          {row.status === "aprovado" ? (
            <>
              <Button type="button" variant="outline" onClick={() => exportPdf("download")} disabled={busy !== null}>
                {busy === "download" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />} Baixar PDF
              </Button>
              <Button type="button" variant="outline" onClick={() => void sendToApp()} disabled={busy !== null || !professionalId}>
                {busy === "app" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Smartphone className="h-4 w-4" />} Enviar ao app
              </Button>
              <Button type="button" onClick={() => exportPdf("whatsapp")} disabled={busy !== null}>
                {busy === "whatsapp" ? <Loader2 className="h-4 w-4 animate-spin" /> : <MessageCircle className="h-4 w-4" />} Enviar no WhatsApp
              </Button>
              <Button type="button" variant="ghost" onClick={onNewVersion} disabled={busy !== null} className="col-span-2 sm:col-span-1">
                {busy === "version" ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Nova versão
              </Button>
            </>
          ) : null}
        </div>
      </DialogFooter>
    </>
  );
}

function HistoryNote({ row }: { row: { generated_at: string; approved_at: string | null; ai_model: string | null; prompt_version: string; library_version: string; mode: string } }) {
  const f = (s: string) => new Date(s).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" });
  return (
    <p className="text-xs text-muted-foreground" data-testid="guia-registro">
      Registro: gerado em {f(row.generated_at)} ({row.mode === "demo" ? "demonstração" : `modelo ${row.ai_model ?? "IA"}`}, prompt {row.prompt_version}, biblioteca {row.library_version})
      {row.approved_at ? `; aprovado em ${f(row.approved_at)}` : "; ainda não aprovado"}.
    </p>
  );
}

function CampoEditor({ k, doc, locked, onChange, onConfirm }: { k: PlanoCampo; doc: GuiaDoc; locked: boolean; onChange: (v: string) => void; onConfirm: (c: boolean) => void }) {
  const c = doc.meu_plano_individual[k];
  const isMeds = k === "medicamentos";
  const value = isMeds ? doc.medicamentos_lista.map(medLinha).join("\n") : c.valor;
  const flagged = c.confirmar;
  return (
    <div className={cn("space-y-1.5 rounded-md border p-3", flagged && !locked ? "border-diet bg-diet-bg/60 dark:bg-diet-bg/20" : "")} data-testid={`campo-${k}`} data-confirmar={flagged ? "sim" : "nao"}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label htmlFor={`guia-${k}`} className="text-sm font-medium">{CAMPO_ROTULO[k]}</label>
        {flagged ? <Badge tone="warning">{c.valor.trim() ? "Conferir" : "A confirmar"}</Badge> : null}
      </div>
      <Textarea id={`guia-${k}`} value={value} readOnly={locked || isMeds} rows={isMeds ? Math.max(2, doc.medicamentos_lista.length) : 2}
        onChange={(e) => onChange(e.target.value)} className="min-h-[64px] text-base md:text-sm" placeholder={isMeds ? "Nenhum medicamento cadastrado" : "Escreva aqui"} />
      {isMeds ? <p className="text-xs text-muted-foreground">Vem só da prescrição cadastrada. Para mudar, altere a prescrição e use "Atualizar medicamentos da prescrição".</p> : null}
      {flagged && c.falta ? <p className="text-xs text-diet dark:text-diet">{c.falta}</p> : null}
      {!locked && c.valor.trim() ? (
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4" checked={!c.confirmar} onChange={(e) => onConfirm(e.target.checked)} /> Conferi este campo</label>
      ) : null}
      {c.origem !== "vazio" && c.valor.trim() ? <p className="text-xs text-muted-foreground">Origem: {c.origem === "prontuario" ? "prontuário" : c.origem === "ia" ? "texto do prontuário (IA)" : "digitado por você"}</p> : null}
    </div>
  );
}
