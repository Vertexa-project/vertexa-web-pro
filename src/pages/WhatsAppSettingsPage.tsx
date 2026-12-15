// Configurações › WhatsApp (Quadro #2577): tutorial passo a passo + 4 campos + Verify Token/URL do webhook + Conferir na Meta + Desconectar.
// Segredos: gravados por RPC só do admin, em tabela privada; a tela só recebe os 4 últimos caracteres.
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, Check, CheckCircle2, Copy, Loader2, ShieldAlert, Unplug } from "lucide-react";

import { EmptyState } from "@/components/feedback/EmptyState";
import { ErrorState } from "@/components/feedback/ErrorState";
import { LoadingState } from "@/components/feedback/LoadingState";
import { PageHeader } from "@/components/PageHeader";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CoexistenceCard } from "@/components/whatsapp/CoexistenceCard";
import { UpgradeNotice } from "@/components/whatsapp/UpgradeNotice";
import { useCurrentProfessional } from "@/hooks/useCurrentProfessional";
import { useIsClinicAdmin } from "@/hooks/useIsClinicAdmin";
import { useCheckWa, useDisconnectWa, useSaveWaConnection, useWaAccess, useWaSetup } from "@/hooks/useWhatsapp";
import { WaError } from "@/lib/api/whatsapp";
import { formatPhone, mask4, waErrorMessage, webhookUrl, WA_TUTORIAL } from "@/lib/domain/whatsapp";

function CopyField({ id, label, value, hint }: { id: string; label: string; value: string; hint?: string }) {
  const [done, setDone] = useState(false);
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <div className="flex gap-2">
        <Input id={id} readOnly value={value} className="min-w-0 flex-1 font-mono text-xs" onFocus={(e) => e.currentTarget.select()} />
        <Button type="button" variant="outline" size="icon" aria-label={`Copiar ${label}`} onClick={async () => { try { await navigator.clipboard.writeText(value); setDone(true); setTimeout(() => setDone(false), 1500); } catch { /* sem permissão: o campo já vem selecionado */ } }}>
          {done ? <Check className="h-4 w-4" aria-hidden /> : <Copy className="h-4 w-4" aria-hidden />}
        </Button>
      </div>
      {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

const STATUS: Record<string, { label: string; tone: "success" | "warning" | "destructive" | "muted" }> = {
  connected: { label: "Conectado", tone: "success" },
  configured: { label: "Salvo, falta conferir na Meta", tone: "warning" },
  error: { label: "Erro na conferência", tone: "destructive" },
  disconnected: { label: "Não conectado", tone: "muted" },
};

const errText = (e: unknown) => (e instanceof WaError ? waErrorMessage(e.code) : waErrorMessage(null));

function SetupForm({ clinicId }: { clinicId: string }) {
  const setup = useWaSetup(clinicId, true);
  const save = useSaveWaConnection(clinicId);
  const check = useCheckWa(clinicId);
  const disconnect = useDisconnectWa(clinicId);
  const [f, setF] = useState({ appSecret: "", accessToken: "", phoneNumberId: "", wabaId: "" });
  const [msg, setMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [confirm, setConfirm] = useState(false);
  const d = setup.data;

  useEffect(() => { if (d) setF((s) => ({ ...s, phoneNumberId: d.phone_number_id ?? "", wabaId: d.waba_id ?? "" })); }, [d?.phone_number_id, d?.waba_id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (setup.isLoading) return <LoadingState label="Carregando a configuração…" />;
  if (setup.isError || !d) return <ErrorState description="Não foi possível carregar a configuração do WhatsApp." onRetry={() => setup.refetch()} />;
  const st = STATUS[d.status] ?? STATUS.disconnected;
  const url = webhookUrl(import.meta.env.VITE_SUPABASE_URL as string | undefined);
  const canSave = Boolean(f.phoneNumberId.trim() && f.wabaId.trim() && (f.appSecret.trim() || d.app_secret_last4) && (f.accessToken.trim() || d.token_last4));

  async function onSave() {
    setMsg(null);
    try {
      await save.mutateAsync({ phoneNumberId: f.phoneNumberId, wabaId: f.wabaId, appSecret: f.appSecret, accessToken: f.accessToken });
      setF((s) => ({ ...s, appSecret: "", accessToken: "" }));
      setMsg({ kind: "ok", text: "Salvo. Agora clique em Conferir na Meta." });
    } catch (e) { setMsg({ kind: "error", text: errText(e) }); }
  }
  async function onCheck() {
    setMsg(null);
    try {
      const r = await check.mutateAsync();
      setMsg(r.connected ? { kind: "ok", text: `Conectado: ${r.display_phone ?? ""} ${r.verified_name ? `(${r.verified_name})` : ""}`.trim() } : { kind: "error", text: r.error ?? "A Meta não confirmou o número." });
    } catch (e) { setMsg({ kind: "error", text: e instanceof WaError && e.message && !e.message.startsWith("WA_") && e.message !== e.code ? e.message : errText(e) }); }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2" data-testid="wa-status">
        <Badge tone={st.tone}>{st.label}</Badge>
        {d.status === "connected" ? <span className="text-sm text-muted-foreground">{formatPhone(d.display_phone)} {d.verified_name ? `· ${d.verified_name}` : ""} {d.quality ? `· qualidade ${d.quality}` : ""}</span> : null}
      </div>
      {d.status === "error" && d.last_error ? <p role="alert" className="text-sm text-destructive">{d.last_error}</p> : null}

      <div className="space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor="wa-secret">App Secret (chave secreta do app)</Label>
          <Input id="wa-secret" type="password" autoComplete="off" value={f.appSecret} onChange={(e) => setF({ ...f, appSecret: e.target.value })} placeholder={mask4(d.app_secret_last4) || "Cole aqui"} />
          <p className="text-xs text-muted-foreground">Meta &gt; Configurações do app &gt; Básico. {d.app_secret_last4 ? "Já salvo: deixe vazio para manter." : ""}</p>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="wa-token">Token permanente (usuário do sistema)</Label>
          <Input id="wa-token" type="password" autoComplete="off" value={f.accessToken} onChange={(e) => setF({ ...f, accessToken: e.target.value })} placeholder={mask4(d.token_last4) || "Cole aqui"} />
          <p className="text-xs text-muted-foreground">Meta &gt; Configurações do negócio &gt; Usuários do sistema. {d.token_last4 ? "Já salvo: deixe vazio para manter." : ""}</p>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="wa-phone-id">Phone Number ID</Label>
          <Input id="wa-phone-id" inputMode="numeric" value={f.phoneNumberId} onChange={(e) => setF({ ...f, phoneNumberId: e.target.value })} placeholder="Só números" />
          <p className="text-xs text-muted-foreground">Meta &gt; WhatsApp &gt; Configuração da API.</p>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="wa-waba-id">WABA ID (ID da conta do WhatsApp Business)</Label>
          <Input id="wa-waba-id" inputMode="numeric" value={f.wabaId} onChange={(e) => setF({ ...f, wabaId: e.target.value })} placeholder="Só números" />
          <p className="text-xs text-muted-foreground">Na mesma tela do Phone Number ID.</p>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        <Button type="button" onClick={onSave} disabled={!canSave || save.isPending}>{save.isPending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null} Salvar</Button>
        <Button type="button" variant="outline" onClick={onCheck} disabled={d.status === "disconnected" || check.isPending}>{check.isPending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <CheckCircle2 className="h-4 w-4" aria-hidden />} Conferir na Meta</Button>
        <Button type="button" variant="ghost" onClick={() => setConfirm(true)} disabled={d.status === "disconnected" && !d.phone_number_id}><Unplug className="h-4 w-4" aria-hidden /> Desconectar</Button>
      </div>
      {msg ? <p role={msg.kind === "error" ? "alert" : "status"} className={msg.kind === "error" ? "text-sm text-destructive" : "text-sm text-success"}>{msg.text}</p> : null}

      <div className="space-y-4 rounded-lg border bg-muted/30 p-4">
        <div>
          <h3 className="text-sm font-semibold">Para colar na Meta (Webhook)</h3>
          <p className="text-xs text-muted-foreground">WhatsApp &gt; Configuração &gt; Webhook &gt; Editar. Depois assine o campo <strong>messages</strong>.</p>
        </div>
        <CopyField id="wa-url" label="URL de retorno" value={url} />
        <CopyField id="wa-verify" label="Verify Token" value={d.verify_token} hint="Gerado pelo Vertexa só para esta clínica. Não é a senha de ninguém." />
      </div>

      <AlertDialog open={confirm} onOpenChange={setConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Desconectar o WhatsApp?</AlertDialogTitle>
            <AlertDialogDescription>O Vertexa apaga o token e o App Secret e para de receber e enviar. As conversas já gravadas continuam aqui. Para voltar é preciso colar os dados de novo.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={async () => { try { await disconnect.mutateAsync(); setMsg({ kind: "ok", text: "WhatsApp desconectado." }); } catch (e) { setMsg({ kind: "error", text: errText(e) }); } }}>Desconectar</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

export function WhatsAppSettingsPage() {
  const { data: me, isLoading: pl } = useCurrentProfessional();
  const clinicId = me?.clinicId ?? null;
  const { isClinicAdmin, isLoading: al } = useIsClinicAdmin(clinicId);
  const access = useWaAccess(isClinicAdmin ? clinicId : null);
  const head = <PageHeader title="WhatsApp" description="Conecte o número oficial da clínica (API da Meta) para atender o primeiro contato dentro do Vertexa." actions={<Button asChild variant="outline" size="sm"><Link to="/configuracoes"><ArrowLeft className="h-4 w-4" aria-hidden /> Configurações</Link></Button>} />;

  if (pl || al || (isClinicAdmin && access.isLoading)) return <div className="space-y-6">{head}<LoadingState /></div>;
  if (!isClinicAdmin) return <div className="space-y-6">{head}<EmptyState icon={ShieldAlert} title="Só o administrador da clínica configura o WhatsApp" description="Peça a quem administra a clínica para conectar o número." /></div>;
  if (access.isError || !access.data) return <div className="space-y-6">{head}<ErrorState onRetry={() => access.refetch()} /></div>;
  if (!access.data.entitled || !clinicId) return <div className="space-y-6">{head}<UpgradeNotice isAdmin /></div>;

  return (
    <div className="space-y-6">
      {head}
      <CoexistenceCard clinicId={clinicId} />
      <div>
        <h2 className="text-base font-semibold">Conectar manualmente (outro número)</h2>
        <p className="text-sm text-muted-foreground">Para um número novo, que não está no app do celular: cole os dados da Meta abaixo.</p>
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader><CardTitle className="text-base">Passo a passo na Meta</CardTitle><CardDescription>Faça uma vez, com quem administra a conta da empresa na Meta. Leva cerca de 20 minutos.</CardDescription></CardHeader>
          <CardContent>
            <ol className="space-y-3" data-testid="wa-tutorial">
              {WA_TUTORIAL.map((s, i) => (
                <li key={s.title}>
                  <details className="group rounded-lg border" open={i === 0}>
                    <summary className="flex cursor-pointer items-center gap-3 px-3 py-3 text-sm font-medium">
                      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary-ink">{i + 1}</span>
                      <span className="min-w-0 flex-1">{s.title}</span>
                    </summary>
                    <div className="space-y-2 border-t px-3 py-3 text-sm text-muted-foreground">
                      {s.body.map((p) => <p key={p}>{p}</p>)}
                      {s.link ? <a href={s.link.href} target="_blank" rel="noreferrer" className="inline-block text-primary underline">{s.link.label}</a> : null}
                    </div>
                  </details>
                </li>
              ))}
            </ol>
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle className="text-base">Dados da conexão</CardTitle><CardDescription>Os segredos ficam guardados em área privada. Depois de salvar, só aparecem os 4 últimos caracteres.</CardDescription></CardHeader>
          <CardContent><SetupForm clinicId={clinicId} /></CardContent>
        </Card>
      </div>
    </div>
  );
}
