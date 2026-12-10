import { useState } from "react";
import { Loader2, MessageSquareText, Send } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { useMessageHistory, useQuickMessages, useQuickMutations } from "@/hooks/useAgendaMessages";
import { agendaErrorText, whenBR } from "@/lib/domain/agendaOnline";
import { historyStatusText, kindLabel, previewMessage, quickResultText, type MsgHistoryEntry } from "@/lib/domain/agendaMessages";

const tone = (s: MsgHistoryEntry["status"]) => (s === "failed" || s === "not_sent" ? "destructive" : s === "sent" ? "success" : s === "scheduled" ? "info" : "muted");

function QuickDialog({ appointmentId, clinicId, open, onOpenChange }: { appointmentId: string; clinicId: string; open: boolean; onOpenChange: (o: boolean) => void }) {
  const quick = useQuickMessages(clinicId, open);
  const { send } = useQuickMutations(clinicId);
  const [templateId, setTemplateId] = useState("");
  const [app, setApp] = useState(true);
  const [email, setEmail] = useState(true);
  const [msg, setMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const items = (quick.data?.items ?? []).filter((t) => t.active);
  const chosen = items.find((t) => t.id === templateId) ?? null;

  function submit() {
    setMsg(null);
    if (!chosen) return setMsg({ kind: "error", text: "Escolha um modelo." });
    const channels: Array<"app" | "email"> = [...(app ? ["app" as const] : []), ...(email ? ["email" as const] : [])];
    if (channels.length === 0) return setMsg({ kind: "error", text: "Escolha ao menos um canal." });
    send.mutate({ appointmentId, templateId: chosen.id, channels }, {
      onSuccess: (r) => setMsg({ kind: "ok", text: quickResultText(r) }),
      onError: (e) => setMsg({ kind: "error", text: agendaErrorText(e) }),
    });
  }
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!send.isPending) { if (!o) { setMsg(null); setTemplateId(""); } onOpenChange(o); } }}>
      <DialogContent className="max-w-[calc(100vw-1.5rem)] sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Mensagem rápida</DialogTitle>
          <DialogDescription>Escolha um modelo da clínica. O aviso vai para o paciente desta consulta, com os dados dela.</DialogDescription>
        </DialogHeader>
        <DialogBody className="min-w-0 space-y-4">
          {quick.isLoading ? <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status"><Loader2 className="h-4 w-4 animate-spin" aria-hidden />Carregando modelos…</p>
            : items.length === 0 ? <p className="text-sm text-muted-foreground">Nenhum modelo ativo. O administrador ou o gestor cadastra os modelos em Agenda › Mensagens automáticas.</p>
            : (
              <>
                <div className="space-y-1.5">
                  <Label htmlFor="qm-template">Modelo</Label>
                  <select id="qm-template" value={templateId} onChange={(e) => { setTemplateId(e.target.value); setMsg(null); }} className="h-10 w-full min-w-0 rounded-md border border-input bg-background px-3 text-sm">
                    <option value="">Escolha…</option>
                    {items.map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}
                  </select>
                </div>
                {chosen ? (
                  <div className="min-w-0 space-y-1 rounded-md border bg-muted/40 p-3">
                    <p className="text-xs font-medium text-muted-foreground">Prévia (o nome, a data e o local reais entram ao enviar)</p>
                    <p className="min-w-0 break-words text-sm" data-testid="previa">{previewMessage(chosen.body)}</p>
                  </div>
                ) : null}
                <fieldset className="space-y-2">
                  <legend className="text-sm font-medium">Enviar por</legend>
                  <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4 accent-[hsl(24_95%_53%)]" checked={app} onChange={(e) => setApp(e.target.checked)} />Aviso no app</label>
                  <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4 accent-[hsl(24_95%_53%)]" checked={email} onChange={(e) => setEmail(e.target.checked)} />E-mail</label>
                </fieldset>
              </>
            )}
          {msg ? <p role={msg.kind === "error" ? "alert" : "status"} className={msg.kind === "error" ? "text-sm text-destructive" : "min-w-0 break-words text-sm text-foreground"}>{msg.text}</p> : null}
        </DialogBody>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={send.isPending}>Fechar</Button>
          {items.length > 0 ? <Button type="button" onClick={submit} disabled={send.isPending}>{send.isPending ? <Loader2 className="animate-spin" aria-hidden /> : <Send aria-hidden />}Enviar mensagem</Button> : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Na consulta: histórico das mensagens (tipo, canal, quando, simulado/enviado) e o botão Mensagem rápida (modelos da clínica). */
export function AppointmentMessagesPanel({ appointmentId, clinicId }: { appointmentId: string; clinicId: string }) {
  const history = useMessageHistory(appointmentId);
  const [open, setOpen] = useState(false);
  const rows = history.data ?? [];
  return (
    <section className="min-w-0 space-y-2 rounded-lg border p-3" aria-label="Mensagens ao paciente" data-testid="painel-mensagens">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="flex items-center gap-2 text-sm font-medium text-foreground"><MessageSquareText className="h-4 w-4" aria-hidden />Mensagens ao paciente</span>
        <Button type="button" size="sm" variant="outline" onClick={() => setOpen(true)}><Send aria-hidden />Mensagem rápida</Button>
      </div>
      {history.isLoading ? <p className="flex items-center gap-2 text-xs text-muted-foreground" role="status"><Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />Carregando mensagens…</p>
        : history.isError ? <p className="text-xs text-destructive" role="alert">Não foi possível carregar as mensagens.</p>
        : rows.length === 0 ? <p className="text-xs text-muted-foreground">Nenhuma mensagem automática enviada ou agendada para esta consulta.</p>
        : (
          <ul className="min-w-0 space-y-1.5" aria-label="Mensagens da consulta">
            {rows.map((e, i) => (
              <li key={`${e.kind}-${e.channel}-${e.at}-${i}`} className="min-w-0 rounded-md bg-muted/40 px-2.5 py-1.5 text-xs">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="font-medium text-foreground">{kindLabel(e.kind)}</span>
                  <Badge tone={tone(e.status)}>{historyStatusText(e)}</Badge>
                  <span className="text-muted-foreground">{e.status === "scheduled" ? "para " : ""}{whenBR(e.at)}</span>
                </div>
                {e.by_name ? <p className="mt-0.5 text-muted-foreground">Enviada por {e.by_name}</p> : null}
                {e.error ? <p className="mt-0.5 break-words text-destructive">{e.error}</p> : null}
              </li>
            ))}
          </ul>
        )}
      <QuickDialog appointmentId={appointmentId} clinicId={clinicId} open={open} onOpenChange={setOpen} />
    </section>
  );
}
