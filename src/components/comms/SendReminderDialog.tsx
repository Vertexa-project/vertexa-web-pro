// Enviar lembrete (Quadro #2114 · E8): o profissional escolhe app, e-mail ou os dois. Usado no cronograma, na Secretária e na caixa do paciente.
// E-mail só com e-mail cadastrado E aceite (o servidor repete a regra). Recepção manda o texto padrão da clínica (sem conteúdo clínico).
import { useEffect, useMemo, useState } from "react";
import { Loader2 } from "lucide-react";

import { EmailModeNotice } from "./EmailModeNotice";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { useCommSettings, usePatientContact, useSendCommunication } from "@/hooks/useCommunications";
import {
  BLOCK_TEXT, COMM_TOKENS, DEFAULT_COMM_TEMPLATE, MAX_COMM_BODY, NO_DATE_COMM_TEMPLATE, PENDING_COMM_TEMPLATE, channelOptions, defaultChannels, renderCommTemplate, resolveChannels, validateBody,
  type CommChannel, type CommSource,
} from "@/lib/domain/communication";

export interface SendReminderDialogProps {
  patientId: string;
  patientName: string;
  clinicId: string | null;
  source: CommSource;
  refId?: string | null;
  /** AAAA-MM-DD do compromisso ({data}). Sem data, a tela pede (lembrete manual). */
  dateIso?: string | null;
  /** O que está sendo lembrado ("D30 · Reavaliação e exames"), só para a equipe se situar. */
  context?: string | null;
  onClose: () => void;
}

export function SendReminderDialog({ patientId, patientName, clinicId, source, refId, dateIso, context, onClose }: SendReminderDialogProps) {
  const contact = usePatientContact(patientId);
  const settings = useCommSettings(clinicId);
  const send = useSendCommunication();
  const [channels, setChannels] = useState<CommChannel[] | null>(null);
  const [body, setBody] = useState<string | null>(null);
  const [date, setDate] = useState(dateIso ?? "");
  const [result, setResult] = useState<{ lines: string[]; ok: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const clinical = settings.data?.clinical ?? false;
  const usesPendingText = source === "secretary" && settings.data?.custom_template !== true;
  // Sem data não há compromisso a citar. Quem não é clínico manda o texto do servidor, então a prévia dele não muda.
  const template = settings.data?.template?.trim() || DEFAULT_COMM_TEMPLATE;
  const noDate = clinical && source === "manual" && !date && template.includes("{data}");
  const rendered = useMemo(
    () => renderCommTemplate(usesPendingText ? PENDING_COMM_TEMPLATE : noDate ? NO_DATE_COMM_TEMPLATE : template, { name: patientName, dateIso: date || null, clinic: settings.data?.clinic_name }),
    [settings.data, usesPendingText, noDate, template, patientName, date],
  );
  useEffect(() => { if (contact.data && channels === null) setChannels(defaultChannels(contact.data)); }, [contact.data, channels]);
  // O texto acompanha o modelo até o profissional mexer nele.
  const text = body ?? rendered;

  const loading = contact.isLoading || settings.isLoading;
  const opts = contact.data ? channelOptions(contact.data) : [];
  const selected = channels ?? [];
  const toggle = (c: CommChannel) => setChannels((cur) => ((cur ?? []).includes(c) ? (cur ?? []).filter((x) => x !== c) : [...(cur ?? []), c]));

  const submit = () => {
    setError(null);
    if (!contact.data) return;
    const { send: toSend } = resolveChannels(selected, contact.data);
    if (toSend.length === 0) { setError("Escolha ao menos um canal disponível."); return; }
    const invalid = clinical ? validateBody(text) : null;
    if (invalid) { setError(invalid); return; }
    send.mutate(
      { patientId, channels: toSend, body: text, subject: null, source, refId: refId ?? null, dateIso: date || null },
      { onSuccess: (r) => setResult(r), onError: () => setError("Não foi possível enviar agora. Tente novamente.") },
    );
  };

  return (
    <Dialog open onOpenChange={(o) => { if (!o && !send.isPending) onClose(); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Enviar lembrete</DialogTitle>
          <DialogDescription className="break-words">{patientName}{context ? ` · ${context}` : ""}</DialogDescription>
        </DialogHeader>
        <DialogBody className="min-w-0 space-y-4">
          {result ? (
            <div role="status" className="min-w-0 space-y-1 text-sm" data-testid="envio-resultado">
              {result.lines.map((l) => <p key={l} className="break-words">{l}</p>)}
              <p className="text-muted-foreground">Fica registrado na aba Comunicações do paciente.</p>
            </div>
          ) : loading ? (
            <Skeleton className="h-24 w-full" />
          ) : contact.isError || settings.isError || !contact.data ? (
            <p className="text-sm text-destructive" role="alert">Não foi possível carregar o contato do paciente.</p>
          ) : (
            <>
              <fieldset className="min-w-0 space-y-2">
                <legend className="text-sm font-medium text-foreground">Por onde enviar</legend>
                <div className="flex min-w-0 flex-wrap gap-x-5 gap-y-2">
                  {opts.map((o) => (
                    <label key={o.channel} className={`flex min-w-0 items-center gap-2 text-sm ${o.available ? "" : "text-muted-foreground"}`}>
                      <input type="checkbox" className="h-4 w-4 accent-primary" checked={selected.includes(o.channel)} disabled={!o.available} onChange={() => toggle(o.channel)} />
                      <span>{o.label}</span>
                    </label>
                  ))}
                </div>
                {opts.filter((o) => !o.available).map((o) => (
                  <p key={o.channel} className="break-words text-xs text-muted-foreground">{o.label}: {BLOCK_TEXT[o.reason as keyof typeof BLOCK_TEXT]}</p>
                ))}
              </fieldset>
              {selected.includes("email") ? <EmailModeNotice clinicId={clinicId} /> : null}
              {!dateIso && !usesPendingText ? (
                <div className="min-w-0 space-y-1">
                  <Label htmlFor="comm-date">Data do compromisso (entra no texto)</Label>
                  <Input id="comm-date" type="date" className="w-auto max-w-full" value={date} onChange={(e) => setDate(e.target.value)} />
                </div>
              ) : null}
              <div className="min-w-0 space-y-1">
                <Label htmlFor="comm-body">Mensagem</Label>
                {clinical ? (
                  <>
                    <Textarea id="comm-body" rows={5} maxLength={MAX_COMM_BODY} value={text} onChange={(e) => setBody(e.target.value)} />
                    <p className="break-words text-xs text-muted-foreground">Modelo da clínica com {COMM_TOKENS.join(", ")} já preenchidos. Pode editar antes de enviar.</p>
                  </>
                ) : (
                  <>
                    <p id="comm-body" className="min-w-0 break-words rounded-md border bg-muted/40 p-3 text-sm" data-testid="texto-padrao">{rendered}</p>
                    <p className="break-words text-xs text-muted-foreground">Texto padrão da clínica, sem informação de saúde.</p>
                  </>
                )}
              </div>
              {error ? <p className="text-sm text-destructive" role="alert">{error}</p> : null}
            </>
          )}
        </DialogBody>
        <DialogFooter className="flex-wrap">
          <Button variant="ghost" onClick={onClose} disabled={send.isPending}>{result ? "Fechar" : "Cancelar"}</Button>
          {!result ? (
            <Button onClick={submit} disabled={loading || send.isPending || !contact.data || selected.length === 0}>
              {send.isPending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}Enviar
            </Button>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
