import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Info, Loader2, Send } from "lucide-react";

import { MessageBubble } from "@/components/whatsapp/MessageBubble";
import { TemplateDialog } from "@/components/whatsapp/TemplateDialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { useRetryWaMessage, useSendWaText, useWaLeadActions, useWaMessages } from "@/hooks/useWhatsapp";
import { WaError, type WaLead } from "@/lib/api/whatsapp";
import { dayLabel, formatPhone, leadTitle, stageLabel, stageTone, waErrorMessage, windowInfo } from "@/lib/domain/whatsapp";

const MAX = 4096;

function errText(e: unknown): string {
  if (e instanceof WaError) return e.message && !e.message.startsWith("WA_") && e.message !== e.code ? e.message : waErrorMessage(e.code);
  return waErrorMessage(null);
}

export function ChatPane({ clinicId, lead, onBack, onDetails }: { clinicId: string; lead: WaLead; onBack: () => void; onDetails: () => void }) {
  const { data, isLoading, isError, refetch } = useWaMessages(lead.id);
  const send = useSendWaText(clinicId, lead.id);
  const retry = useRetryWaMessage(clinicId);
  const { read } = useWaLeadActions(lead.id);
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [tplOpen, setTplOpen] = useState(false);
  const pending = useRef<{ text: string; id: string } | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const win = windowInfo(lead.last_inbound_at);
  const ordered = useMemo(() => [...(data ?? [])].reverse(), [data]);
  const parts = text.trim().length > MAX ? Math.ceil(text.trim().length / MAX) : 1;

  useEffect(() => {
    if (lead.unread_count > 0) read.mutate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lead.id, lead.unread_count]);
  useEffect(() => { endRef.current?.scrollIntoView?.({ block: "end" }); }, [ordered.length, lead.id]);

  async function submit() {
    const t = text.trim();
    if (!t || send.isPending) return;
    // Mesma tentativa (texto igual a uma que falhou por rede) reaproveita o id: o servidor nunca dobra o envio.
    if (pending.current?.text !== t) pending.current = { text: t, id: crypto.randomUUID() };
    setError(null);
    try {
      await send.mutateAsync({ requestId: pending.current.id, text: t });
      pending.current = null;
      setText("");
    } catch (e) {
      setError(errText(e));
    }
  }

  return (
    <section className="flex min-h-0 min-w-0 flex-1 flex-col" aria-label="Conversa">
      <header className="flex items-center gap-2 border-b px-3 py-2.5">
        <Button type="button" variant="ghost" size="icon" className="lg:hidden" onClick={onBack} aria-label="Voltar para as conversas"><ArrowLeft className="h-5 w-5" /></Button>
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-sm font-semibold">{leadTitle(lead)}</h2>
          <p className="truncate text-xs text-muted-foreground">{formatPhone(lead.wa_id)}</p>
        </div>
        <Badge tone={stageTone(lead.stage)} className="hidden sm:inline-flex">{stageLabel(lead.stage)}</Badge>
        <Button type="button" variant="outline" size="sm" className="lg:hidden" onClick={onDetails}><Info className="h-4 w-4" aria-hidden /> Detalhes</Button>
      </header>

      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto bg-muted/30 px-3 py-3" data-testid="wa-thread">
        {isLoading ? <div className="space-y-2"><Skeleton className="h-10 w-2/3" /><Skeleton className="ml-auto h-10 w-1/2" /><Skeleton className="h-10 w-3/5" /></div> : null}
        {isError ? <p role="alert" className="text-sm text-destructive">Não foi possível carregar as mensagens. <button type="button" className="underline" onClick={() => refetch()}>Tentar de novo</button></p> : null}
        {!isLoading && !isError && ordered.length === 0 ? <p className="py-8 text-center text-sm text-muted-foreground">Nenhuma mensagem ainda.</p> : null}
        {ordered.map((m, i) => {
          const showDay = i === 0 || dayLabel(m.occurred_at) !== dayLabel(ordered[i - 1].occurred_at);
          return (
            <div key={m.id} className="space-y-2">
              {showDay ? <p className="py-1 text-center text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{dayLabel(m.occurred_at)}</p> : null}
              <MessageBubble m={m} onRetry={(id) => retry.mutate(id)} />
            </div>
          );
        })}
        <div ref={endRef} />
      </div>

      <footer className="space-y-2 border-t p-3">
        <p className={win.open ? "text-xs text-muted-foreground" : "text-xs font-medium text-warning-foreground"} data-testid="wa-window">{win.label}</p>
        {win.open ? (
          <div className="flex items-end gap-2">
            <Textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); void submit(); } }}
              placeholder="Escreva a resposta"
              aria-label="Mensagem"
              rows={2}
              className="min-h-[44px] flex-1 resize-none"
            />
            <Button type="button" onClick={submit} disabled={!text.trim() || send.isPending} aria-label="Enviar mensagem">
              {send.isPending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Send className="h-4 w-4" aria-hidden />}
              <span className="hidden sm:inline">Enviar</span>
            </Button>
          </div>
        ) : (
          <Button type="button" onClick={() => setTplOpen(true)} className="w-full sm:w-auto">Enviar modelo aprovado</Button>
        )}
        {win.open ? (
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
            <span>{parts > 1 ? `Texto grande: será enviado em ${parts} mensagens.` : "Ctrl+Enter envia."}</span>
            <button type="button" className="underline" onClick={() => setTplOpen(true)}>Enviar modelo em vez de texto</button>
          </div>
        ) : null}
        {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
      </footer>
      <TemplateDialog open={tplOpen} onOpenChange={setTplOpen} clinicId={clinicId} leadId={lead.id} leadName={lead.patient_name || lead.display_name || ""} />
    </section>
  );
}
