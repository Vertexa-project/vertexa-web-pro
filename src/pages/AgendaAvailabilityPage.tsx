// Agenda › Disponibilidade (Quadro #2055 · E7): dias da semana e faixas de horário por profissional (e unidade) e bloqueios (férias, folga, intervalo, feriado).
// O profissional configura a PRÓPRIA; admin, gestor e Recepção configuram a de qualquer profissional. O servidor decide quem pode.
import { useEffect, useMemo, useState } from "react";
import { Loader2, Plus, ShieldAlert, Trash2 } from "lucide-react";

import { AgendaTabs } from "@/components/agenda/AgendaTabs";
import { PageHeader } from "@/components/PageHeader";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useAgendaAccess, useAgendaMutations, useAgendaPros, useAgendaRequests, useAvailability } from "@/hooks/useAgendaOnline";
import { useCurrentProfessional } from "@/hooks/useCurrentProfessional";
import { useLocations } from "@/hooks/useAgendaE2";
import { agendaErrorText, agendaTabsFor, BLOCK_LABEL, localToISO, validateBands, WEEKDAYS, whenBR, type AgendaBand, type BlockKind } from "@/lib/domain/agendaOnline";

const sel = "h-10 min-w-0 rounded-md border border-input bg-background px-2 text-sm";

export function AgendaAvailabilityPage() {
  const { data: me } = useCurrentProfessional();
  const clinicId = me?.clinicId ?? null;
  const access = useAgendaAccess(clinicId);
  const a = access.data;
  const allowed = Boolean(a && (a.can_manage || a.can_config_own));
  const pros = useAgendaPros(allowed ? clinicId : null);
  const open = useAgendaRequests(a?.can_manage ? clinicId : null);
  const units = (useLocations(allowed ? clinicId : null).data ?? []).filter((u) => u.is_active);
  const primary = units.find((u) => u.is_primary) ?? null;
  const [proId, setProId] = useState<string | null>(null);
  useEffect(() => {
    if (proId || !pros.data?.length) return;
    setProId((pros.data.find((p) => p.is_self) ?? pros.data[0]).id);
  }, [pros.data, proId]);
  const avail = useAvailability(proId);
  const m = useAgendaMutations(clinicId ?? "none", proId);
  const [bands, setBands] = useState<AgendaBand[]>([]);
  const [msg, setMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  useEffect(() => { if (avail.data) setBands(avail.data.bands.map((b) => ({ ...b }))); }, [avail.data]);
  const [kind, setKind] = useState<BlockKind>("folga");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [note, setNote] = useState("");
  const [wide, setWide] = useState(false);
  const [blockMsg, setBlockMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const tabs = useMemo(() => agendaTabsFor(a, open.data?.length ?? 0), [a, open.data]);

  const head = <PageHeader title="Agenda" description="Disponibilidade dos profissionais: dias, faixas de horário por local e bloqueios." />;
  if (access.isLoading || !clinicId) return <div className="space-y-6">{head}<Card><CardContent className="flex items-center gap-3 p-6 text-sm text-muted-foreground"><Loader2 className="h-5 w-5 animate-spin" aria-hidden />Verificando suas permissões…</CardContent></Card></div>;
  if (!allowed) return <div className="space-y-6">{head}<Card><CardContent className="flex items-center gap-3 p-6 text-sm text-muted-foreground"><ShieldAlert className="h-5 w-5 shrink-0" aria-hidden />Seu perfil não configura a disponibilidade da agenda.</CardContent></Card></div>;

  const current = pros.data?.find((p) => p.id === proId) ?? null;
  // Salvar troca o conjunto inteiro: antes de carregar (ou se falhar), a tela não deixa mexer, para não gravar por cima do que existe.
  const loaded = !!avail.data;
  const canEdit = current?.can_config === true && loaded;
  const setBand = (i: number, patch: Partial<AgendaBand>) => setBands((cur) => cur.map((b, k) => (k === i ? { ...b, ...patch } : b)));
  const addBand = (weekday: number) => setBands((cur) => [...cur, { weekday, start_time: "09:00", end_time: "12:00", unit_id: null }]);
  const saveBands = () => {
    setMsg(null);
    const bad = validateBands(bands, primary?.id ?? null);
    if (bad) { setMsg({ kind: "error", text: bad }); return; }
    m.saveBands.mutateAsync([proId as string, bands]).then(() => setMsg({ kind: "ok", text: "Disponibilidade salva." })).catch((e) => setMsg({ kind: "error", text: agendaErrorText(e) }));
  };
  const addBlock = () => {
    setBlockMsg(null);
    if (!from || !to || localToISO(to) <= localToISO(from)) { setBlockMsg({ kind: "error", text: "Escolha o início e um fim depois do início." }); return; }
    m.addBlock.mutateAsync({ clinicId, professionalId: wide ? null : proId, startsAt: localToISO(from), endsAt: localToISO(to), kind: wide ? "feriado" : kind, note: note.trim() || null })
      .then((r) => { setBlockMsg({ kind: "ok", text: r.conflicts > 0 ? `Bloqueio salvo. ${r.conflicts} consulta(s) já marcada(s) nesse período continuam na agenda: remarque ou cancele se precisar.` : "Bloqueio salvo." }); setFrom(""); setTo(""); setNote(""); })
      .catch((e) => setBlockMsg({ kind: "error", text: agendaErrorText(e) }));
  };

  return (
    <div className="space-y-6">
      {head}
      <AgendaTabs tabs={tabs} />
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Profissional</CardTitle>
          <CardDescription>{a?.can_manage ? "Escolha de quem é a agenda." : "Você configura a sua própria disponibilidade."}</CardDescription>
        </CardHeader>
        <CardContent>
          <select aria-label="Profissional" className={`${sel} w-full max-w-sm`} value={proId ?? ""} onChange={(e) => setProId(e.target.value)} disabled={(pros.data?.length ?? 0) <= 1}>
            {(pros.data ?? []).map((p) => <option key={p.id} value={p.id}>{p.name}{p.is_self ? " (você)" : ""}</option>)}
          </select>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Dias e horários de atendimento</CardTitle>
          <CardDescription>Para fazer intervalo de almoço, crie duas faixas no mesmo dia (ex.: 09:00–12:00 e 14:00–17:00).{units.length > 1 ? " Dois locais podem ter o mesmo horário: quando uma consulta é marcada em um, o horário sai do outro." : ""}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {avail.isError && !loaded ? (
            <div className="flex flex-wrap items-center gap-3"><p role="alert" className="text-sm text-destructive">Não foi possível carregar os horários.</p><Button size="sm" variant="outline" onClick={() => void avail.refetch()}>Tentar novamente</Button></div>
          ) : !loaded ? <p role="status" className="text-sm text-muted-foreground">Carregando os horários…</p> : null}
          {(loaded ? WEEKDAYS : []).map((w) => {
            const rows = bands.map((b, i) => ({ b, i })).filter((x) => x.b.weekday === w.n);
            return (
              <div key={w.n} className="min-w-0 space-y-2 border-b pb-3 last:border-0" data-testid={`dia-${w.n}`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm font-medium text-foreground">{w.label}</p>
                  {rows.length === 0 ? <span className="text-xs text-muted-foreground">Não atende</span> : null}
                  <Button size="sm" variant="outline" onClick={() => addBand(w.n)} disabled={!canEdit} aria-label={`Adicionar faixa na ${w.label.toLowerCase()}`}><Plus className="h-4 w-4" aria-hidden />Faixa</Button>
                </div>
                {rows.map(({ b, i }) => (
                  <div key={i} className="flex flex-wrap items-center gap-2">
                    <Input type="time" className="w-28" aria-label={`${w.label}: início`} value={b.start_time} onChange={(e) => setBand(i, { start_time: e.target.value })} disabled={!canEdit} />
                    <span className="text-sm text-muted-foreground">até</span>
                    <Input type="time" className="w-28" aria-label={`${w.label}: fim`} value={b.end_time} onChange={(e) => setBand(i, { end_time: e.target.value })} disabled={!canEdit} />
                    {units.length > 1 ? (
                      <select className={sel} aria-label={`${w.label}: local`} value={b.unit_id && b.unit_id !== primary?.id ? b.unit_id : ""} onChange={(e) => setBand(i, { unit_id: e.target.value || null })} disabled={!canEdit}>
                        <option value="">{primary ? `${primary.name} (principal)` : "Local principal"}{!primary || primary.online_booking ? "" : " · só a equipe marca"}</option>
                        {units.filter((u) => u.id !== primary?.id).map((u) => <option key={u.id} value={u.id}>{u.name}{u.is_telemedicine ? " (online)" : ""}{u.online_booking ? "" : " · só a equipe marca"}</option>)}
                      </select>
                    ) : null}
                    <Button size="sm" variant="ghost" aria-label={`Remover faixa da ${w.label.toLowerCase()}`} onClick={() => setBands((cur) => cur.filter((_, k) => k !== i))} disabled={!canEdit}><Trash2 className="h-4 w-4" aria-hidden /></Button>
                  </div>
                ))}
              </div>
            );
          })}
          <div className="flex flex-wrap items-center gap-3">
            <Button onClick={saveBands} disabled={!canEdit || m.saveBands.isPending || !proId}>{m.saveBands.isPending ? "Salvando…" : "Salvar disponibilidade"}</Button>
            {msg ? <p role={msg.kind === "error" ? "alert" : "status"} className={msg.kind === "error" ? "text-sm text-destructive" : "text-sm text-muted-foreground"}>{msg.text}</p> : null}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Bloqueios</CardTitle>
          <CardDescription>Férias, folga, intervalo avulso ou feriado. Nesse período o paciente não vê horário.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1"><label htmlFor="bk-kind" className="text-xs text-muted-foreground">Tipo</label>
              <select id="bk-kind" className={`${sel} w-full`} value={kind} onChange={(e) => setKind(e.target.value as BlockKind)} disabled={wide}>
                {(["ferias", "folga", "intervalo", "outro"] as BlockKind[]).map((k) => <option key={k} value={k}>{BLOCK_LABEL[k]}</option>)}
              </select></div>
            <div className="space-y-1"><label htmlFor="bk-note" className="text-xs text-muted-foreground">Observação (opcional)</label><Input id="bk-note" maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} /></div>
            <div className="space-y-1"><label htmlFor="bk-from" className="text-xs text-muted-foreground">Início</label><Input id="bk-from" type="datetime-local" value={from} onChange={(e) => setFrom(e.target.value)} /></div>
            <div className="space-y-1"><label htmlFor="bk-to" className="text-xs text-muted-foreground">Fim</label><Input id="bk-to" type="datetime-local" value={to} onChange={(e) => setTo(e.target.value)} /></div>
          </div>
          {a?.can_manage ? (
            <label className="flex items-center gap-2 text-sm text-foreground"><input type="checkbox" className="h-4 w-4 accent-primary" checked={wide} onChange={(e) => setWide(e.target.checked)} />Feriado da clínica (vale para todos os profissionais)</label>
          ) : null}
          <div className="flex flex-wrap items-center gap-3">
            <Button onClick={addBlock} disabled={m.addBlock.isPending || (!canEdit && !wide)}>{m.addBlock.isPending ? "Salvando…" : "Bloquear período"}</Button>
            {blockMsg ? <p role={blockMsg.kind === "error" ? "alert" : "status"} className={blockMsg.kind === "error" ? "text-sm text-destructive" : "text-sm text-muted-foreground"}>{blockMsg.text}</p> : null}
          </div>
          <ul className="space-y-2" aria-label="Bloqueios cadastrados">
            {(avail.data?.blocks ?? []).length === 0 ? <li className="text-sm text-muted-foreground">Nenhum bloqueio.</li> : null}
            {(avail.data?.blocks ?? []).map((b) => (
              <li key={b.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-2.5 text-sm" data-testid="bloqueio">
                <span className="min-w-0 break-words"><strong>{BLOCK_LABEL[b.kind]}{b.clinic_wide ? " · toda a clínica" : ""}</strong> · {whenBR(b.starts_at)} até {whenBR(b.ends_at)}{b.note ? ` · ${b.note}` : ""}</span>
                <Button size="sm" variant="ghost" aria-label={`Remover bloqueio de ${whenBR(b.starts_at)}`} onClick={() => m.removeBlock.mutate(b.id)} disabled={m.removeBlock.isPending || (b.clinic_wide && !a?.can_manage) || (!b.clinic_wide && !canEdit)}><Trash2 className="h-4 w-4" aria-hidden /></Button>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
    </div>
  );
}
