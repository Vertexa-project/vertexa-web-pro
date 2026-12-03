import { useState } from "react";
import { Mountain } from "lucide-react";

import { ErrorState } from "@/components/feedback/ErrorState";
import { PageHeader } from "@/components/PageHeader";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useCurrentProfessional } from "@/hooks/useCurrentProfessional";
import { useFinContext } from "@/hooks/useFin";
import { useIsClinicAdmin } from "@/hooks/useIsClinicAdmin";
import { useModerateMessage, useReportedMessages } from "@/hooks/useMuralModeration";
import type { ModerationAction, ReportedMessage } from "@/lib/api/muralModeration";
import { ACTION_TEXT, canSeeExpedicoes, moderationError, reasonsText, reportsText, SCOPE_LABEL, statusText } from "@/lib/domain/expedicoes";

const fmt = (iso: string | null) => (iso ? new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "");

/** Expedições › Moderação: mensagens denunciadas nos murais da cordada e da comunidade, da PRÓPRIA clínica. Manter (volta ao mural) ou Remover (some para todos). */
export function ExpedicoesModeracaoPage() {
  const { data: professional, isLoading: proLoading } = useCurrentProfessional();
  const clinicId = professional?.clinicId ?? null;
  const { isClinicAdmin, isLoading: adminLoading } = useIsClinicAdmin(clinicId);
  const { access, isLoading: finLoading } = useFinContext();
  const loadingAccess = proLoading || adminLoading || finLoading;
  const allowed = canSeeExpedicoes(isClinicAdmin || access.isAdmin, access.roles.map((r) => r.role));
  const list = useReportedMessages(clinicId, allowed && !loadingAccess);
  const moderate = useModerateMessage(clinicId);
  const [confirm, setConfirm] = useState<ReportedMessage | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const decide = (post: ReportedMessage, action: ModerationAction) => {
    setNote(null); setError(null);
    moderate.mutate({ postId: post.id, action }, { onSuccess: () => setNote(ACTION_TEXT[action].done), onError: (e) => setError(moderationError(e)) });
  };

  if (!loadingAccess && !allowed) {
    return (
      <div className="space-y-6">
        <PageHeader title="Expedições" description="Moderação do mural." />
        <p className="text-sm text-muted-foreground" role="note">Esta área é só para a equipe clínica e a gestão da clínica.</p>
      </div>
    );
  }

  const items = list.data ?? [];
  return (
    <div className="space-y-6">
      <PageHeader title="Expedições" description="Mensagens denunciadas pelos pacientes nos murais da cordada e da comunidade da sua clínica." />

      {note && <p role="status" className="text-sm text-success" data-testid="mod-note">{note}</p>}
      {error && <p role="alert" className="text-sm text-destructive" data-testid="mod-error">{error}</p>}

      {loadingAccess || list.isLoading ? (
        <div className="space-y-3" data-testid="mod-loading">{Array.from({ length: 2 }).map((_, i) => <Skeleton key={i} className="h-36 w-full" />)}</div>
      ) : list.isError ? (
        <ErrorState onRetry={() => list.refetch()} />
      ) : items.length === 0 ? (
        <Card><CardContent className="flex flex-col items-center gap-2 py-10 text-center" data-testid="mod-empty">
          <Mountain className="h-8 w-8 text-muted-foreground" aria-hidden />
          <p className="text-sm font-medium text-foreground">Nenhuma mensagem denunciada.</p>
          <p className="max-w-md text-sm text-muted-foreground">Quando um paciente denunciar uma mensagem do mural, ela aparece aqui para você manter ou remover. Com 3 denúncias a mensagem sai do mural até você decidir.</p>
        </CardContent></Card>
      ) : (
        <ul className="space-y-3" aria-label="Mensagens denunciadas" data-testid="mod-list">
          <li className="text-sm text-muted-foreground" data-testid="mod-count">{items.length === 1 ? "1 mensagem aguardando decisão" : `${items.length} mensagens aguardando decisão`}</li>
          {items.map((m) => (
            <li key={m.id}>
              <Card data-testid="reported-post" data-status={m.status}>
                <CardContent className="space-y-3 p-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone="info">{SCOPE_LABEL[m.scope]}</Badge>
                    <Badge tone={m.status === "em_revisao" ? "destructive" : "warning"} data-testid="post-status">{statusText(m.status)}</Badge>
                    <span className="text-xs text-muted-foreground">{fmt(m.created_at)}</span>
                  </div>
                  <p className="whitespace-pre-wrap break-words text-sm text-foreground" data-testid="post-body">{m.body}</p>
                  <dl className="grid gap-1 text-sm sm:grid-cols-[auto_1fr] sm:gap-x-4">
                    <dt className="text-muted-foreground">Autor (apelido)</dt><dd className="min-w-0 break-words" data-testid="post-author">{m.author_nickname ?? "—"}</dd>
                    <dt className="text-muted-foreground">Denúncias</dt><dd data-testid="post-reports">{reportsText(m.report_count)}</dd>
                    <dt className="text-muted-foreground">Motivos</dt><dd className="min-w-0 break-words" data-testid="post-reasons">{reasonsText(m.reasons)}</dd>
                  </dl>
                  <div className="flex flex-wrap gap-2">
                    <Button variant="outline" disabled={moderate.isPending} onClick={() => decide(m, "manter")} data-testid="keep">Manter</Button>
                    <Button variant="destructive" disabled={moderate.isPending} onClick={() => setConfirm(m)} data-testid="remove">Remover</Button>
                  </div>
                </CardContent>
              </Card>
            </li>
          ))}
        </ul>
      )}

      <AlertDialog open={confirm !== null} onOpenChange={(o) => { if (!o) setConfirm(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remover esta mensagem?</AlertDialogTitle>
            <AlertDialogDescription>Ela some do mural para todos os pacientes. Fica registrado que foi você que removeu.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={() => { if (confirm) decide(confirm, "remover"); setConfirm(null); }} data-testid="remove-confirm">Remover</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
