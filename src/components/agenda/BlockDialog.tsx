import { useState, type ReactNode } from "react";
import { addHours, format } from "date-fns";

import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAgendaQuickMutations } from "@/hooks/useAgendaQuick";
import { useAgendaPros } from "@/hooks/useAgendaOnline";
import { BLOCK_REPEAT, MAX_REPEAT, blockPeriods, blockTitle, type BlockRepeat, type CalendarBlock } from "@/lib/domain/agendaExtras";
import { BLOCK_LABEL, whenBR, type BlockKind } from "@/lib/domain/agendaOnline";

const sel = "h-10 w-full rounded-md border border-input bg-background px-2 text-sm";
const local = (d: Date) => format(d, "yyyy-MM-dd'T'HH:mm");

interface Props {
  onClose: () => void;
  clinicId: string;
  /** Bloqueio aberto pelo calendário; nulo = novo. */
  existing: CalendarBlock | null;
  initialStart?: Date | null;
  defaultProfessionalId: string | null;
  /** Quem opera a agenda pode bloquear a clínica toda. */
  wholeClinic: boolean;
  tabs?: ReactNode;
}

/** Aba Bloqueio (Quadro #3428, C17): o período some do agendamento online; o motivo só a equipe vê. */
export function BlockDialog({ onClose, clinicId, existing, initialStart = null, defaultProfessionalId, wholeClinic, tabs }: Props) {
  const pros = useAgendaPros(clinicId).data ?? [];
  const m = useAgendaQuickMutations();
  const start = initialStart ?? new Date(new Date().setHours(9, 0, 0, 0));
  const [pro, setPro] = useState(defaultProfessionalId ?? "");
  const [kind, setKind] = useState<BlockKind>("outro");
  const [from, setFrom] = useState(local(start));
  const [to, setTo] = useState(local(addHours(start, 1)));
  const [note, setNote] = useState("");
  const [repeat, setRepeat] = useState<BlockRepeat>("nenhuma");
  const [times, setTimes] = useState("4");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  // sem a própria pessoa na lista de quem atende, começa no primeiro (ou na clínica toda)
  const chosen = pros.some((p) => p.id === pro) ? pro : pro === "clinica" && wholeClinic ? pro : (pros[0]?.id ?? (wholeClinic ? "clinica" : ""));
  const pending = m.addBlock.isPending || m.removeBlock.isPending;

  function save() {
    const s = new Date(from);
    const e = new Date(to);
    if (!chosen) return setError("Escolha o profissional.");
    if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime()) || e <= s) return setError("O fim do bloqueio deve ser depois do início.");
    const n = Number(times);
    if (repeat !== "nenhuma" && !(Number.isInteger(n) && n >= 2 && n <= MAX_REPEAT)) return setError(`Informe quantas vezes, de 2 a ${MAX_REPEAT}.`);
    setError(null);
    m.addBlock.mutate(
      { clinicId, professionalId: chosen === "clinica" ? null : chosen, periods: blockPeriods(s, e, repeat, n), kind, note: note.trim() || null },
      {
        onSuccess: (r) => (r.conflicts > 0 ? setDone(`Bloqueio salvo. ${r.conflicts === 1 ? "1 consulta já marcada cai" : `${r.conflicts} consultas já marcadas caem`} nesse período; nenhuma foi cancelada.`) : onClose()),
        onError: () => setError("Não foi possível salvar o bloqueio. Confira o período e tente de novo."),
      },
    );
  }

  function remove(following: boolean) {
    if (!existing || !window.confirm(following ? "Excluir este bloqueio e os próximos da repetição?" : "Excluir este bloqueio?")) return;
    setError(null);
    m.removeBlock.mutate({ id: existing.id, following }, { onSuccess: onClose, onError: () => setError("Não foi possível excluir o bloqueio. Tente de novo.") });
  }

  const proName = pros.find((p) => p.id === existing?.professional_id)?.name ?? null;
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{existing ? "Bloqueio" : "Novo bloqueio"}</DialogTitle>
          <DialogDescription>Nesse período o paciente não vê horário no agendamento online.</DialogDescription>
        </DialogHeader>
        <DialogBody className="space-y-4">
          {tabs}
          {existing ? (
            <div className="space-y-1 text-sm">
              <p className="break-words font-medium">{blockTitle(existing, proName)}</p>
              <p className="text-muted-foreground">{whenBR(existing.starts_at)} até {whenBR(existing.ends_at)}</p>
              <p className="text-xs text-muted-foreground">O motivo aparece só para a equipe.</p>
            </div>
          ) : done ? (
            <p role="status" className="text-sm">{done}</p>
          ) : (
            <>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="bl-pro">Profissional</Label>
                  <select id="bl-pro" className={sel} value={chosen} onChange={(e) => setPro(e.target.value)}>
                    {pros.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                    {wholeClinic ? <option value="clinica">Toda a clínica</option> : null}
                  </select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="bl-kind">Tipo</Label>
                  <select id="bl-kind" className={sel} value={kind} onChange={(e) => setKind(e.target.value as BlockKind)}>
                    {(Object.keys(BLOCK_LABEL) as BlockKind[]).map((k) => <option key={k} value={k}>{BLOCK_LABEL[k]}</option>)}
                  </select>
                </div>
                <div className="space-y-1.5"><Label htmlFor="bl-from">Início</Label><Input id="bl-from" type="datetime-local" value={from} onChange={(e) => setFrom(e.target.value)} /></div>
                <div className="space-y-1.5"><Label htmlFor="bl-to">Fim</Label><Input id="bl-to" type="datetime-local" value={to} onChange={(e) => setTo(e.target.value)} /></div>
                <div className="space-y-1.5">
                  <Label htmlFor="bl-repeat">Repetir</Label>
                  <select id="bl-repeat" className={sel} value={repeat} onChange={(e) => setRepeat(e.target.value as BlockRepeat)}>
                    {(Object.keys(BLOCK_REPEAT) as BlockRepeat[]).map((k) => <option key={k} value={k}>{BLOCK_REPEAT[k]}</option>)}
                  </select>
                </div>
                {repeat !== "nenhuma" ? <div className="space-y-1.5"><Label htmlFor="bl-times">Quantas vezes (com a primeira)</Label><Input id="bl-times" type="number" min={2} max={MAX_REPEAT} value={times} onChange={(e) => setTimes(e.target.value)} /></div> : null}
              </div>
              <div className="space-y-1.5"><Label htmlFor="bl-note">Motivo (só a equipe vê)</Label><Input id="bl-note" maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} /></div>
            </>
          )}
          {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
        </DialogBody>
        <DialogFooter>
          {existing?.can_edit ? (
            <>
              <Button variant="outline" className="min-h-10 text-destructive" disabled={pending} onClick={() => remove(false)}>Excluir</Button>
              {existing.series_id ? <Button variant="outline" className="mr-auto min-h-10 text-destructive" disabled={pending} onClick={() => remove(true)}>Excluir este e os próximos</Button> : null}
            </>
          ) : null}
          <Button variant="outline" className="min-h-10" onClick={onClose} disabled={pending}>{existing || done ? "Fechar" : "Cancelar"}</Button>
          {!existing && !done ? <Button className="min-h-10" onClick={save} disabled={pending}>{pending ? "Salvando…" : "Bloquear período"}</Button> : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
