// Agenda › Mensagens automáticas (Quadro #2570 · E5): o que a clínica manda ao paciente sozinho (confirmação ao marcar, pedido de confirmação de presença,
// lembrete, remarcação e cancelamento) e os modelos das mensagens rápidas. Tudo nasce desligado. Só o administrador e o gestor alteram; a Recepção vê.
import { useEffect, useMemo, useState } from "react";
import { Loader2, MessageSquareText, Pencil, Plus, ShieldAlert } from "lucide-react";

import { AgendaTabs } from "@/components/agenda/AgendaTabs";
import { ErrorState } from "@/components/feedback/ErrorState";
import { LoadingState } from "@/components/feedback/LoadingState";
import { CheckField, Field, FinTable, FormDialog } from "@/components/fin/FinUi";
import { PageHeader } from "@/components/PageHeader";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useAgendaAccess, useAgendaRequests } from "@/hooks/useAgendaOnline";
import { useMessageConfig, useQuickMessages, useQuickMutations, useSaveMessageConfig } from "@/hooks/useAgendaMessages";
import { useCurrentProfessional } from "@/hooks/useCurrentProfessional";
import { agendaErrorText, agendaTabsFor } from "@/lib/domain/agendaOnline";
import { MSG_KINDS, MSG_VARIABLES, previewMessage, unknownVariables, validateMessageItems, validateMsgSettings, type MsgItem, type MsgKind, type QuickTemplate } from "@/lib/domain/agendaMessages";

function VariableList() {
  return (
    <p className="min-w-0 break-words text-xs text-muted-foreground">
      Variáveis que o texto aceita (trocadas pelos dados da consulta ao enviar): {MSG_VARIABLES.map((v) => <code key={v} className="mr-1 rounded bg-muted px-1">{`{${v}}`}</code>)}
    </p>
  );
}

function MessageCard({ item, meta, canEdit, error, onChange }: { item: MsgItem; meta: (typeof MSG_KINDS)[number]; canEdit: boolean; error?: string; onChange: (patch: Partial<MsgItem>) => void }) {
  const id = `msg-${item.kind}`;
  return (
    <section aria-label={meta.label} className="min-w-0 space-y-3 rounded-lg border bg-card p-4">
      <div className="min-w-0">
        <h3 className="text-sm font-semibold text-foreground">{meta.label}</h3>
        <p className="text-xs text-muted-foreground">{meta.help}</p>
      </div>
      <CheckField id={`${id}-on`} label={`Enviar esta mensagem (${meta.label})`} checked={item.enabled} onChange={(v) => onChange({ enabled: v })} disabled={!canEdit} />
      {meta.hasLead ? (
        <Field label={meta.leadLabel ?? "Antecedência (horas)"} htmlFor={`${id}-lead`} hint="De 1 a 168 horas antes do horário da consulta. Consulta marcada com menos tempo que isso não recebe esta mensagem.">
          <Input id={`${id}-lead`} type="number" inputMode="numeric" min={1} max={168} className="w-28" value={item.lead_hours ?? ""} disabled={!canEdit}
            onChange={(e) => onChange({ lead_hours: e.target.value === "" ? null : Number(e.target.value) })} />
        </Field>
      ) : null}
      <fieldset className="flex flex-wrap gap-x-5 gap-y-2" disabled={!canEdit}>
        <legend className="sr-only">Canais</legend>
        <CheckField id={`${id}-app`} label="Aviso no app" checked={item.send_app} onChange={(v) => onChange({ send_app: v })} disabled={!canEdit} />
        <CheckField id={`${id}-email`} label="E-mail" checked={item.send_email} onChange={(v) => onChange({ send_email: v })} disabled={!canEdit} />
      </fieldset>
      <Field label="Título" htmlFor={`${id}-subject`}>
        <Input id={`${id}-subject`} maxLength={120} value={item.subject} disabled={!canEdit} onChange={(e) => onChange({ subject: e.target.value })} />
      </Field>
      <Field label="Texto" htmlFor={`${id}-body`}>
        <Textarea id={`${id}-body`} aria-label={`Texto da mensagem: ${meta.label}`} rows={4} maxLength={1000} value={item.body} disabled={!canEdit} onChange={(e) => onChange({ body: e.target.value })} />
      </Field>
      <div className="min-w-0 space-y-1 rounded-md bg-muted/40 p-3">
        <p className="text-xs font-medium text-muted-foreground">Prévia com dados de exemplo</p>
        <p className="min-w-0 break-words text-sm" data-testid="previa">{previewMessage(item.body)}</p>
      </div>
      {canEdit ? <Button type="button" variant="ghost" size="sm" onClick={() => onChange({ subject: item.default_subject, body: item.default_body })}>Voltar ao texto padrão</Button> : null}
      {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
    </section>
  );
}

function QuickForm({ clinicId, template, onClose }: { clinicId: string; template: QuickTemplate | "new" | null; onClose: () => void }) {
  const editing = template && template !== "new" ? template : null;
  const { save } = useQuickMutations(clinicId);
  const [title, setTitle] = useState(editing?.title ?? "");
  const [body, setBody] = useState(editing?.body ?? "");
  const [active, setActive] = useState(editing?.active ?? true);
  const [error, setError] = useState<string | null>(null);
  const [fe, setFe] = useState<Record<string, string>>({});
  function submit() {
    const errs: Record<string, string> = {};
    if (!title.trim()) errs.title = "Informe o título do modelo.";
    if (!body.trim()) errs.body = "Escreva o texto do modelo.";
    else if (unknownVariables(body).length > 0) errs.body = `Variável desconhecida: {${unknownVariables(body)[0]}}.`;
    setFe(errs);
    if (Object.keys(errs).length > 0) return setError(null);
    setError(null);
    save.mutate({ id: editing?.id ?? null, title, body, active }, { onSuccess: onClose, onError: (e) => setError(agendaErrorText(e)) });
  }
  return (
    <FormDialog open={template !== null} onOpenChange={(o) => (!o ? onClose() : undefined)} title={editing ? "Editar modelo" : "Novo modelo"} pending={save.isPending} error={error} onSubmit={submit}
      description="O modelo vira uma mensagem rápida que a Recepção e os profissionais enviam a partir da consulta.">
      <Field label="Título do modelo" htmlFor="qt-title" error={fe.title}><Input id="qt-title" maxLength={60} value={title} onChange={(e) => setTitle(e.target.value)} autoFocus /></Field>
      <Field label="Texto do modelo" htmlFor="qt-body" error={fe.body}><Textarea id="qt-body" rows={4} maxLength={1000} value={body} onChange={(e) => setBody(e.target.value)} /></Field>
      <VariableList />
      {editing ? <CheckField id="qt-active" label="Modelo ativo (aparece na consulta)" checked={active} onChange={setActive} /> : null}
    </FormDialog>
  );
}

function QuickTemplatesCard({ clinicId }: { clinicId: string }) {
  const quick = useQuickMessages(clinicId);
  const [editing, setEditing] = useState<QuickTemplate | "new" | null>(null);
  const can = Boolean(quick.data?.can_edit);
  const rows = quick.data?.items ?? [];
  return (
    <section aria-label="Mensagens rápidas" className="min-w-0 space-y-3 rounded-lg border bg-card p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="text-sm font-semibold text-foreground">Mensagens rápidas</h3>
          <p className="text-xs text-muted-foreground">Modelos de texto que a Recepção e os profissionais enviam ao paciente a partir da consulta (botão “Mensagem rápida”).</p>
        </div>
        {can ? <Button size="sm" onClick={() => setEditing("new")}><Plus aria-hidden /> Novo modelo</Button> : null}
      </div>
      {quick.isLoading ? <LoadingState /> : quick.isError ? <ErrorState onRetry={() => void quick.refetch?.()} /> : (
        <FinTable
          label="Modelos de mensagem rápida" rows={rows} rowKey={(t) => t.id}
          columns={[
            { header: "Modelo", role: "title", cell: (t) => t.title },
            { header: "Situação", role: "badge", cell: (t) => (t.active ? <Badge tone="success">Ativo</Badge> : <Badge tone="muted">Desativado</Badge>) },
            { header: "Texto", wide: true, className: "hidden sm:table-cell", headClassName: "hidden sm:table-cell", cell: (t) => <span className="line-clamp-2 break-words">{t.body}</span> },
            ...(can ? [{ header: "Ações", role: "action" as const, cell: (t: QuickTemplate) => <Button size="sm" variant="outline" onClick={() => setEditing(t)} aria-label={`Editar ${t.title}`}><Pencil aria-hidden /> Editar</Button> }] : []),
          ]}
        />
      )}
      {editing !== null ? <QuickForm key={editing === "new" ? "new" : editing.id} clinicId={clinicId} template={editing} onClose={() => setEditing(null)} /> : null}
    </section>
  );
}

export function AgendaMessagesPage() {
  const { data: me } = useCurrentProfessional();
  const clinicId = me?.clinicId ?? null;
  const access = useAgendaAccess(clinicId);
  const a = access.data;
  const allowed = Boolean(a?.can_manage);
  const open = useAgendaRequests(allowed ? clinicId : null);
  const tabs = useMemo(() => agendaTabsFor(a, open.data?.length ?? 0), [a, open.data]);
  const config = useMessageConfig(allowed ? clinicId : null);
  const save = useSaveMessageConfig(clinicId ?? "");
  const [items, setItems] = useState<MsgItem[]>([]);
  const [clinic, setClinic] = useState({ review_url: "", pix_key: "", pix_holder: "" });
  const [clinicErrors, setClinicErrors] = useState<{ review_url?: string; pix_key?: string }>({});
  const [errors, setErrors] = useState<Partial<Record<MsgKind, string>>>({});
  const [msg, setMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  useEffect(() => { if (!config.data) return; setItems(config.data.items); const s = config.data.settings; setClinic({ review_url: s?.review_url ?? "", pix_key: s?.pix_key ?? "", pix_holder: s?.pix_holder ?? "" }); }, [config.data]);
  const canEdit = Boolean(config.data?.can_edit);

  const head = <PageHeader title="Agenda" description="Mensagens que o paciente recebe sozinho sobre a consulta, por aviso no app e e-mail." />;
  if (access.isLoading || !clinicId) return <div className="space-y-6">{head}<Card><CardContent className="flex items-center gap-3 p-6 text-sm text-muted-foreground"><Loader2 className="h-5 w-5 animate-spin" aria-hidden />Verificando seu acesso…</CardContent></Card></div>;
  if (!allowed) return <div className="space-y-6">{head}<Card><CardContent className="flex items-center gap-3 p-6 text-sm text-muted-foreground"><ShieldAlert className="h-5 w-5 shrink-0" aria-hidden />Apenas o administrador, o gestor ou a Recepção veem as mensagens automáticas.</CardContent></Card></div>;

  const patch = (kind: MsgKind, p: Partial<MsgItem>) => { setMsg(null); setItems((cur) => cur.map((i) => (i.kind === kind ? { ...i, ...p } : i))); };
  const patchClinic = (p: Partial<typeof clinic>) => { setMsg(null); setClinicErrors({}); setClinic((c) => ({ ...c, ...p })); };
  function submit() {
    setMsg(null);
    const errs = validateMessageItems(items);
    setErrors(errs);
    const cErrs = validateMsgSettings(clinic, items);
    setClinicErrors(cErrs);
    if (Object.keys(errs).length > 0 || Object.keys(cErrs).length > 0) return setMsg({ kind: "error", text: "Nada foi salvo. Confira os campos marcados." });
    const orNull = (v: string) => v.trim() || null;
    save.mutate({ settings: { review_url: orNull(clinic.review_url), pix_key: orNull(clinic.pix_key), pix_holder: orNull(clinic.pix_holder) }, items: items.map((i) => ({ kind: i.kind, enabled: i.enabled, lead_hours: i.lead_editable ? i.lead_hours : null, subject: i.subject, body: i.body, send_app: i.send_app, send_email: i.send_email })) }, {
      onSuccess: () => setMsg({ kind: "ok", text: "Mensagens salvas." }),
      onError: (e) => setMsg({ kind: "error", text: agendaErrorText(e) }),
    });
  }

  return (
    <div className="space-y-6">
      {head}
      <AgendaTabs tabs={tabs} />
      {config.isLoading ? <LoadingState /> : config.isError ? <ErrorState onRetry={() => void config.refetch()} /> : (
        <>
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base"><MessageSquareText className="h-4 w-4" aria-hidden />Mensagens automáticas da consulta</CardTitle>
              <CardDescription>
                Cada mensagem começa desligada: nada sai para o paciente até você ligar. O aviso aparece no app do paciente; o e-mail vai para quem tem e-mail e aceita receber
                (na consulta pedida pela página pública, só e-mail). {config.data?.email_enabled ? "" : "O envio de e-mail da clínica está desligado: os e-mails ficam registrados como simulados e não saem. "}
                {canEdit ? "" : "Só o administrador e o gestor alteram estas configurações."}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-1"><VariableList /></CardContent>
          </Card>
          <section aria-label="Dados da clínica nas mensagens" className="min-w-0 space-y-3 rounded-lg border bg-card p-4">
            <h3 className="text-sm font-semibold text-foreground">Dados da clínica nas mensagens</h3>
            <div className="grid min-w-0 gap-4 lg:grid-cols-3">
              <Field label="Endereço para avaliar a clínica" htmlFor="msg-review" hint="O link do Google ou da página da clínica." error={clinicErrors.review_url}>
                <Input id="msg-review" type="url" inputMode="url" maxLength={500} placeholder="https://" value={clinic.review_url} disabled={!canEdit} onChange={(e) => patchClinic({ review_url: e.target.value })} />
              </Field>
              <Field label="Chave Pix da clínica" htmlFor="msg-pix" hint="O pagamento cai direto na conta da clínica." error={clinicErrors.pix_key}>
                <Input id="msg-pix" maxLength={140} value={clinic.pix_key} disabled={!canEdit} onChange={(e) => patchClinic({ pix_key: e.target.value })} />
              </Field>
              <Field label="Nome que aparece no Pix" htmlFor="msg-pix-holder" hint="Para o paciente conferir antes de pagar.">
                <Input id="msg-pix-holder" maxLength={120} value={clinic.pix_holder} disabled={!canEdit} onChange={(e) => patchClinic({ pix_holder: e.target.value })} />
              </Field>
            </div>
          </section>
          <div className="grid min-w-0 gap-4 lg:grid-cols-2">
            {MSG_KINDS.map((meta) => {
              const item = items.find((i) => i.kind === meta.kind);
              return item ? <MessageCard key={meta.kind} item={item} meta={meta} canEdit={canEdit} error={errors[meta.kind]} onChange={(p) => patch(meta.kind, p)} /> : null;
            })}
          </div>
          {canEdit ? (
            <div className="flex flex-wrap items-center gap-3">
              <Button onClick={submit} disabled={save.isPending}>{save.isPending ? <Loader2 className="animate-spin" aria-hidden /> : null}Salvar mensagens</Button>
              {msg ? <p role={msg.kind === "error" ? "alert" : "status"} className={msg.kind === "error" ? "text-sm text-destructive" : "text-sm text-muted-foreground"}>{msg.text}</p> : null}
            </div>
          ) : null}
          <QuickTemplatesCard clinicId={clinicId} />
        </>
      )}
    </div>
  );
}
