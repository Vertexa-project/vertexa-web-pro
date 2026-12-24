// Avisos da régua para a equipe (Quadro #3428, C20): somem sozinhos quando o paciente age ou quando alguém resolve.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { Button } from "@/components/ui/button";
import { alertsList, examAnalyzed, resolveAlert, type FollowupAlert } from "@/lib/api/followup";
import { ALERT_LABEL, dayBr, followupErrorText } from "@/lib/domain/followup";

export function FollowupAlerts({ clinicId }: { clinicId: string }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["followup", "alerts", clinicId], queryFn: () => alertsList(clinicId) });
  const done = useMutation({
    mutationFn: (a: FollowupAlert) => (a.item_id ? examAnalyzed(a.item_id) : resolveAlert(a.id)),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["followup"] }),
  });
  if (!q.data?.length) return null;
  return (
    <section aria-label="Avisos para a equipe" className="min-w-0 space-y-2 rounded-lg border border-warning/40 bg-warning/5 p-4">
      <h2 className="text-sm font-semibold text-foreground">Avisos para a equipe ({q.data.length})</h2>
      <ul className="max-h-72 divide-y overflow-y-auto">
        {q.data.map((a) => (
          <li key={a.id} className="flex min-w-0 flex-wrap items-center justify-between gap-2 py-2 text-sm">
            <span className="min-w-0 break-words"><strong className="font-medium">{a.patient_name}</strong>: {ALERT_LABEL[a.kind] ?? a.kind} ({dayBr(a.at)})</span>
            <Button variant="outline" className="h-11" disabled={done.isPending} onClick={() => done.mutate(a)}>{a.item_id ? "Marcar como analisado" : "Resolvido"}</Button>
          </li>
        ))}
      </ul>
      {done.isError ? <p role="alert" className="text-sm text-destructive">{followupErrorText(done.error)}</p> : null}
    </section>
  );
}
