import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { CalendarPlus, ExternalLink, Link2, Loader2, Unlink, UserPlus } from "lucide-react";

import { PatientCreateDialog } from "@/components/patient/PatientCreateDialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useCurrentProfessional } from "@/hooks/useCurrentProfessional";
import { useListPatients } from "@/hooks/usePatients";
import { useWaAttendants, useWaLeadActions, useWaNotes, useWaPatientSuggestions } from "@/hooks/useWhatsapp";
import { WaError, type WaLead } from "@/lib/api/whatsapp";
import { formatRelative } from "@/lib/domain/format";
import { formatPhone, leadTitle, WA_STAGES, waErrorMessage, type WaStage } from "@/lib/domain/whatsapp";

const NONE = "none";
const msg = (e: unknown) => (e instanceof WaError ? waErrorMessage(e.code) : waErrorMessage(null));

function PatientPicker({ open, onOpenChange, onPick }: { open: boolean; onOpenChange: (o: boolean) => void; onPick: (id: string) => void }) {
  const { data, isLoading } = useListPatients();
  const [q, setQ] = useState("");
  const list = (data ?? []).filter((p) => (p.profile?.full_name ?? "").toLowerCase().includes(q.trim().toLowerCase())).slice(0, 30);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Ligar a um paciente existente</DialogTitle>
          <DialogDescription>Busque pelo nome. A conversa passa a aparecer ligada à ficha do paciente.</DialogDescription>
        </DialogHeader>
        <DialogBody className="space-y-3">
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Nome do paciente" aria-label="Buscar paciente" autoFocus />
          {isLoading ? <p className="text-sm text-muted-foreground">Carregando pacientes…</p> : null}
          <ul className="max-h-64 divide-y overflow-y-auto rounded-md border">
            {list.map((p) => (
              <li key={p.id}>
                <button type="button" className="block w-full px-3 py-2 text-left text-sm hover:bg-accent" onClick={() => { onPick(p.id); onOpenChange(false); }}>{p.profile?.full_name ?? "Sem nome"}</button>
              </li>
            ))}
            {!isLoading && list.length === 0 ? <li className="px-3 py-3 text-sm text-muted-foreground">Nenhum paciente encontrado.</li> : null}
          </ul>
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}

export function LeadPanel({ clinicId, lead, isAdmin }: { clinicId: string; lead: WaLead; isAdmin: boolean }) {
  const navigate = useNavigate();
  const { data: me } = useCurrentProfessional();
  const attendants = useWaAttendants(clinicId);
  const notes = useWaNotes(lead.id);
  const suggestions = useWaPatientSuggestions(lead.id, !lead.patient_id);
  const act = useWaLeadActions(lead.id);
  const [lostOpen, setLostOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const [pickOpen, setPickOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run<T>(p: Promise<T>) {
    setError(null);
    try { await p; } catch (e) { setError(msg(e)); }
  }
  function onStage(v: string) {
    if (v === "perdido") { setReason(""); setLostOpen(true); return; }
    void run(act.stage.mutateAsync({ stage: v as WaStage }));
  }
  function schedule() {
    const q = lead.patient_id ? `agendar=${lead.patient_id}` : `titulo=${encodeURIComponent(`Consulta · ${leadTitle(lead)}`)}`;
    navigate(`/agenda?${q}`);
  }

  return (
    <aside className="flex min-h-0 w-full min-w-0 flex-col gap-5 overflow-y-auto p-4 lg:w-80 lg:shrink-0 lg:border-l" aria-label="Detalhes do contato" data-testid="wa-panel">
      <div>
        <h3 className="text-base font-semibold">{leadTitle(lead)}</h3>
        <p className="text-sm text-muted-foreground">{formatPhone(lead.wa_id)}</p>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="wa-stage">Etapa</Label>
        <Select value={lead.stage} onValueChange={onStage}>
          <SelectTrigger id="wa-stage"><SelectValue /></SelectTrigger>
          <SelectContent>{WA_STAGES.map((s) => <SelectItem key={s.key} value={s.key}>{s.label}</SelectItem>)}</SelectContent>
        </Select>
        {lead.stage === "perdido" && lead.lost_reason ? <p className="text-xs text-muted-foreground">Motivo: {lead.lost_reason}</p> : null}
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="wa-assignee">Responsável</Label>
        <Select value={lead.assigned_professional_id ?? NONE} onValueChange={(v) => void run(act.assign.mutateAsync(v === NONE ? null : v))}>
          <SelectTrigger id="wa-assignee"><SelectValue placeholder="Sem responsável" /></SelectTrigger>
          <SelectContent>
            <SelectItem value={NONE}>Sem responsável</SelectItem>
            {(attendants.data ?? []).map((a) => <SelectItem key={a.professional_id} value={a.professional_id}>{a.full_name}</SelectItem>)}
          </SelectContent>
        </Select>
        {me?.id && lead.assigned_professional_id !== me.id ? <Button type="button" variant="outline" size="sm" onClick={() => void run(act.assign.mutateAsync(me.id))}>Assumir esta conversa</Button> : null}
      </div>

      <div className="space-y-2">
        <Label>Paciente</Label>
        {lead.patient_id ? (
          <div className="space-y-2 rounded-md border p-3">
            <p className="text-sm font-medium">{lead.patient_name ?? "Paciente ligado"}</p>
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => navigate(`/pacientes/${lead.patient_id}`)}><ExternalLink className="h-4 w-4" aria-hidden /> Abrir ficha</Button>
              <Button type="button" variant="ghost" size="sm" onClick={() => void run(act.link.mutateAsync(null))}><Unlink className="h-4 w-4" aria-hidden /> Desligar</Button>
            </div>
          </div>
        ) : (
          <div className="space-y-2">
            {(suggestions.data ?? []).map((s) => (
              <div key={s.patient_id} className="flex items-center justify-between gap-2 rounded-md border border-primary/30 bg-primary/5 p-2.5">
                <p className="min-w-0 text-sm"><span className="text-muted-foreground">Mesmo telefone de</span> <span className="font-medium">{s.full_name}</span></p>
                <Button type="button" size="sm" onClick={() => void run(act.link.mutateAsync(s.patient_id))}>Ligar</Button>
              </div>
            ))}
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setPickOpen(true)}><Link2 className="h-4 w-4" aria-hidden /> Ligar a paciente existente</Button>
              {isAdmin ? <Button type="button" size="sm" onClick={() => setCreateOpen(true)}><UserPlus className="h-4 w-4" aria-hidden /> Cadastrar como paciente</Button> : null}
            </div>
            {!isAdmin ? <p className="text-xs text-muted-foreground">O cadastro de paciente novo é feito pelo administrador da clínica.</p> : null}
          </div>
        )}
      </div>

      <Button type="button" variant="outline" onClick={schedule}><CalendarPlus className="h-4 w-4" aria-hidden /> Agendar</Button>

      <div className="space-y-2">
        <Label htmlFor="wa-note">Notas internas</Label>
        <p className="text-xs text-muted-foreground">Só a equipe vê. Não são enviadas ao contato.</p>
        <Textarea id="wa-note" value={note} onChange={(e) => setNote(e.target.value)} rows={2} placeholder="Ex.: prefere horário à tarde" />
        <Button type="button" size="sm" disabled={!note.trim() || act.note.isPending} onClick={() => void run(act.note.mutateAsync(note.trim()).then(() => setNote("")))}>
          {act.note.isPending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null} Salvar nota
        </Button>
        <ul className="space-y-2">
          {(notes.data ?? []).map((n) => (
            <li key={n.id} className="rounded-md bg-muted/50 p-2.5 text-sm">
              <p className="whitespace-pre-wrap break-words">{n.body}</p>
              <p className="mt-1 text-[11px] text-muted-foreground">{n.author_name ?? "Equipe"} · {formatRelative(n.created_at)}</p>
            </li>
          ))}
        </ul>
      </div>

      {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}

      <Dialog open={lostOpen} onOpenChange={setLostOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader><DialogTitle>Marcar como Perdido</DialogTitle><DialogDescription>Conte o motivo para a equipe aprender com isso.</DialogDescription></DialogHeader>
          <DialogBody className="space-y-3">
            <Label htmlFor="wa-lost">Motivo</Label>
            <Input id="wa-lost" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Ex.: achou o valor alto" autoFocus />
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setLostOpen(false)}>Cancelar</Button>
              <Button type="button" disabled={!reason.trim()} onClick={() => { setLostOpen(false); void run(act.stage.mutateAsync({ stage: "perdido", reason: reason.trim() })); }}>Marcar como Perdido</Button>
            </div>
          </DialogBody>
        </DialogContent>
      </Dialog>
      <PatientPicker open={pickOpen} onOpenChange={setPickOpen} onPick={(id) => void run(act.link.mutateAsync(id))} />
      {isAdmin ? <PatientCreateDialog open={createOpen} onOpenChange={setCreateOpen} initialFullName={lead.display_name ?? ""} onCreated={(id) => void run(act.link.mutateAsync(id))} /> : null}
    </aside>
  );
}
