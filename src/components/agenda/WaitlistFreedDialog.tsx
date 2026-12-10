import { useState } from "react";

import { WaitlistScheduleDialog } from "@/components/agenda/WaitlistScheduleDialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { whenBR } from "@/lib/domain/agendaOnline";
import { preferenceText, type WaitlistEntry } from "@/lib/domain/agendaE2";
import type { AppointmentView } from "@/types/db";

/** Abre quando um horário é liberado (cancelamento ou falta): quem espera por aquele serviço e local, e o botão Marcar. */
export function WaitlistFreedDialog({ clinicId, freed, entries, defaultProfessionalId, onClose }: {
  clinicId: string; freed: AppointmentView | null; entries: WaitlistEntry[]; defaultProfessionalId: string | null; onClose: () => void;
}) {
  const [picked, setPicked] = useState<WaitlistEntry | null>(null);
  const [done, setDone] = useState<string[]>([]);
  return (
    <>
      <Dialog open={freed !== null && entries.length > 0} onOpenChange={(o) => (!o ? onClose() : undefined)}>
        <DialogContent className="max-w-[calc(100vw-1.5rem)] sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>Horário liberado: lista de espera</DialogTitle>
            <DialogDescription>
              {freed ? `${freed.title} em ${whenBR(freed.starts_at)}. ` : ""}Estas pessoas esperam por esse serviço e local. Marque quem puder ocupar o horário.
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="min-w-0 space-y-2">
            <ul className="space-y-2" aria-label="Pessoas na lista de espera">
              {entries.map((e) => (
                <li key={e.id} className="min-w-0 space-y-1 rounded-lg border p-3 text-sm" data-testid="item-espera">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="min-w-0 break-words font-medium">{e.patient_name}</span>
                    <span className="flex flex-wrap items-center gap-1.5">
                      {e.fits ? <Badge tone="success">Combina com o horário</Badge> : null}
                      <Button type="button" size="sm" onClick={() => setPicked(e)} disabled={done.includes(e.id)} aria-label={`Marcar ${e.patient_name}`}>{done.includes(e.id) ? "Marcada" : "Marcar"}</Button>
                    </span>
                  </div>
                  <p className="min-w-0 break-words text-xs text-muted-foreground">{e.service_name ?? "Qualquer serviço"} · {e.unit_name ?? "Qualquer local"} · {preferenceText(e)}</p>
                  {e.note ? <p className="min-w-0 break-words text-xs text-muted-foreground">“{e.note}”</p> : null}
                </li>
              ))}
            </ul>
          </DialogBody>
          <DialogFooter><Button type="button" variant="outline" onClick={onClose}>Fechar</Button></DialogFooter>
        </DialogContent>
      </Dialog>
      <WaitlistScheduleDialog clinicId={clinicId} entry={picked} defaultProfessionalId={freed?.professional_id ?? defaultProfessionalId} suggestedStartISO={freed?.starts_at ?? null}
        onClose={() => setPicked(null)} onDone={() => { if (picked) setDone((d) => [...d, picked.id]); }} />
    </>
  );
}
