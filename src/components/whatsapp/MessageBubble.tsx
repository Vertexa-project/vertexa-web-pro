import { useState } from "react";
import { AlertTriangle, Check, CheckCheck, Clock, FileText, Loader2, RotateCw } from "lucide-react";

import { Button } from "@/components/ui/button";
import { getWaMediaUrl, type WaMessage } from "@/lib/api/whatsapp";
import { messageStatusLabel, waErrorMessage } from "@/lib/domain/whatsapp";
import { cn } from "@/lib/utils";

function Ticks({ status }: { status: string }) {
  if (status === "read") return <CheckCheck className="h-3.5 w-3.5 text-info" aria-label="Lida" />;
  if (status === "delivered") return <CheckCheck className="h-3.5 w-3.5" aria-label="Entregue" />;
  if (status === "sent") return <Check className="h-3.5 w-3.5" aria-label="Enviada" />;
  if (status === "failed" || status === "uncertain") return <AlertTriangle className="h-3.5 w-3.5 text-destructive" aria-label={messageStatusLabel(status, "out")} />;
  return <Clock className="h-3.5 w-3.5" aria-label={messageStatusLabel(status, "out")} />;
}

/** Mídia recebida: abre por link temporário assinado (só quem atende), nunca por endereço público. */
function Media({ m }: { m: WaMessage }) {
  const [url, setUrl] = useState<string | null>(null);
  const [state, setState] = useState<"idle" | "loading" | "error">("idle");
  async function open() {
    setState("loading");
    try {
      const r = await getWaMediaUrl(m.id);
      setUrl(r.url);
      setState("idle");
    } catch {
      setState("error");
    }
  }
  const type = m.msg_type;
  if (url && type === "image") return <img src={url} alt="Imagem recebida" className="max-h-64 max-w-full rounded-md" />;
  if (url && type === "audio") return <audio src={url} controls preload="metadata" className="w-full max-w-[16rem]" />;
  if (url) return <a href={url} target="_blank" rel="noreferrer" className="text-sm underline">Abrir {m.media_name ?? "arquivo"}</a>;
  const label = type === "image" ? "Ver foto" : type === "audio" ? "Ouvir áudio" : type === "video" ? "Abrir vídeo" : `Abrir ${m.media_name ?? "documento"}`;
  return (
    <div className="space-y-1">
      <Button type="button" variant="outline" size="sm" onClick={open} disabled={state === "loading"}>
        {state === "loading" ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <FileText className="h-4 w-4" aria-hidden />}
        {label}
      </Button>
      {state === "error" ? <p className="text-xs text-destructive">{waErrorMessage("media_unavailable")}</p> : null}
    </div>
  );
}

export function MessageBubble({ m, onRetry }: { m: WaMessage; onRetry?: (id: string) => void }) {
  const mine = m.direction === "out";
  const hasMedia = m.media_state !== "none";
  const time = new Date(m.occurred_at).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  return (
    <div className={cn("flex", mine ? "justify-end" : "justify-start")}>
      <div
        data-testid={mine ? "wa-bubble-out" : "wa-bubble-in"}
        className={cn("max-w-[85%] space-y-1 rounded-2xl px-3 py-2 text-sm shadow-sm sm:max-w-[70%]", mine ? "rounded-br-sm bg-primary/10" : "rounded-bl-sm border bg-card")}
      >
        {m.template_name ? <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">Modelo · {m.template_name}</p> : null}
        {hasMedia ? <Media m={m} /> : null}
        {m.body ? <p className="whitespace-pre-wrap break-words">{m.body}</p> : null}
        <div className="flex items-center justify-end gap-1.5 text-[11px] text-muted-foreground">
          {mine && m.source === "celular" ? <span data-testid="wa-from-phone" className="rounded bg-muted px-1 py-px text-[10px] font-medium">pelo celular</span> : null}
          {mine && m.sent_by_name ? <span className="truncate">{m.sent_by_name}</span> : null}
          <span>{time}</span>
          {mine ? <Ticks status={m.status} /> : null}
        </div>
        {mine && (m.status === "failed" || m.status === "uncertain") ? (
          <div className="space-y-1 border-t pt-1 text-xs text-destructive">
            <p>{m.status === "uncertain" ? "Envio incerto: confira no celular da clínica antes de enviar de novo." : m.error ?? "A Meta não aceitou esta mensagem."}</p>
            {m.status === "failed" && onRetry ? (
              <Button type="button" variant="outline" size="sm" onClick={() => onRetry(m.id)}>
                <RotateCw className="h-3.5 w-3.5" aria-hidden /> Tentar de novo
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}
