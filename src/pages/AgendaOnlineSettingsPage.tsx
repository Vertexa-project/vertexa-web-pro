// Configurações › Agenda online (Quadro #2055 · E7): liga/desliga o autoagendamento (nasce desligado), regras, serviços com duração e quem atende.
import { useEffect, useState } from "react";
import { Loader2, ShieldAlert } from "lucide-react";
import { Link } from "react-router-dom";

import { PageHeader } from "@/components/PageHeader";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useAgendaAccess, useAgendaMutations, useAgendaPros, useAgendaServices, useAgendaSettings } from "@/hooks/useAgendaOnline";
import { useCurrentProfessional } from "@/hooks/useCurrentProfessional";
import { agendaErrorText, CONFIRM_LABEL, DEFAULT_SETTINGS, type AgendaService, type AgendaSettings } from "@/lib/domain/agendaOnline";

const sel = "h-10 w-full min-w-0 rounded-md border border-input bg-background px-3 text-sm";

function Num({ id, label, hint, value, min, max, onChange }: { id: string; label: string; hint: string; value: number; min: number; max: number; onChange: (n: number) => void }) {
  return (
    <div className="min-w-0 space-y-1">
      <label htmlFor={id} className="text-sm font-medium text-foreground">{label}</label>
      <Input id={id} type="number" inputMode="numeric" min={min} max={max} value={Number.isFinite(value) ? value : ""} onChange={(e) => onChange(e.target.value === "" ? NaN : Number(e.target.value))} />
      <p className="text-xs text-muted-foreground">{hint}</p>
    </div>
  );
}

function ServiceRow({ s, pros, busy, onSave }: { s: AgendaService; pros: { id: string; name: string }[]; busy: boolean; onSave: (v: { serviceId: string; durationMin: number; online: boolean; professionalIds: string[] }) => void }) {
  const [duration, setDuration] = useState<number>(s.duration_min ?? 30);
  const [online, setOnline] = useState(s.online_enabled);
  const [ids, setIds] = useState<string[]>(s.professional_ids);
  useEffect(() => { setDuration(s.duration_min ?? 30); setOnline(s.online_enabled); setIds(s.professional_ids); }, [s]);
  const dirty = duration !== (s.duration_min ?? 30) || online !== s.online_enabled || [...ids].sort().join() !== [...s.professional_ids].sort().join() || s.duration_min == null;
  return (
    <li className="min-w-0 space-y-3 rounded-lg border p-3" data-testid="servico-agenda">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="min-w-0 break-words text-sm font-semibold text-foreground">{s.name}</p>
        <label className="flex items-center gap-2 text-sm text-foreground">
          <input type="checkbox" className="h-4 w-4 accent-primary" checked={online} onChange={(e) => setOnline(e.target.checked)} aria-label={`Liberar ${s.name} para o paciente marcar no app`} />
          Paciente pode marcar pelo app
        </label>
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <div className="w-32 space-y-1">
          <label htmlFor={`dur-${s.id}`} className="text-xs text-muted-foreground">Duração (minutos)</label>
          <Input id={`dur-${s.id}`} type="number" inputMode="numeric" min={5} max={480} value={Number.isFinite(duration) ? duration : ""} onChange={(e) => setDuration(e.target.value === "" ? NaN : Number(e.target.value))} />
        </div>
      </div>
      <fieldset className="min-w-0">
        <legend className="text-xs text-muted-foreground">Quem atende</legend>
        <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
          {pros.map((p) => (
            <label key={p.id} className="flex items-center gap-2 text-sm text-foreground">
              <input type="checkbox" className="h-4 w-4 accent-primary" checked={ids.includes(p.id)} onChange={(e) => setIds((cur) => (e.target.checked ? [...cur, p.id] : cur.filter((x) => x !== p.id)))} />{p.name}
            </label>
          ))}
        </div>
      </fieldset>
      <Button size="sm" disabled={busy || !dirty || !Number.isFinite(duration)} onClick={() => onSave({ serviceId: s.id, durationMin: duration, online, professionalIds: ids })}>{busy ? "Salvando…" : "Salvar serviço"}</Button>
    </li>
  );
}

export function AgendaOnlineSettingsPage() {
  const { data: me } = useCurrentProfessional();
  const clinicId = me?.clinicId ?? null;
  const access = useAgendaAccess(clinicId);
  const allowed = access.data?.can_manage === true;
  const settings = useAgendaSettings(allowed ? clinicId : null);
  const services = useAgendaServices(allowed ? clinicId : null);
  const pros = useAgendaPros(allowed ? clinicId : null);
  const m = useAgendaMutations(clinicId ?? "none", null);
  const [form, setForm] = useState<AgendaSettings>(DEFAULT_SETTINGS);
  const [msg, setMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [svcMsg, setSvcMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  useEffect(() => { if (settings.data) setForm(settings.data); }, [settings.data]);

  const header = <PageHeader title="Agenda online" description="Deixe o paciente marcar, cancelar e remarcar consulta pelo app, dentro das regras da clínica." />;
  if (access.isLoading || !clinicId) return <div className="space-y-6">{header}<Card><CardContent className="flex items-center gap-3 p-6 text-sm text-muted-foreground"><Loader2 className="h-5 w-5 animate-spin" aria-hidden />Verificando suas permissões…</CardContent></Card></div>;
  if (!allowed) return <div className="space-y-6">{header}<Card><CardContent className="flex items-center gap-3 p-6 text-sm text-muted-foreground"><ShieldAlert className="h-5 w-5 shrink-0" aria-hidden />Apenas o administrador, o gestor ou a Recepção configuram a agenda online.</CardContent></Card></div>;

  const numsOk = [form.min_notice_hours, form.max_window_days, form.cancel_notice_hours, form.reminder_hours].every(Number.isFinite);
  const onSave = () => {
    setMsg(null);
    if (!numsOk) { setMsg({ kind: "error", text: "Preencha todos os números das regras." }); return; }
    m.saveSettings.mutateAsync(form).then(() => setMsg({ kind: "ok", text: "Regras salvas." })).catch((e) => setMsg({ kind: "error", text: agendaErrorText(e) }));
  };
  const proOpts = (pros.data ?? []).map((p) => ({ id: p.id, name: p.name }));

  return (
    <div className="space-y-6">
      {header}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Marcação pelo app</CardTitle>
          <CardDescription>Desligada por padrão. Com ela desligada, o paciente só consegue pedir horário para a secretária.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          <label className="flex items-start gap-3 text-sm font-medium text-foreground">
            <input type="checkbox" className="mt-1 h-4 w-4 accent-primary" checked={form.self_booking_enabled} onChange={(e) => setForm({ ...form, self_booking_enabled: e.target.checked })} disabled={settings.isLoading} />
            <span>Deixar o paciente marcar consulta pelo app</span>
          </label>
          <div className="space-y-1">
            <label htmlFor="ag-mode" className="text-sm font-medium text-foreground">Quando o paciente marca</label>
            <select id="ag-mode" className={sel} value={form.confirm_mode} onChange={(e) => setForm({ ...form, confirm_mode: e.target.value as AgendaSettings["confirm_mode"] })}>
              {(Object.keys(CONFIRM_LABEL) as AgendaSettings["confirm_mode"][]).map((k) => <option key={k} value={k}>{CONFIRM_LABEL[k]}</option>)}
            </select>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Num id="ag-min" label="Antecedência mínima para marcar (horas)" hint="Ex.: 12 = só horários a partir de 12 horas da hora atual." value={form.min_notice_hours} min={0} max={720} onChange={(n) => setForm({ ...form, min_notice_hours: n })} />
            <Num id="ag-win" label="Até quantos dias à frente (janela)" hint="Ex.: 60 = o paciente vê até 60 dias." value={form.max_window_days} min={1} max={365} onChange={(n) => setForm({ ...form, max_window_days: n })} />
            <Num id="ag-cancel" label="Cancelar ou remarcar até quantas horas antes" hint="Depois disso, só falando com a secretária." value={form.cancel_notice_hours} min={0} max={720} onChange={(n) => setForm({ ...form, cancel_notice_hours: n })} />
            <div className="space-y-1">
              <label htmlFor="ag-step" className="text-sm font-medium text-foreground">Intervalo entre os horários (minutos)</label>
              <select id="ag-step" className={sel} value={form.slot_step_min} onChange={(e) => setForm({ ...form, slot_step_min: Number(e.target.value) })}>
                {[10, 15, 20, 30, 45, 60].map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
              <p className="text-xs text-muted-foreground">De quanto em quanto tempo aparece um horário (a partir do início da faixa).</p>
            </div>
          </div>
          <div className="space-y-3 rounded-lg border p-3">
            <label className="flex items-start gap-3 text-sm font-medium text-foreground">
              <input type="checkbox" className="mt-1 h-4 w-4 accent-primary" checked={form.reminder_enabled} onChange={(e) => setForm({ ...form, reminder_enabled: e.target.checked })} />
              <span>Avisar o paciente antes da consulta (aviso dentro do app)</span>
            </label>
            <Num id="ag-rem" label="Quantas horas antes" hint="O aviso pede para o paciente confirmar a presença. Sem WhatsApp nem e-mail nesta fase." value={form.reminder_hours} min={1} max={168} onChange={(n) => setForm({ ...form, reminder_hours: n })} />
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Button onClick={onSave} disabled={m.saveSettings.isPending || settings.isLoading}>{m.saveSettings.isPending ? "Salvando…" : "Salvar regras"}</Button>
            {msg ? <p role={msg.kind === "error" ? "alert" : "status"} className={msg.kind === "error" ? "text-sm text-destructive" : "text-sm text-muted-foreground"}>{msg.text}</p> : null}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Serviços, duração e quem atende</CardTitle>
          <CardDescription>Os serviços vêm do cadastro do Financeiro. Para o paciente marcar, o serviço precisa de duração, de pelo menos um profissional e de estar liberado.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {services.isLoading ? <p className="text-sm text-muted-foreground">Carregando…</p> : null}
          {services.isError ? <p className="text-sm text-destructive">Não foi possível carregar os serviços.</p> : null}
          {services.data && services.data.length === 0 ? <p className="text-sm text-muted-foreground">Nenhum serviço cadastrado. Cadastre em Financeiro › Cadastros.</p> : null}
          <ul className="space-y-3">
            {(services.data ?? []).map((s) => (
              <ServiceRow key={s.id} s={s} pros={proOpts} busy={m.saveService.isPending && m.saveService.variables?.serviceId === s.id}
                onSave={(v) => { setSvcMsg(null); m.saveService.mutateAsync(v).then(() => setSvcMsg({ kind: "ok", text: `${s.name}: salvo.` })).catch((e) => setSvcMsg({ kind: "error", text: `${s.name}: ${agendaErrorText(e)}` })); }} />
            ))}
          </ul>
          {svcMsg ? <p role={svcMsg.kind === "error" ? "alert" : "status"} className={svcMsg.kind === "error" ? "text-sm text-destructive" : "text-sm text-muted-foreground"}>{svcMsg.text}</p> : null}
        </CardContent>
      </Card>

      <Card>
        <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4 text-sm text-muted-foreground">
          <span className="min-w-0">Os horários de cada profissional (dias, faixas e bloqueios) ficam em Agenda › Disponibilidade.</span>
          <Button asChild variant="outline" size="sm"><Link to="/agenda/disponibilidade">Abrir disponibilidade</Link></Button>
        </CardContent>
      </Card>
    </div>
  );
}
