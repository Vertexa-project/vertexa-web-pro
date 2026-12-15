// Cartão "Conectar o WhatsApp Business do celular" (Quadro #2577, coexistência): Embedded Signup da Meta.
// O número continua no app do celular; as conversas passam a aparecer também no Vertexa. O SDK da Meta só carrega quando o recurso está liberado.
import { useEffect, useState } from "react";
import { Loader2, Smartphone } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useCompleteWaEs, useWaEsConfig } from "@/hooks/useWhatsapp";
import { WaError } from "@/lib/api/whatsapp";
import { formatPhone, waErrorMessage } from "@/lib/domain/whatsapp";
import { loadFbSdk, startEmbeddedSignup } from "@/lib/whatsapp/embeddedSignup";

type Msg = { kind: "ok" | "error"; text: string } | null;

const friendly = (e: unknown): string =>
  e instanceof WaError && e.message && e.message !== e.code && !e.message.startsWith("WA_") ? e.message : waErrorMessage(e instanceof WaError ? e.code : null);

export function CoexistenceCard({ clinicId }: { clinicId: string }) {
  const cfg = useWaEsConfig(clinicId);
  const complete = useCompleteWaEs(clinicId);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  const [sdkFailed, setSdkFailed] = useState(false);
  const [sdk, setSdk] = useState<Awaited<ReturnType<typeof loadFbSdk>> | null>(null);
  const enabled = cfg.data?.enabled === true && Boolean(cfg.data.app_id && cfg.data.config_id);
  const appId = cfg.data?.app_id ?? null;

  // Carrega o SDK antes do clique (o popup precisa abrir dentro do gesto do clique) e só se o recurso estiver liberado.
  useEffect(() => {
    if (!enabled || !appId) return;
    let alive = true;
    loadFbSdk(appId).then((fb) => { if (alive) { setSdk(fb); setSdkFailed(false); } }).catch(() => { if (alive) setSdkFailed(true); });
    return () => { alive = false; };
  }, [enabled, appId]);

  async function onConnect() {
    if (!enabled || !cfg.data?.config_id || !sdk) return;
    setMsg(null); setBusy(true);
    try {
      const out = await startEmbeddedSignup(sdk, cfg.data.config_id);
      if (out.kind === "cancelled") { setMsg({ kind: "error", text: "Conexão cancelada." }); return; }
      if (out.kind === "error") { setMsg({ kind: "error", text: out.message }); return; }
      const r = await complete.mutateAsync(out.result);
      setMsg({ kind: "ok", text: `Conectado: ${formatPhone(r.display_phone) || r.display_phone || ""}${r.verified_name ? ` · ${r.verified_name}` : ""}`.trim() });
    } catch (e) {
      setMsg({ kind: "error", text: friendly(e) });
    } finally { setBusy(false); }
  }

  return (
    <Card data-testid="wa-coexistence">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base"><Smartphone className="h-4 w-4" aria-hidden /> Conectar o WhatsApp Business do celular</CardTitle>
        <CardDescription>O número continua funcionando no app do celular. As conversas novas aparecem também no Vertexa. Tenha o celular da clínica em mãos: a Meta pede a confirmação por lá.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <Button type="button" onClick={onConnect} disabled={!enabled || busy || complete.isPending || cfg.isLoading || !sdk}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null} Conectar com a Meta
        </Button>
        {!cfg.isLoading && !enabled ? <p className="text-sm text-muted-foreground">Conexão rápida em preparação: falta a liberação do app na Meta.</p> : null}
        {sdkFailed ? <p role="alert" className="text-sm text-destructive">Não foi possível carregar a Meta. Desative bloqueadores de anúncio e recarregue a página.</p> : null}
        {msg ? <p role={msg.kind === "error" ? "alert" : "status"} className={msg.kind === "error" ? "text-sm text-destructive" : "text-sm text-success"}>{msg.text}</p> : null}
      </CardContent>
    </Card>
  );
}
