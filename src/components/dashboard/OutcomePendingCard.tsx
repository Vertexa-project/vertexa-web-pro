// Hoje do profissional (Quadro #3428): consultas passadas sem desfecho e realizadas sem prontuário.
import { useState } from "react";
import { useNavigate } from "react-router-dom";

import { StartEncounterDialog } from "@/components/clinical/StartEncounterDialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useSituationMutation } from "@/hooks/useAgendaE2";
import { useOutcomes } from "@/hooks/useOutcomes";
import type { PendingAppointment } from "@/lib/api/outcomes";
import { formatDateTimeBr } from "@/lib/clinical/display";
import type { AppointmentSituation } from "@/types/db";

const CHOICES: Array<{ label: string; situation: AppointmentSituation }> = [
  { label: "Realizada", situation: "realizada" },
  { label: "Falta", situation: "faltou" },
  { label: "Cancelada", situation: "cancelada_profissional" },
];

function Who({ a }: { a: PendingAppointment }) {
  return (
    <div className="min-w-0">
      <p className="break-words text-sm font-medium">{a.patient_name}</p>
      <p className="text-xs text-muted-foreground">{formatDateTimeBr(a.starts_at)}</p>
    </div>
  );
}

const ROW = "flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between";

export function OutcomePendingCard({ clinicId }: { clinicId: string | null }) {
  const q = useOutcomes(clinicId);
  const situation = useSituationMutation(clinicId ?? "");
  const navigate = useNavigate();
  const [start, setStart] = useState<PendingAppointment | null>(null);
  const data = q.data;
  if (!data?.enabled || (data.outcomes.length === 0 && data.records.length === 0)) return null;

  const mark = (id: string, value: AppointmentSituation) => situation.mutate({ id, situation: value }, { onSuccess: () => void q.refetch() });

  return (
    <Card data-testid="outcome-pending">
      <CardHeader className="pb-2"><CardTitle>Consultas para fechar</CardTitle></CardHeader>
      <CardContent className="space-y-4">
        {situation.isError ? <p role="alert" className="text-sm text-destructive">Não foi possível registrar. Tente de novo.</p> : null}
        {data.outcomes.length ? (
          <section>
            <h3 className="text-sm text-muted-foreground">Realizada ou falta? ({data.outcomes.length})</h3>
            <ul className="divide-y divide-border">
              {data.outcomes.map((a) => (
                <li key={a.id} className={ROW}>
                  <Who a={a} />
                  <div className="flex flex-wrap gap-2">
                    {CHOICES.map((c) => (
                      <Button key={c.situation} variant="outline" disabled={situation.isPending} aria-label={`${c.label}: ${a.patient_name}`} onClick={() => mark(a.id, c.situation)}>{c.label}</Button>
                    ))}
                  </div>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
        {data.records.length ? (
          <section>
            <h3 className="text-sm text-muted-foreground">Realizadas sem prontuário finalizado ({data.records.length})</h3>
            <ul className="divide-y divide-border">
              {data.records.map((a) => (
                <li key={a.id} className={ROW}>
                  <Who a={a} />
                  <Button variant="outline" className="self-start sm:self-auto" aria-label={`${a.encounter_id ? "Continuar" : "Abrir"} prontuário: ${a.patient_name}`}
                    onClick={() => (a.encounter_id ? navigate(`/pacientes/${a.patient_id}/atendimento/${a.encounter_id}`) : setStart(a))}>
                    {a.encounter_id ? "Continuar prontuário" : "Abrir prontuário"}
                  </Button>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
        {start ? <StartEncounterDialog patientId={start.patient_id} appointmentId={start.id} open onOpenChange={(o) => { if (!o) setStart(null); }} /> : null}
      </CardContent>
    </Card>
  );
}
