// Agenda › Lista de espera (Quadro #2570 · E2): quem espera um horário por serviço e local, com dias e período de preferência.
// Cadastrar, editar, excluir (com confirmação) e marcar a consulta a partir da lista. O servidor decide quem vê e quem grava.
import { useEffect, useMemo, useState } from "react";
import { ClipboardList, Loader2, Pencil, Plus, ShieldAlert, Trash2 } from "lucide-react";

import { AgendaTabs } from "@/components/agenda/AgendaTabs";
import { WaitlistScheduleDialog } from "@/components/agenda/WaitlistScheduleDialog";
import { EmptyState } from "@/components/feedback/EmptyState";
import { ErrorState } from "@/components/feedback/ErrorState";
import { LoadingState } from "@/components/feedback/LoadingState";
import { CheckField, Field, FinTable, FormDialog, NativeSelect } from "@/components/fin/FinUi";
import { PageHeader } from "@/components/PageHeader";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useAgendaAccess, useAgendaRequests, useAgendaServices } from "@/hooks/useAgendaOnline";
import { useLocations, usePatientSearch, useWaitlist, useWaitlistMutations } from "@/hooks/useAgendaE2";
import { useCurrentProfessional } from "@/hooks/useCurrentProfessional";
import { agendaErrorText, agendaTabsFor, PERIOD_LABEL, WEEKDAYS, type Period } from "@/lib/domain/agendaOnline";
import { preferenceText, type WaitlistEntry } from "@/lib/domain/agendaE2";
import { todayBR } from "@/lib/domain/agendaReports";
import { formatDate } from "@/lib/domain/format";

function WaitlistForm({ clinicId, entry, onClose }: { clinicId: string; entry: WaitlistEntry | "new" | null; onClose: () => void }) {
  const editing = entry && entry !== "new" ? entry : null;
  const { save } = useWaitlistMutations(clinicId);
  const services = useAgendaServices(clinicId).data ?? [];
  const locations = (useLocations(clinicId).data ?? []).filter((l) => l.is_active || l.id === editing?.unit_id);
  const [q, setQ] = useState("");
  const [patientId, setPatientId] = useState(editing?.patient_id ?? "");
  const [serviceId, setServiceId] = useState(editing?.service_id ?? "");
  const [unitId, setUnitId] = useState(editing?.unit_id ?? "");
  const [days, setDays] = useState<number[]>(editing?.preferred_days ?? []);
  const [period, setPeriod] = useState<Period>(editing?.preferred_period ?? "qualquer");
  const [note, setNote] = useState(editing?.note ?? "");
  const [error, setError] = useState<string | null>(null);
  const [fe, setFe] = useState<Record<string, string>>({});
  const [debounced, setDebounced] = useState("");
  useEffect(() => { const t = setTimeout(() => setDebounced(q.trim()), 250); return () => clearTimeout(t); }, [q]);
  const found = usePatientSearch(clinicId, debounced, !editing && entry !== null);

  function submit() {
    const errs: Record<string, string> = {};
    if (!editing && !patientId) errs.patient = "Escolha o paciente.";
    setFe(errs);
    if (Object.keys(errs).length > 0) return setError(null);
    setError(null);
    save.mutate({ id: editing?.id ?? null, patientId: editing ? null : patientId, serviceId: serviceId || null, unitId: unitId || null, days, period, note }, {
      onSuccess: onClose,
      onError: (e) => setError(agendaErrorText(e)),
    });
  }
  const toggle = (n: number) => setDays((d) => (d.includes(n) ? d.filter((x) => x !== n) : [...d, n].sort()));

  return (
    <FormDialog open={entry !== null} onOpenChange={(o) => (!o ? onClose() : undefined)} title={editing ? "Editar item da lista de espera" : "Colocar na lista de espera"} pending={save.isPending} error={error} onSubmit={submit}
      description="Quando um horário abrir (cancelamento ou falta), a agenda mostra quem espera por aquele serviço e local.">
      {editing ? (
        <Field label="Paciente" htmlFor="wl-patient-fixed"><p id="wl-patient-fixed" className="rounded-md border bg-muted/40 px-3 py-2 text-sm">{editing.patient_name}</p></Field>
      ) : (
        <Field label="Paciente" htmlFor="wl-search" error={fe.patient}>
          <Input id="wl-search" placeholder="Buscar pelo nome" value={q} onChange={(e) => { setQ(e.target.value); setPatientId(""); }} autoComplete="off" autoFocus />
          <ul className="mt-2 max-h-44 space-y-1 overflow-y-auto" aria-label="Pacientes encontrados">
            {found.isLoading ? <li className="text-xs text-muted-foreground">Buscando…</li> : null}
            {!found.isLoading && (found.data ?? []).length === 0 ? <li className="text-xs text-muted-foreground">Nenhum paciente encontrado.</li> : null}
            {(found.data ?? []).map((p) => (
              <li key={p.id}>
                <button type="button" onClick={() => setPatientId(p.id)} aria-pressed={patientId === p.id}
                  className={`w-full min-w-0 break-words rounded-md border px-3 py-1.5 text-left text-sm ${patientId === p.id ? "border-primary bg-primary/10 font-medium" : "hover:bg-muted"}`}>{p.name}</button>
              </li>
            ))}
          </ul>
        </Field>
      )}
      <div className="grid min-w-0 gap-4 sm:grid-cols-2">
        <Field label="Serviço" htmlFor="wl-service">
          <NativeSelect id="wl-service" value={serviceId} onChange={(e) => setServiceId(e.target.value)}>
            <option value="">Qualquer serviço</option>
            {services.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </NativeSelect>
        </Field>
        <Field label="Local" htmlFor="wl-unit">
          <NativeSelect id="wl-unit" value={unitId} onChange={(e) => setUnitId(e.target.value)}>
            <option value="">Qualquer local</option>
            {locations.map((l) => <option key={l.id} value={l.id}>{l.name}{l.is_telemedicine ? " (online)" : ""}</option>)}
          </NativeSelect>
        </Field>
      </div>
      <fieldset className="min-w-0 space-y-2">
        <legend className="text-sm font-medium">Dias de preferência <span className="font-normal text-muted-foreground">(nenhum marcado = qualquer dia)</span></legend>
        <div className="grid grid-cols-2 gap-x-3 gap-y-1 sm:grid-cols-4">
          {WEEKDAYS.map((w) => <CheckField key={w.n} id={`wl-day-${w.n}`} label={w.label} checked={days.includes(w.n)} onChange={() => toggle(w.n)} />)}
        </div>
      </fieldset>
      <Field label="Período" htmlFor="wl-period">
        <NativeSelect id="wl-period" value={period} onChange={(e) => setPeriod(e.target.value as Period)}>
          {(Object.keys(PERIOD_LABEL) as Period[]).map((p) => <option key={p} value={p}>{PERIOD_LABEL[p]}</option>)}
        </NativeSelect>
      </Field>
      <Field label="Observação (opcional)" htmlFor="wl-note"><Textarea id="wl-note" rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Ex.: prefere terça de manhã" /></Field>
    </FormDialog>
  );
}

export function AgendaWaitlistPage() {
  const { data: me } = useCurrentProfessional();
  const clinicId = me?.clinicId ?? null;
  const access = useAgendaAccess(clinicId);
  const a = access.data;
  const allowed = Boolean(a && (a.can_manage || a.can_config_own));
  const open = useAgendaRequests(a?.can_manage ? clinicId : null);
  const tabs = useMemo(() => agendaTabsFor(a, open.data?.length ?? 0), [a, open.data]);
  const [showBooked, setShowBooked] = useState(false);
  const list = useWaitlist(allowed ? clinicId : null, showBooked ? "todos" : "aguardando");
  const { remove } = useWaitlistMutations(clinicId ?? "none");
  const [editing, setEditing] = useState<WaitlistEntry | "new" | null>(null);
  const [scheduling, setScheduling] = useState<WaitlistEntry | null>(null);
  const [deleting, setDeleting] = useState<WaitlistEntry | null>(null);
  const [delError, setDelError] = useState<string | null>(null);
  const rows = list.data ?? [];

  const head = <PageHeader title="Agenda" description="Lista de espera: quem aguarda um horário por serviço e local." actions={allowed ? <Button onClick={() => setEditing("new")}><Plus aria-hidden /> Colocar na lista</Button> : undefined} />;
  if (access.isLoading || !clinicId) return <div className="space-y-6">{head}<Card><CardContent className="flex items-center gap-3 p-6 text-sm text-muted-foreground"><Loader2 className="h-5 w-5 animate-spin" aria-hidden />Verificando seu acesso…</CardContent></Card></div>;
  if (!allowed) return <div className="space-y-6">{head}<Card><CardContent className="flex items-center gap-3 p-6 text-sm text-muted-foreground"><ShieldAlert className="h-5 w-5 shrink-0" aria-hidden />Seu perfil não acessa a lista de espera.</CardContent></Card></div>;

  return (
    <div className="space-y-6">
      {head}
      <AgendaTabs tabs={tabs} />
      <CheckField id="wl-show-booked" label="Mostrar também quem já foi marcado" checked={showBooked} onChange={setShowBooked} />
      {list.isLoading ? <LoadingState /> : list.isError ? <ErrorState onRetry={() => void list.refetch()} /> : rows.length === 0 ? (
        <EmptyState icon={ClipboardList} title="Ninguém na lista de espera" description="Quando um horário não servir, coloque o paciente aqui. Se uma consulta for cancelada, a agenda mostra quem espera por aquele serviço e local." />
      ) : (
        <FinTable
          label="Lista de espera" rows={rows} rowKey={(r) => r.id}
          columns={[
            { header: "Paciente", role: "title", cell: (r) => r.patient_name },
            { header: "Situação", role: "badge", cell: (r) => (r.status === "marcado" ? <Badge tone="success">Marcado</Badge> : <Badge tone="warning">Aguardando</Badge>) },
            { header: "Serviço", cell: (r) => r.service_name ?? "Qualquer" },
            { header: "Local", cell: (r) => r.unit_name ?? "Qualquer" },
            { header: "Preferência", cell: (r) => preferenceText(r) },
            { header: "Observação", wide: true, className: "hidden sm:table-cell", headClassName: "hidden sm:table-cell", cell: (r) => r.note ?? "—" },
            { header: "Desde", className: "hidden sm:table-cell", headClassName: "hidden sm:table-cell", cell: (r) => formatDate(todayBR(new Date(r.created_at))) },
            {
              header: "Ações", role: "action",
              cell: (r) => r.status === "aguardando" ? (
                <span className="flex flex-wrap gap-2">
                  <Button size="sm" onClick={() => setScheduling(r)} aria-label={`Marcar consulta de ${r.patient_name}`}>Marcar</Button>
                  <Button size="sm" variant="outline" onClick={() => setEditing(r)} aria-label={`Editar ${r.patient_name}`}><Pencil aria-hidden /> Editar</Button>
                  <Button size="sm" variant="outline" className="text-destructive hover:text-destructive" onClick={() => { setDelError(null); setDeleting(r); }} aria-label={`Excluir ${r.patient_name} da lista`}><Trash2 aria-hidden /> Excluir</Button>
                </span>
              ) : <span className="text-xs text-muted-foreground">Consulta marcada</span>,
            },
          ]}
        />
      )}
      <WaitlistForm key={editing === "new" ? "new" : editing?.id ?? "none"} clinicId={clinicId} entry={editing} onClose={() => setEditing(null)} />
      <WaitlistScheduleDialog clinicId={clinicId} entry={scheduling} defaultProfessionalId={me?.id ?? null} suggestedStartISO={null} onClose={() => setScheduling(null)} />
      <AlertDialog open={deleting !== null} onOpenChange={(o) => (!o && !remove.isPending ? setDeleting(null) : undefined)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir da lista de espera?</AlertDialogTitle>
            <AlertDialogDescription>
              {deleting ? `${deleting.patient_name} sai da lista de espera de ${deleting.service_name ?? "qualquer serviço"} (${deleting.unit_name ?? "qualquer local"}). Isso não pode ser desfeito.` : null}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {delError ? <p className="text-sm text-destructive" role="alert">{delError}</p> : null}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={remove.isPending}>Manter na lista</AlertDialogCancel>
            <AlertDialogAction disabled={remove.isPending} onClick={(e) => {
              e.preventDefault();
              if (!deleting) return;
              remove.mutate(deleting.id, { onSuccess: () => setDeleting(null), onError: (err) => setDelError(agendaErrorText(err)) });
            }}>{remove.isPending ? "Excluindo…" : "Excluir"}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
