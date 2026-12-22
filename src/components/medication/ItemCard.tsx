// Um medicamento da lista: receita atual (versão), vigência, status, agenda e histórico de versões. Suspender pede motivo e cancela aplicações e avisos futuros.
import { useState } from "react";
import { CalendarClock, History, PackagePlus, PauseCircle } from "lucide-react";

import { DeliveriesList } from "./DeliveriesList";
import { DeliveryDialog } from "./DeliveryDialog";
import { ReasonDialog } from "./medUi";
import { ScheduleDialog } from "./ScheduleDialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useMedMutations } from "@/hooks/useMedication";
import { dateBR, intervalText, KIND_LABEL, PLACE_LABEL, STATUS_LABEL, treatmentError, validityText, versionText, type MedItem, type MedOverview } from "@/lib/domain/treatment";

export function ItemCard({ item, patientId, d }: { item: MedItem; patientId: string; d: MedOverview }) {
  const m = useMedMutations(patientId);
  const [dlg, setDlg] = useState<"schedule" | "suspend" | "end" | "delivery" | null>(null);
  const [showVersions, setShowVersions] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const can = item.kind === "medication" ? d.can_prescribe_medication : d.can_prescribe_supplement;
  const deliveries = (d.deliveries ?? []).filter((x) => x.item_id === item.id);
  const tone = item.status === "active" ? "success" : item.status === "suspended" ? "warning" : "muted";
  const close = () => { setDlg(null); setError(null); };
  const suspend = (reason: string) => m.suspend.mutateAsync({ itemId: item.id, reason, end: dlg === "end" }).then(close).catch((e) => setError(treatmentError(e)));

  return (
    <section aria-label={`${item.name}`} className="min-w-0 space-y-2 rounded-lg border p-3" data-testid="med-item">
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <p className="min-w-0 break-words text-sm font-semibold">{item.name}</p>
        <Badge tone={tone}>{STATUS_LABEL[item.status]}</Badge>
        <Badge tone="muted">{KIND_LABEL[item.kind]}</Badge>
      </div>
      <p className="break-words text-sm">{versionText(item.current)}</p>
      <p className="text-xs text-muted-foreground">{item.current ? `Receita versão ${item.current.version} · ${validityText(item.current.valid_from, item.current.valid_to)}` : "Sem receita registrada"}{item.current?.prescribed_by ? ` · por ${item.current.prescribed_by}` : ""}</p>
      {item.missing_last_date ? <p className="break-words rounded-md border border-warning/40 p-2 text-sm text-warning" data-testid="med-missing-last">Pendência: sem data da última aplicação. Confirme a aplicação realizada para as próximas contarem dela.</p> : null}
      {item.status !== "active" && item.suspended_reason ? (
        <p className="break-words rounded-md bg-muted/60 p-2 text-sm">{item.status === "ended" ? "Encerrado" : "Suspenso"} em {dateBR(item.suspended_at)}{item.suspended_by ? ` por ${item.suspended_by}` : ""}. Motivo: {item.suspended_reason}</p>
      ) : null}
      {item.schedule ? (
        <p className="flex min-w-0 items-start gap-2 text-sm"><CalendarClock className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden /><span className="min-w-0">{intervalText(item.schedule)} · {PLACE_LABEL[item.schedule.place]} · aviso ao paciente {item.schedule.patient_notice_days === 0 ? "no dia" : `${item.schedule.patient_notice_days} dias antes`} · tarefa da equipe {item.schedule.pro_notice_days} dias antes</span></p>
      ) : item.status === "active" ? <p className="text-xs text-muted-foreground">Sem agenda de aplicações.</p> : null}
      {error ? <p className="text-sm text-destructive" role="alert">{error}</p> : null}
      <div className="flex flex-wrap gap-2">
        {item.status === "active" ? (
          <>
            {item.current ? <Button size="sm" variant="outline" disabled={!d.can_apply} onClick={() => setDlg("delivery")}><PackagePlus className="h-4 w-4" aria-hidden />Registrar entrega</Button> : null}
            <Button size="sm" variant="outline" disabled={!can} onClick={() => setDlg("schedule")}><CalendarClock className="h-4 w-4" aria-hidden />{item.schedule ? "Mudar intervalo" : "Criar agenda"}</Button>
            <Button size="sm" variant="outline" disabled={!can} onClick={() => setDlg("suspend")}><PauseCircle className="h-4 w-4" aria-hidden />Suspender</Button>
            <Button size="sm" variant="ghost" disabled={!can} onClick={() => setDlg("end")}>Encerrar tratamento</Button>
          </>
        ) : null}
        {item.versions.length > 1 ? <Button size="sm" variant="ghost" onClick={() => setShowVersions(!showVersions)}><History className="h-4 w-4" aria-hidden />{showVersions ? "Ocultar versões" : `Versões da receita (${item.versions.length})`}</Button> : null}
      </div>
      {item.status === "active" && !can ? <p className="text-xs text-muted-foreground">{item.kind === "medication" ? "Só médico mexe na prescrição de medicamento." : "Só nutricionista mexe na prescrição de suplemento."}</p> : null}
      {item.current || deliveries.length > 0 ? <DeliveriesList deliveries={deliveries} patientId={patientId} canEdit={d.can_apply} /> : null}
      {showVersions ? (
        <ol className="space-y-1 border-l pl-3 text-sm">
          {item.versions.map((v) => (
            <li key={v.id} className="min-w-0 break-words"><strong>Versão {v.version}</strong> · {versionText(v)} · {dateBR(v.created_at)}{v.prescribed_by ? ` · ${v.prescribed_by}` : ""}{v.note ? ` · ${v.note}` : ""}</li>
          ))}
        </ol>
      ) : null}
      {dlg === "delivery" ? <DeliveryDialog item={item} patientId={patientId} onClose={close} /> : null}
      {dlg === "schedule" ? <ScheduleDialog item={item} patientId={patientId} onClose={close} /> : null}
      <ReasonDialog open={dlg === "suspend" || dlg === "end"} onClose={close} busy={m.suspend.isPending} error={error} onSubmit={suspend}
        title={dlg === "end" ? `Encerrar ${item.name}` : `Suspender ${item.name}`} saveLabel={dlg === "end" ? "Encerrar tratamento" : "Suspender"} label="Motivo"
        description="As aplicações e os avisos futuros serão cancelados. O que já foi feito fica no histórico." />
    </section>
  );
}
