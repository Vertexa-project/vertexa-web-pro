// Aba "Comunicações" da ficha (Quadro #2114 · E8): uma caixa só com mensagens do app, lembretes e e-mails do paciente, o canal de cada um e o estado.
import { useState } from "react";
import { Mail, MessageSquare, Send, Smartphone } from "lucide-react";

import { EmailModeNotice } from "./EmailModeNotice";
import { SendReminderDialog } from "./SendReminderDialog";
import { ConsentRow } from "@/components/followup/ConsentRow";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useCommTimeline, usePatientContact, useResendEmail, useSetAcceptsEmail } from "@/hooks/useCommunications";
import { CHANNEL_LABEL, SOURCE_LABEL, STATUS_LABEL, STATUS_TONE, type TimelineItem } from "@/lib/domain/communication";
import { formatRelative } from "@/lib/domain/format";

function Item({ it, onResend, resending }: { it: TimelineItem; onResend: (id: string) => void; resending: boolean }) {
  const Icon = it.channel === "email" ? Mail : it.kind === "message" || it.channel === "whatsapp" ? MessageSquare : Smartphone;
  const head = it.kind === "message" ? (it.direction === "in" ? "Mensagem do paciente" : "Mensagem para o paciente") : (it.subject ?? "Lembrete");
  return (
    <li className="min-w-0 space-y-1 py-3" data-testid="comunicacao-item" data-channel={it.channel} data-status={it.status}>
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <Icon className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
        <span className="min-w-0 break-words text-sm font-medium text-foreground">{head}</span>
        <Badge tone="outline">{CHANNEL_LABEL[it.channel]}</Badge>
        <Badge tone={STATUS_TONE[it.status]}>{STATUS_LABEL[it.status]}</Badge>
      </div>
      <p className="min-w-0 break-words text-xs text-muted-foreground">
        <time dateTime={it.at} title={new Date(it.at).toLocaleString("pt-BR")}>{formatRelative(it.at)}</time> · {SOURCE_LABEL[it.source] ?? "Lembrete"}{it.by ? ` · ${it.by}` : ""}{it.to_email ? ` · para ${it.to_email}` : ""}
      </p>
      {it.body ? <p className="min-w-0 whitespace-pre-wrap break-words text-sm text-foreground">{it.body}</p> : <p className="text-xs italic text-muted-foreground">Conteúdo visível só para a equipe clínica.</p>}
      {it.status === "failed" ? (
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          {it.error ? <span className="min-w-0 break-words text-xs text-destructive">{it.error}</span> : null}
          {it.channel === "email" ? <Button size="sm" variant="outline" className="h-auto min-h-8 whitespace-normal" disabled={resending} onClick={() => onResend(it.id)}>Reenviar e-mail</Button> : null}
        </div>
      ) : null}
      {it.status === "pending" ? (
        <Button size="sm" variant="outline" className="h-auto min-h-8 whitespace-normal" disabled={resending} onClick={() => onResend(it.id)}>Enviar agora</Button>
      ) : null}
    </li>
  );
}

export function CommunicationsTab({ patientId, patientName, clinicId }: { patientId: string; patientName: string; clinicId: string | null }) {
  const { data, isLoading, isError, refetch } = useCommTimeline(patientId);
  const contact = usePatientContact(patientId);
  const accepts = useSetAcceptsEmail(patientId);
  const resend = useResendEmail(patientId);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const c = contact.data;

  return (
    <Card className="min-w-0" data-testid="comunicacoes">
      <CardHeader className="flex-row flex-wrap items-center justify-between gap-2 space-y-0">
        <CardTitle className="flex min-w-0 items-center gap-2 text-base">Comunicações</CardTitle>
        <Button size="sm" onClick={() => setOpen(true)}><Send className="h-4 w-4" aria-hidden />Enviar lembrete</Button>
      </CardHeader>
      <CardContent className="min-w-0 space-y-4">
        <EmailModeNotice clinicId={clinicId} />
        <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1 text-sm">
          <span className="min-w-0 break-words text-muted-foreground">{c?.email ? `E-mail: ${c.email}` : "Sem e-mail cadastrado"}</span>
          <label className="flex min-w-0 items-center gap-2">
            <input type="checkbox" className="h-4 w-4 accent-primary" checked={c?.accepts_email ?? true} disabled={!c || accepts.isPending}
              onChange={(e) => { setError(null); accepts.mutate(e.target.checked, { onError: () => setError("Não foi possível salvar. Tente novamente.") }); }} />
            <span>Aceita receber e-mail</span>
          </label>
        </div>
        <ConsentRow patientId={patientId} clinicId={clinicId} />
        {error ? <p className="text-sm text-destructive" role="alert">{error}</p> : null}
        {isLoading ? <Skeleton className="h-20 w-full" /> : isError ? (
          <p className="text-sm text-muted-foreground">Não foi possível carregar. <button type="button" className="underline" onClick={() => refetch()}>Tentar de novo</button></p>
        ) : (data ?? []).length === 0 ? (
          <p className="text-sm text-muted-foreground">Nenhuma comunicação ainda. Mensagens do app, lembretes e e-mails aparecem aqui.</p>
        ) : (
          <ul className="divide-y" aria-label={`Comunicações de ${patientName}`}>
            {(data ?? []).map((it) => <Item key={`${it.kind}-${it.id}`} it={it} resending={resend.isPending} onResend={(id) => resend.mutate(id, { onError: () => setError("Não foi possível reenviar agora.") })} />)}
          </ul>
        )}
      </CardContent>
      {open ? <SendReminderDialog patientId={patientId} patientName={patientName} clinicId={clinicId} source="manual" onClose={() => setOpen(false)} /> : null}
    </Card>
  );
}
