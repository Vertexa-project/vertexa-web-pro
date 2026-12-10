// Consulta agendada pela página pública (Quadro #2570 · E3): mostra à Recepção quem pediu (nome, celular, e-mail, nascimento) e deixa ligar a um paciente já cadastrado
// ou marcar como "cadastrado" depois que a Recepção cadastrou. Nunca cria conta de login.
import { useState } from "react";

import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { usePatientSearch } from "@/hooks/useAgendaE2";
import { usePublicRequest, usePublicRequestMutation } from "@/hooks/usePublicBooking";
import { agendaErrorText } from "@/lib/domain/agendaOnline";

const STATUS_LABEL = { novo: "Falta cadastrar", cadastrado: "Cadastrado", descartado: "Descartado" } as const;
const brDate = (iso: string) => (/^\d{4}-\d{2}-\d{2}$/.test(iso) ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : iso);

export function PublicRequestPanel({ appointmentId, clinicId, onDiscarded }: { appointmentId: string; clinicId: string; onDiscarded?: () => void }) {
  const req = usePublicRequest(appointmentId, true);
  const mut = usePublicRequestMutation(appointmentId, clinicId);
  const [q, setQ] = useState("");
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [msg, setMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const found = usePatientSearch(clinicId, q.trim(), q.trim().length >= 2);
  const r = req.data;
  if (req.isLoading) return <p className="text-sm text-muted-foreground" role="status">Carregando dados de quem pediu…</p>;
  if (!r) return null;
  const run = (status: "novo" | "cadastrado" | "descartado", patientId: string | null, ok: string) => {
    setMsg(null);
    mut.mutate({ status, patientId }, { onSuccess: () => { setMsg({ kind: "ok", text: ok }); if (status === "descartado") onDiscarded?.(); }, onError: (e) => setMsg({ kind: "error", text: agendaErrorText(e) }) });
  };
  return (
    <section className="space-y-3 rounded-md border p-3" aria-label="Dados de quem agendou pela página" data-testid="solicitante-pagina">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone="info">Agendado pela página</Badge>
        <Badge tone={r.status === "novo" ? "warning" : "muted"}>{STATUS_LABEL[r.status]}</Badge>
      </div>
      <dl className="grid min-w-0 grid-cols-1 gap-x-4 gap-y-1 text-sm sm:grid-cols-2">
        <div className="min-w-0"><dt className="text-xs text-muted-foreground">Nome</dt><dd className="break-words font-medium text-foreground">{r.name}</dd></div>
        <div className="min-w-0"><dt className="text-xs text-muted-foreground">Celular</dt><dd className="break-words text-foreground">{r.phone}</dd></div>
        <div className="min-w-0"><dt className="text-xs text-muted-foreground">E-mail</dt><dd className="break-all text-foreground">{r.email}</dd></div>
        <div className="min-w-0"><dt className="text-xs text-muted-foreground">Nascimento</dt><dd className="text-foreground">{brDate(r.birth_date)}</dd></div>
      </dl>
      {r.status === "descartado" ? (
        <p className="text-sm text-muted-foreground">Pedido descartado. A consulta foi cancelada e o horário liberado.</p>
      ) : r.patient_id ? (
        <p className="text-sm text-foreground">{r.linked_existing ? "Já era paciente da clínica: " : "Ligado ao paciente: "}<span className="font-medium">{r.patient_name ?? "Paciente"}</span>.</p>
      ) : (
        <div className="space-y-2">
          <p className="text-sm text-muted-foreground">
            {r.status === "cadastrado"
              ? "Marcado como cadastrado em Pacientes. Se quiser, ligue esta consulta ao paciente cadastrado."
              : "Ainda sem paciente. Cadastre em Pacientes e ligue aqui, ou ligue a um paciente que já existe."}
          </p>
          <div className="space-y-1">
            <Label htmlFor="pr-q" className="text-xs text-muted-foreground">Ligar a um paciente existente</Label>
            <Input id="pr-q" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Digite o nome do paciente" />
          </div>
          {q.trim().length >= 2 && (found.data ?? []).length > 0 ? (
            <ul className="flex flex-wrap gap-2" aria-label="Pacientes encontrados">
              {(found.data ?? []).map((p) => <li key={p.id}><Button type="button" size="sm" variant="outline" disabled={mut.isPending} onClick={() => run("cadastrado", p.id, `Ligado a ${p.name}.`)}>Ligar a {p.name}</Button></li>)}
            </ul>
          ) : null}
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        {r.status === "novo" ? <Button type="button" size="sm" disabled={mut.isPending} onClick={() => run("cadastrado", null, "Marcado como cadastrado.")}>Marcar como cadastrado</Button> : null}
        {r.status === "novo" ? <Button type="button" size="sm" variant="ghost" disabled={mut.isPending} onClick={() => setConfirmDiscard(true)}>Descartar</Button> : null}
      </div>
      <AlertDialog open={confirmDiscard} onOpenChange={setConfirmDiscard}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Descartar este pedido?</AlertDialogTitle>
            <AlertDialogDescription>Descartar este pedido? A consulta será cancelada e o horário liberado.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Voltar</AlertDialogCancel>
            <AlertDialogAction onClick={() => run("descartado", null, "Pedido descartado. A consulta foi cancelada e o horário liberado.")}>Descartar e cancelar a consulta</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      {msg && !(r.status === "descartado" && msg.kind === "ok") ? <p role={msg.kind === "error" ? "alert" : "status"} className={msg.kind === "error" ? "text-sm text-destructive" : "text-sm text-foreground"}>{msg.text}</p> : null}
    </section>
  );
}
