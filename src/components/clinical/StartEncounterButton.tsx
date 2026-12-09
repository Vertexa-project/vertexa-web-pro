import { useState } from "react";
import { Mic } from "lucide-react";

import { StartEncounterDialog } from "@/components/clinical/StartEncounterDialog";
import { Button } from "@/components/ui/button";

/** "Iniciar atendimento": abre a escolha de tipo e modelo e, ao confirmar, cria o atendimento e abre o prontuário. */
export function StartEncounterButton({ patientId, variant = "default", label = "Iniciar atendimento", icon = true }: { patientId: string; variant?: "default" | "outline"; label?: string; icon?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant={variant} onClick={() => setOpen(true)} data-tour="start-encounter">
        {icon ? <Mic className="h-4 w-4" aria-hidden /> : null} {label}
      </Button>
      <StartEncounterDialog patientId={patientId} open={open} onOpenChange={setOpen} />
    </>
  );
}
