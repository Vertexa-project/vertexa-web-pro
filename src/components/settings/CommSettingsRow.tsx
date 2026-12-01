// Ajustes > Clínica > "Comunicação por e-mail" (Quadro #2114 · E8): remetente, "responder para", modelo do lembrete e liga/desliga do envio.
// Sem segredo aqui: a chave do serviço de e-mail fica instalada no servidor. Só o admin da clínica altera.
import { useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";

import { EmailModeNotice } from "@/components/comms/EmailModeNotice";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useCommSettings, useSaveCommSettings } from "@/hooks/useCommunications";
import { COMM_TOKENS, DEFAULT_COMM_TEMPLATE, MAX_TEMPLATE_LENGTH, renderCommTemplate, validateTemplate } from "@/lib/domain/communication";

const ADDRESS_RE = /^[^@\s<>,;]+@[^@\s<>,;]+\.[^@\s<>,;]+$/;

export function CommSettingsRow({ clinicId }: { clinicId: string | null }) {
  const cfg = useCommSettings(clinicId);
  const save = useSaveCommSettings(clinicId);
  const [open, setOpen] = useState(false);
  const [enabled, setEnabled] = useState(false);
  const [fromName, setFromName] = useState("");
  const [fromAddress, setFromAddress] = useState("");
  const [replyTo, setReplyTo] = useState("");
  const [template, setTemplate] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const initialized = useRef(false);
  // Preenche o formulário uma vez por abertura; uma nova leitura do servidor não apaga o que a pessoa já digitou.
  useEffect(() => {
    if (!open) { initialized.current = false; return; }
    if (!cfg.data || initialized.current) return;
    initialized.current = true;
    setEnabled(cfg.data.email_enabled);
    setFromName(cfg.data.from_name ?? "");
    setFromAddress(cfg.data.from_address ?? "");
    setReplyTo(cfg.data.reply_to ?? "");
    setTemplate(cfg.data.custom_template ? cfg.data.template : "");
    setError(null);
  }, [open, cfg.data]);

  function handleSave() {
    for (const [v, label] of [[fromAddress, "O endereço do remetente"], [replyTo, "O endereço para respostas"]] as const) {
      if (v.trim() && !ADDRESS_RE.test(v.trim())) { setError(`${label} não parece um e-mail válido.`); return; }
    }
    const bad = validateTemplate(template);
    if (bad) { setError(bad); return; }
    setError(null);
    save.mutate(
      { enabled, fromName, fromAddress, replyTo, template },
      {
        onSuccess: () => { setOpen(false); setSaved(true); window.setTimeout(() => setSaved(false), 3000); },
        onError: () => setError("Não foi possível salvar agora. Só o administrador da clínica pode alterar."),
      },
    );
  }

  const preview = renderCommTemplate(template, { name: "Ana Souza", dateIso: "2026-12-20", clinic: cfg.data?.clinic_name });
  return (
    <>
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <Button variant="outline" size="sm" onClick={() => setOpen(true)} disabled={!clinicId}>Configurar e-mail</Button>
        {saved ? <span role="status" className="text-xs text-success">Salvo.</span> : null}
      </div>
      <Dialog open={open} onOpenChange={(o) => { if (!save.isPending) setOpen(o); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Comunicação por e-mail</DialogTitle>
            <DialogDescription>Lembretes saem pelo app e, se o paciente tiver e-mail e aceitar, também por e-mail. Tudo fica na aba Comunicações da ficha.</DialogDescription>
          </DialogHeader>
          <DialogBody className="min-w-0 space-y-4">
            <EmailModeNotice clinicId={clinicId} />
            <label className="flex min-w-0 items-start gap-2 text-sm">
              <input type="checkbox" className="mt-1 h-4 w-4 accent-primary" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
              <span className="min-w-0 break-words">Ligar o envio de e-mail desta clínica. Desligado, o e-mail fica só registrado como “simulado”.</span>
            </label>
            <div className="min-w-0 space-y-1">
              <Label htmlFor="comm-from-name">Nome do remetente</Label>
              <Input id="comm-from-name" maxLength={80} value={fromName} placeholder={cfg.data?.clinic_name ?? "Nome da clínica"} onChange={(e) => setFromName(e.target.value)} />
            </div>
            <div className="min-w-0 space-y-1">
              <Label htmlFor="comm-from-address">E-mail do remetente</Label>
              <Input id="comm-from-address" type="email" maxLength={160} value={fromAddress} placeholder="avisos@suaclinica.com.br" onChange={(e) => setFromAddress(e.target.value)} />
              <p className="break-words text-xs text-muted-foreground">Precisa ser de um domínio verificado no serviço de e-mail. Em branco, vale o endereço padrão da plataforma.</p>
            </div>
            <div className="min-w-0 space-y-1">
              <Label htmlFor="comm-reply">Responder para</Label>
              <Input id="comm-reply" type="email" maxLength={160} value={replyTo} placeholder="contato@suaclinica.com.br" onChange={(e) => setReplyTo(e.target.value)} />
            </div>
            <div className="min-w-0 space-y-1">
              <Label htmlFor="comm-template">Modelo do lembrete</Label>
              <Textarea id="comm-template" rows={4} maxLength={MAX_TEMPLATE_LENGTH} value={template} placeholder={DEFAULT_COMM_TEMPLATE} onChange={(e) => setTemplate(e.target.value)} />
              <p className="break-words text-xs text-muted-foreground">Variáveis: {COMM_TOKENS.join(", ")}. Em branco, vale o modelo padrão. A recepção envia sempre este texto, sem informação de saúde.</p>
              <p className="min-w-0 break-words rounded-md border bg-muted/40 p-2 text-xs" data-testid="previa-modelo">Prévia: {preview}</p>
            </div>
            {error ? <p className="text-sm text-destructive" role="alert">{error}</p> : null}
          </DialogBody>
          <DialogFooter className="flex-wrap">
            <Button variant="ghost" onClick={() => setOpen(false)} disabled={save.isPending}>Cancelar</Button>
            <Button onClick={handleSave} disabled={save.isPending || cfg.isLoading}>{save.isPending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}Salvar</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
