// Consentimento das mensagens automáticas na ficha (Quadro #3428, C20): só aparece com a régua ligada na clínica.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { registerConsent, rulesDetail } from "@/lib/api/followup";
import { followupErrorText } from "@/lib/domain/followup";
import { useClinicFeature } from "@/hooks/useClinicFeatures";

function Row({ patientId }: { patientId: string }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["followup", "rules", patientId], queryFn: () => rulesDetail(patientId) });
  const save = useMutation({ mutationFn: (v: boolean) => registerConsent(patientId, v), onSuccess: () => void qc.invalidateQueries({ queryKey: ["followup"] }) });
  const d = q.data;
  if (!d) return null;
  return (
    <div className="min-w-0 text-sm">
      <label className="flex min-h-11 items-center gap-2">
        <input type="checkbox" className="h-4 w-4 accent-primary" checked={d.consent === true} disabled={d.opted_out_by_patient || save.isPending} onChange={(e) => save.mutate(e.target.checked)} />
        <span>Aceita mensagens automáticas de acompanhamento</span>
      </label>
      {d.opted_out_by_patient ? <p className="text-xs text-muted-foreground">O paciente pediu para parar. Só ele pode voltar a aceitar.</p> : null}
      {save.isError ? <p role="alert" className="text-destructive">{followupErrorText(save.error)}</p> : null}
    </div>
  );
}

export function ConsentRow({ patientId, clinicId }: { patientId: string; clinicId: string | null }) {
  return useClinicFeature(clinicId, "followup_rules") ? <Row patientId={patientId} /> : null;
}
