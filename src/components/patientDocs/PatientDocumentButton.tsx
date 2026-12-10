import { useState } from "react";
import { FileSignature } from "lucide-react";

import { PatientDocumentDialog } from "@/components/patientDocs/PatientDocumentDialog";
import { Button } from "@/components/ui/button";
import { useDocContext } from "@/hooks/useClinicalDocs";

/** «Documento ao paciente» (declaração de comparecimento e outros modelos). Só para quem tem acesso clínico; sem registro profissional o botão fica desabilitado e explica por quê. */
export function PatientDocumentButton({ patientId, patientName, encounterId, agendaAppointmentId }: { patientId: string; patientName?: string; encounterId?: string | null; agendaAppointmentId?: string | null }) {
  const { clinicId, access } = useDocContext();
  const [open, setOpen] = useState(false);
  if (!clinicId || access.kind !== "clinical") return null;
  const why = access.registry_missing ? "Cadastre seu registro (CRM etc.) em Configurações › Modelos de documento ao paciente para emitir." : !access.can_emit ? "Só profissional com registro cadastrado emite documentos." : undefined;
  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)} disabled={!access.can_emit} title={why} aria-describedby={why ? "pdoc-motivo" : undefined}>
        <FileSignature className="h-4 w-4" aria-hidden /> Documento ao paciente
      </Button>
      {why ? <span id="pdoc-motivo" className="sr-only">{why}</span> : null}
      {open ? <PatientDocumentDialog target={{ patientId, patientName, encounterId, agendaAppointmentId }} onClose={() => setOpen(false)} /> : null}
    </>
  );
}
