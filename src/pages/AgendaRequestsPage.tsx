// Agenda › Pedidos de agendamento (Quadro #2055 · E7): fila da Recepção. Pedidos do "Falar com a secretária" do app: marcar a consulta ou recusar com motivo.
import { useMemo, useState } from "react";
import { Loader2, ShieldAlert } from "lucide-react";

import { AgendaTabs } from "@/components/agenda/AgendaTabs";
import { PageHeader } from "@/components/PageHeader";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useAgendaAccess, useAgendaMutations, useAgendaPros, useAgendaRequests, useAgendaServices } from "@/hooks/useAgendaOnline";
import { useCurrentProfessional } from "@/hooks/useCurrentProfessional";
import { agendaErrorText, agendaTabsFor, daysText, localToISO, PERIOD_LABEL, REASON_LABEL, whenBR, type AgendaRequest } from "@/lib/domain/agendaOnline";

const sel = "h-10 w-full min-w-0 rounded-md border border-input bg-background px-2 text-sm";

function ScheduleDialog({ r, clinicId, onClose }: { r: AgendaRequest; clinicId: string; onClose: () => void }) {
  const pros = useAgendaPros(clinicId);
  const services = useAgendaServices(clinicId);
  const m = useAgendaMutations(clinicId, null);
  const [serviceId, setServiceId] = useState(r.service_id ?? "");
  const svc = services.data?.find((s) => s.id === serviceId) ?? null;
  const options = (pros.data ?? []).filter((p) => !svc || svc.professional_ids.length === 0 || svc.professional_ids.includes(p.id));
  const [proId, setProId] = useState(r.professional_id ?? "");
  const [when, setWhen] = useState("");
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);
  const submit = () => {
    setError(null);
    if (!proId || !when) { setError("Escolha o profissional, o dia e a hora."); return; }
    m.schedule.mutateAsync({ requestId: r.id, professionalId: proId, startsAt: localToISO(when), endsAt: null, serviceId: serviceId || null, notes: notes.trim() || null }).then(onClose).catch((e) => setError(agendaErrorText(e)));
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Marcar consulta de {r.patient_name}</DialogTitle>
          <DialogDescription>Prefere {daysText(r.preferred_days).toLowerCase()} · {PERIOD_LABEL[r.preferred_period].toLowerCase()}. O paciente recebe o aviso no app.</DialogDescription>
        </DialogHeader>
        <DialogBody className="space-y-3">
          <div className="space-y-1"><label htmlFor="rq-svc" className="text-xs text-muted-foreground">Serviço</label>
            <select id="rq-svc" className={sel} value={serviceId} onChange={(e) => setServiceId(e.target.value)}>
              <option value="">Consulta (30 min)</option>
              {(services.data ?? []).map((s) => <option key={s.id} value={s.id}>{s.name}{s.duration_min ? ` · ${s.duration_min} min` : ""}</option>)}
            </select></div>
          <div className="space-y-1"><label htmlFor="rq-pro" className="text-xs text-muted-foreground">Profissional</label>
            <select id="rq-pro" className={sel} value={proId} onChange={(e) => setProId(e.target.value)}>
              <option value="">Escolha…</option>
              {options.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select></div>
          <div className="space-y-1"><label htmlFor="rq-when" className="text-xs text-muted-foreground">Dia e hora</label><Input id="rq-when" type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} /></div>
          <div className="space-y-1"><label htmlFor="rq-notes" className="text-xs text-muted-foreground">Observação na agenda (opcional)</label><Input id="rq-notes" maxLength={300} value={notes} onChange={(e) => setNotes(e.target.value)} /></div>
          {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
        </DialogBody>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Voltar</Button>
          <Button onClick={submit} disabled={m.schedule.isPending}>{m.schedule.isPending ? "Marcando…" : "Marcar consulta"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function RefuseDialog({ r, clinicId, onClose }: { r: AgendaRequest; clinicId: string; onClose: () => void }) {
  const m = useAgendaMutations(clinicId, null);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const submit = () => {
    if (reason.trim().length < 3) { setError("Escreva o motivo da recusa (o paciente vai ler)."); return; }
    m.refuse.mutateAsync({ id: r.id, reason: reason.trim() }).then(onClose).catch((e) => setError(agendaErrorText(e)));
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader><DialogTitle>Recusar pedido de {r.patient_name}</DialogTitle><DialogDescription>O motivo aparece para o paciente no app.</DialogDescription></DialogHeader>
        <DialogBody className="space-y-3">
          <label htmlFor="rf-reason" className="text-xs text-muted-foreground">Motivo</label>
          <Textarea id="rf-reason" rows={3} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />
          {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
        </DialogBody>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Voltar</Button>
          <Button variant="destructive" onClick={submit} disabled={m.refuse.isPending}>{m.refuse.isPending ? "Enviando…" : "Recusar pedido"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function AgendaRequestsPage() {
  const { data: me } = useCurrentProfessional();
  const clinicId = me?.clinicId ?? null;
  const access = useAgendaAccess(clinicId);
  const allowed = access.data?.can_manage === true;
  const [filter, setFilter] = useState<"aberto" | "todos">("aberto");
  const q = useAgendaRequests(allowed ? clinicId : null, filter);
  const open = useAgendaRequests(allowed ? clinicId : null, "aberto");
  const [action, setAction] = useState<{ kind: "schedule" | "refuse"; r: AgendaRequest } | null>(null);
  const tabs = useMemo(() => agendaTabsFor(access.data, open.data?.length ?? 0), [access.data, open.data]);
  const head = <PageHeader title="Agenda" description="Pedidos que os pacientes fizeram pelo app (Falar com a secretária)." />;

  if (access.isLoading || !clinicId) return <div className="space-y-6">{head}<Card><CardContent className="flex items-center gap-3 p-6 text-sm text-muted-foreground"><Loader2 className="h-5 w-5 animate-spin" aria-hidden />Verificando suas permissões…</CardContent></Card></div>;
  if (!allowed) return <div className="space-y-6">{head}<Card><CardContent className="flex items-center gap-3 p-6 text-sm text-muted-foreground"><ShieldAlert className="h-5 w-5 shrink-0" aria-hidden />Os pedidos de agendamento ficam com a Recepção, o gestor e o administrador.</CardContent></Card></div>;

  return (
    <div className="space-y-6">
      {head}
      <AgendaTabs tabs={tabs} />
      <div className="flex flex-wrap gap-2" role="group" aria-label="Filtro dos pedidos">
        <Button size="sm" variant={filter === "aberto" ? "default" : "outline"} aria-pressed={filter === "aberto"} onClick={() => setFilter("aberto")}>Em aberto</Button>
        <Button size="sm" variant={filter === "todos" ? "default" : "outline"} aria-pressed={filter === "todos"} onClick={() => setFilter("todos")}>Todos</Button>
      </div>
      {q.isLoading ? <p className="text-sm text-muted-foreground">Carregando…</p> : null}
      {q.isError ? <p className="text-sm text-destructive">Não foi possível carregar os pedidos.</p> : null}
      {q.data && q.data.length === 0 ? <Card><CardContent className="p-6 text-sm text-muted-foreground">{filter === "aberto" ? "Nenhum pedido em aberto." : "Nenhum pedido ainda."}</CardContent></Card> : null}
      <ul className="space-y-3">
        {(q.data ?? []).map((r) => (
          <li key={r.id} className="min-w-0 space-y-2 rounded-lg border bg-card p-4" data-testid="pedido">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="min-w-0 break-words font-medium text-foreground">{r.patient_name}</p>
              <Badge tone={r.status === "aberto" ? "warning" : r.status === "marcado" ? "success" : "muted"}>{r.status === "aberto" ? "Em aberto" : r.status === "marcado" ? "Marcado" : r.status === "recusado" ? "Recusado" : "Cancelado pelo paciente"}</Badge>
            </div>
            <p className="break-words text-sm text-foreground">{r.service_name ?? "Consulta"} · {daysText(r.preferred_days)} · {PERIOD_LABEL[r.preferred_period]}</p>
            {r.note ? <p className="break-words text-sm text-muted-foreground">“{r.note}”</p> : null}
            <p className="text-xs text-muted-foreground">{REASON_LABEL[r.reason]} · pedido em {whenBR(r.created_at)}</p>
            {r.status === "recusado" && r.refusal_reason ? <p className="break-words text-xs text-muted-foreground">Motivo da recusa: {r.refusal_reason}</p> : null}
            {r.status === "aberto" ? (
              <div className="flex flex-wrap gap-2 pt-1">
                <Button size="sm" onClick={() => setAction({ kind: "schedule", r })}>Marcar consulta</Button>
                <Button size="sm" variant="outline" onClick={() => setAction({ kind: "refuse", r })}>Recusar</Button>
              </div>
            ) : null}
          </li>
        ))}
      </ul>
      {action?.kind === "schedule" ? <ScheduleDialog r={action.r} clinicId={clinicId} onClose={() => setAction(null)} /> : null}
      {action?.kind === "refuse" ? <RefuseDialog r={action.r} clinicId={clinicId} onClose={() => setAction(null)} /> : null}
    </div>
  );
}
