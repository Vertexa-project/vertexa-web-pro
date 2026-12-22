import { useState } from "react";
import { FlaskConical } from "lucide-react";

import { ExamRequestDialog } from "@/components/exams/ExamRequestDialog";
import { Button } from "@/components/ui/button";
import { useDocContext } from "@/hooks/useClinicalDocs";

/** «Novo pedido de exames» pelos modelos. Só aparece para quem tem acesso clínico (Recepção, Financeiro e Estoque não veem); sem registro profissional fica desabilitado e explica por quê. */
export function ExamRequestButton({ patientId, patientName, encounterId, variant = "outline", onClosed }: {
  patientId: string; patientName?: string; encounterId?: string | null; variant?: "default" | "outline"; onClosed?: () => void;
}) {
  const { clinicId, access } = useDocContext();
  const [open, setOpen] = useState(false);
  if (!clinicId || access.kind !== "clinical") return null;
  const why = access.registry_missing ? "Cadastre seu conselho/registro no perfil para emitir pedidos." : !access.can_emit ? "Só profissional com conselho/registro cadastrado emite pedidos." : undefined;
  return (
    <>
      <Button variant={variant} onClick={() => setOpen(true)} disabled={!access.can_emit} title={why} aria-describedby={why ? "novo-exame-motivo" : undefined}>
        <FlaskConical className="h-4 w-4" aria-hidden /> Novo pedido de exames
      </Button>
      {why ? <span id="novo-exame-motivo" className="sr-only">{why}</span> : null}
      {open ? <ExamRequestDialog patientId={patientId} patientName={patientName} encounterId={encounterId} onClose={() => { setOpen(false); onClosed?.(); }} /> : null}
    </>
  );
}
