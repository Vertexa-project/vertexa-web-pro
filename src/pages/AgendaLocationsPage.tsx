// Agenda › Locais (Quadro #2570 · E2): onde a clínica atende (consultório, telemedicina…). O local é a unidade da clínica, com endereço, "é teleconsulta",
// "aparece para o paciente marcar pelo app" e orientações ao paciente. Também guarda o texto de orientações da clínica inteira. O servidor decide quem grava.
import { useEffect, useMemo, useState } from "react";
import { Loader2, MapPin, Pencil, Plus, ShieldAlert } from "lucide-react";

import { AgendaTabs } from "@/components/agenda/AgendaTabs";
import { PromoKitCard } from "@/components/agenda/PromoKitCard";
import { PublicPageCard } from "@/components/agenda/PublicPageCard";
import { RoomsCard } from "@/components/agenda/RoomsCard";
import { EmptyState } from "@/components/feedback/EmptyState";
import { ErrorState } from "@/components/feedback/ErrorState";
import { LoadingState } from "@/components/feedback/LoadingState";
import { ActiveBadge, CheckField, Field, FinTable, FormDialog } from "@/components/fin/FinUi";
import { PageHeader } from "@/components/PageHeader";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useAgendaAccess, useAgendaRequests } from "@/hooks/useAgendaOnline";
import { useClinicNotice, useLocationMutations, useLocations } from "@/hooks/useAgendaE2";
import { useCurrentProfessional } from "@/hooks/useCurrentProfessional";
import { agendaErrorText, agendaTabsFor } from "@/lib/domain/agendaOnline";
import type { AgendaLocation } from "@/lib/domain/agendaE2";

function LocationForm({ clinicId, location, onClose }: { clinicId: string; location: AgendaLocation | "new" | null; onClose: () => void }) {
  const editing = location && location !== "new" ? location : null;
  const { save } = useLocationMutations(clinicId);
  const [name, setName] = useState(editing?.name ?? "");
  const [address, setAddress] = useState(editing?.address ?? "");
  const [tele, setTele] = useState(editing?.is_telemedicine ?? false);
  const [online, setOnline] = useState(editing?.online_booking ?? true);
  const [notice, setNotice] = useState(editing?.patient_notice ?? "");
  const [active, setActive] = useState(editing?.is_active ?? true);
  const [error, setError] = useState<string | null>(null);
  const [fe, setFe] = useState<Record<string, string>>({});

  function submit() {
    const errs: Record<string, string> = {};
    if (!name.trim()) errs.name = "Informe o nome do local.";
    if (!editing && !tele && !address.trim()) errs.address = "Informe o endereço (ou marque como teleconsulta).";
    setFe(errs);
    if (Object.keys(errs).length > 0) return setError(null);
    setError(null);
    save.mutate({ id: editing?.id ?? null, name, address, telemedicine: tele, online, notice, active }, {
      onSuccess: onClose,
      onError: (e) => setError(agendaErrorText(e)),
    });
  }
  return (
    <FormDialog open={location !== null} onOpenChange={(o) => (!o ? onClose() : undefined)} title={editing ? "Editar local" : "Novo local"} pending={save.isPending} error={error} onSubmit={submit}
      description="Cada consulta pertence a um local. A disponibilidade de cada profissional também é definida por local.">
      <Field label="Nome do local" htmlFor="loc-name" error={fe.name}><Input id="loc-name" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} autoFocus /></Field>
      <CheckField id="loc-tele" label="É teleconsulta (atendimento por vídeo)" checked={tele} onChange={setTele} />
      <Field label={tele ? "Endereço (opcional)" : "Endereço"} htmlFor="loc-address" error={fe.address}><Input id="loc-address" value={address} maxLength={200} onChange={(e) => setAddress(e.target.value)} placeholder="Rua, número, cidade" /></Field>
      <CheckField id="loc-online" label="O paciente pode marcar este local pelo app" checked={online} onChange={setOnline} hint="Desmarcado: só a equipe marca consultas neste local." />
      <Field label="Orientações ao paciente deste local (opcional)" htmlFor="loc-notice" hint="Vale no lugar do texto geral da clínica. O paciente lê e aceita ao marcar pelo app.">
        <Textarea id="loc-notice" rows={3} maxLength={1500} value={notice} onChange={(e) => setNotice(e.target.value)} />
      </Field>
      {editing && !editing.is_primary ? <CheckField id="loc-active" label="Local ativo" checked={active} onChange={setActive} /> : null}
      {editing?.is_primary ? <p className="text-xs text-muted-foreground">Este é o local principal: pode ser editado, mas não desativado.</p> : null}
    </FormDialog>
  );
}

function ClinicNoticeCard({ clinicId }: { clinicId: string }) {
  const saved = useClinicNotice(clinicId);
  const { saveNotice } = useLocationMutations(clinicId);
  const [text, setText] = useState("");
  const [msg, setMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  useEffect(() => { if (saved.data !== undefined) setText(saved.data); }, [saved.data]);
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Orientações ao paciente (clínica toda)</CardTitle>
        <CardDescription>O paciente lê este texto e precisa aceitar para marcar pelo app. O aceite fica registrado na consulta, com dia e hora. Um local pode ter texto próprio, que vale no lugar deste. Em branco: sem aviso.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <Textarea aria-label="Orientações ao paciente" rows={4} maxLength={1500} value={text} onChange={(e) => setText(e.target.value)} placeholder="Ex.: Cancelamentos com menos de 24 horas são cobrados." disabled={saved.isLoading} />
        <div className="flex flex-wrap items-center gap-3">
          <Button onClick={() => { setMsg(null); saveNotice.mutate(text, { onSuccess: () => setMsg({ kind: "ok", text: "Orientações salvas." }), onError: (e) => setMsg({ kind: "error", text: agendaErrorText(e) }) }); }} disabled={saveNotice.isPending || saved.isLoading}>
            {saveNotice.isPending ? "Salvando…" : "Salvar orientações"}
          </Button>
          {msg ? <p role={msg.kind === "error" ? "alert" : "status"} className={msg.kind === "error" ? "text-sm text-destructive" : "text-sm text-muted-foreground"}>{msg.text}</p> : null}
        </div>
      </CardContent>
    </Card>
  );
}

export function AgendaLocationsPage() {
  const { data: me } = useCurrentProfessional();
  const clinicId = me?.clinicId ?? null;
  const access = useAgendaAccess(clinicId);
  const a = access.data;
  const allowed = Boolean(a?.can_manage);
  const open = useAgendaRequests(allowed ? clinicId : null);
  const tabs = useMemo(() => agendaTabsFor(a, open.data?.length ?? 0), [a, open.data]);
  const list = useLocations(allowed ? clinicId : null);
  const [editing, setEditing] = useState<AgendaLocation | "new" | null>(null);
  const rows = list.data ?? [];

  const head = <PageHeader title="Agenda" description="Locais de atendimento: consultórios e telemedicina." actions={allowed ? <Button onClick={() => setEditing("new")}><Plus aria-hidden /> Novo local</Button> : undefined} />;
  if (access.isLoading || !clinicId) return <div className="space-y-6">{head}<Card><CardContent className="flex items-center gap-3 p-6 text-sm text-muted-foreground"><Loader2 className="h-5 w-5 animate-spin" aria-hidden />Verificando seu acesso…</CardContent></Card></div>;
  if (!allowed) return <div className="space-y-6">{head}<Card><CardContent className="flex items-center gap-3 p-6 text-sm text-muted-foreground"><ShieldAlert className="h-5 w-5 shrink-0" aria-hidden />Apenas o administrador, o gestor ou a Recepção cadastram os locais.</CardContent></Card></div>;

  return (
    <div className="space-y-6">
      {head}
      <AgendaTabs tabs={tabs} />
      {list.isLoading ? <LoadingState /> : list.isError ? <ErrorState onRetry={() => void list.refetch()} /> : rows.length === 0 ? (
        <EmptyState icon={MapPin} title="Nenhum local" description="Cadastre onde você atende: consultório, clínica ou telemedicina." />
      ) : (
        <FinTable
          label="Locais de atendimento" rows={rows} rowKey={(l) => l.id}
          columns={[
            { header: "Local", role: "title", cell: (l) => <>{l.name} {l.is_primary ? <Badge tone="primary" className="ml-1">Principal</Badge> : null}</> },
            { header: "Situação", role: "badge", cell: (l) => <ActiveBadge active={l.is_active} /> },
            { header: "Tipo", cell: (l) => (l.is_telemedicine ? <Badge tone="info">Teleconsulta</Badge> : <Badge tone="muted">Presencial</Badge>) },
            { header: "Endereço", wide: true, cell: (l) => l.address ?? "—" },
            { header: "Marcação pelo app", className: "hidden sm:table-cell", headClassName: "hidden sm:table-cell", cell: (l) => (l.online_booking ? "Sim" : "Não") },
            { header: "Orientações próprias", className: "hidden sm:table-cell", headClassName: "hidden sm:table-cell", cell: (l) => (l.patient_notice ? "Sim" : "Não") },
            { header: "Ações", role: "action", cell: (l) => <Button size="sm" variant="outline" onClick={() => setEditing(l)} aria-label={`Editar ${l.name}`}><Pencil aria-hidden /> Editar</Button> },
          ]}
        />
      )}
      {a?.is_admin ? <RoomsCard clinicId={clinicId} locations={rows} /> : null}
      <ClinicNoticeCard clinicId={clinicId} />
      <PublicPageCard clinicId={clinicId} />
      <PromoKitCard clinicId={clinicId} />
      <LocationForm key={editing === "new" ? "new" : editing?.id ?? "none"} clinicId={clinicId} location={editing} onClose={() => setEditing(null)} />
    </div>
  );
}
