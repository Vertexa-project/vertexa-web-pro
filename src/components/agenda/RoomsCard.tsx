// Agenda › Locais › Salas (Quadro #3428, E10 C23): o administrador cria, renomeia e desativa as salas de cada local.
import { useState } from "react";
import { Pencil, Plus } from "lucide-react";

import { CheckField, Field, FormDialog, NativeSelect } from "@/components/fin/FinUi";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useRooms, useSaveRoom } from "@/hooks/useClinicRooms";
import { roomErrorText, type ClinicRoom } from "@/lib/domain/clinicRooms";
import type { AgendaLocation } from "@/lib/domain/agendaE2";

function RoomForm({ clinicId, room, locations, onClose }: { clinicId: string; room: ClinicRoom | "new"; locations: AgendaLocation[]; onClose: () => void }) {
  const editing = room === "new" ? null : room;
  const save = useSaveRoom(clinicId);
  const [unitId, setUnitId] = useState(editing?.unit_id ?? locations.find((l) => !l.is_telemedicine)?.id ?? locations[0]?.id ?? "");
  const [name, setName] = useState(editing?.name ?? "");
  const [active, setActive] = useState(editing?.is_active ?? true);
  const [error, setError] = useState<string | null>(null);
  return (
    <FormDialog open onOpenChange={(o) => (!o ? onClose() : undefined)} title={editing ? "Editar sala" : "Nova sala"} pending={save.isPending} error={error}
      description="A sala aparece como campo opcional no compromisso daquele local."
      onSubmit={() => {
        if (!name.trim()) return setError("Informe o nome da sala (até 60 letras).");
        setError(null);
        save.mutate({ id: editing?.id ?? null, unitId, name, active }, { onSuccess: onClose, onError: (e) => setError(roomErrorText(e)) });
      }}>
      {editing ? null : (
        <Field label="Local" htmlFor="room-unit">
          <NativeSelect id="room-unit" value={unitId} onChange={(e) => setUnitId(e.target.value)}>
            {locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
          </NativeSelect>
        </Field>
      )}
      <Field label="Nome da sala" htmlFor="room-name"><Input id="room-name" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} autoFocus /></Field>
      {editing ? <CheckField id="room-active" label="Sala ativa" checked={active} onChange={setActive} hint="Desativada: não entra em novos compromissos; os já marcados continuam." /> : null}
    </FormDialog>
  );
}

export function RoomsCard({ clinicId, locations }: { clinicId: string; locations: AgendaLocation[] }) {
  const list = useRooms(clinicId);
  const [editing, setEditing] = useState<ClinicRoom | "new" | null>(null);
  const rooms = list.data ?? [];
  const active = locations.filter((l) => l.is_active);
  return (
    <Card>
      <CardHeader className="gap-3 space-y-0 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1.5">
          <CardTitle className="text-base">Salas</CardTitle>
          <CardDescription>Cadastre as salas de cada local para marcar onde cada consulta acontece e ser avisado quando duas caírem na mesma sala.</CardDescription>
        </div>
        <Button className="shrink-0" onClick={() => setEditing("new")} disabled={active.length === 0}><Plus aria-hidden /> Nova sala</Button>
      </CardHeader>
      <CardContent className="space-y-4">
        {list.isLoading ? <p className="text-sm text-muted-foreground">Carregando salas…</p>
          : list.isError ? <p role="alert" className="text-sm text-destructive">Não foi possível carregar as salas. <Button size="sm" variant="outline" onClick={() => void list.refetch()}>Tentar novamente</Button></p>
          : rooms.length === 0 ? <p className="text-sm text-muted-foreground">Nenhuma sala cadastrada. Sem salas, o compromisso não mostra o campo.</p>
          : locations.filter((l) => rooms.some((r) => r.unit_id === l.id)).map((l) => (
            <div key={l.id} className="space-y-2">
              <h3 className="text-sm font-medium">{l.name}</h3>
              <ul className="divide-y rounded-md border">
                {rooms.filter((r) => r.unit_id === l.id).map((r) => (
                  <li key={r.id} className="flex items-center justify-between gap-3 px-3 py-2">
                    <span className="flex min-w-0 flex-wrap items-center gap-2 text-sm"><span className="break-words">{r.name}</span>{r.is_active ? null : <Badge tone="muted">Desativada</Badge>}</span>
                    <Button size="sm" variant="outline" className="min-h-10 shrink-0" aria-label={`Editar sala ${r.name}`} onClick={() => setEditing(r)}><Pencil aria-hidden /> Editar</Button>
                  </li>
                ))}
              </ul>
            </div>
          ))}
      </CardContent>
      {editing ? <RoomForm key={editing === "new" ? "new" : editing.id} clinicId={clinicId} room={editing} locations={editing === "new" ? active : locations} onClose={() => setEditing(null)} /> : null}
    </Card>
  );
}
