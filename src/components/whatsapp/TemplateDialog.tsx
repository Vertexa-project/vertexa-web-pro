import { useMemo, useRef, useState } from "react";
import { Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useSendWaTemplate, useWaTemplates } from "@/hooks/useWhatsapp";
import { WaError } from "@/lib/api/whatsapp";
import { renderTemplatePreview, waErrorMessage } from "@/lib/domain/whatsapp";

/** Fora da janela de 24 h só vai modelo aprovado na conta da clínica: lista os aprovados da WABA e envia com as variáveis. */
export function TemplateDialog({ open, onOpenChange, clinicId, leadId, leadName }: { open: boolean; onOpenChange: (o: boolean) => void; clinicId: string; leadId: string; leadName: string }) {
  const templates = useWaTemplates(clinicId, open);
  const send = useSendWaTemplate(clinicId, leadId);
  const [key, setKey] = useState<string>("");
  const [values, setValues] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const requestId = useRef<{ sig: string; id: string } | null>(null);
  const tpl = useMemo(() => templates.data?.find((t) => `${t.name}|${t.language}` === key) ?? null, [templates.data, key]);

  function pick(k: string) {
    setKey(k);
    const t = templates.data?.find((x) => `${x.name}|${x.language}` === k);
    // Primeira variável costuma ser o nome da pessoa: já vem preenchida.
    setValues(t && t.variables[0] ? { [t.variables[0].key]: leadName } : {});
    setError(null);
  }
  async function submit() {
    if (!tpl) return;
    if (tpl.variables.some((v) => !(values[v.key] ?? "").trim())) { setError(waErrorMessage("WA_TEMPLATE_VALUES")); return; }
    const sig = `${key}|${JSON.stringify(values)}`;
    if (requestId.current?.sig !== sig) requestId.current = { sig, id: crypto.randomUUID() }; // mesma tentativa = mesmo id (não dobra)
    try {
      await send.mutateAsync({ requestId: requestId.current.id, name: tpl.name, language: tpl.language, values });
      requestId.current = null;
      onOpenChange(false);
      setKey(""); setValues({});
    } catch (e) {
      setError(e instanceof WaError ? (e.message && !e.message.startsWith("WA_") ? e.message : waErrorMessage(e.code)) : waErrorMessage(null));
    }
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Enviar modelo aprovado</DialogTitle>
          <DialogDescription>Fora das 24 h só dá para enviar um modelo aprovado pela Meta. Cada modelo enviado pode ser cobrado pela Meta.</DialogDescription>
        </DialogHeader>
        <DialogBody className="space-y-4">
          {templates.isLoading ? <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Buscando modelos na Meta…</p> : null}
          {templates.isError ? <p role="alert" className="text-sm text-destructive">{templates.error instanceof WaError && templates.error.message && !templates.error.message.startsWith("WA_") ? templates.error.message : waErrorMessage((templates.error as WaError | null)?.code)}</p> : null}
          {templates.data && templates.data.length === 0 ? <p className="text-sm text-muted-foreground">Nenhum modelo aprovado nesta conta ainda. Crie e aprove modelos no WhatsApp Manager da Meta.</p> : null}
          {templates.data && templates.data.length > 0 ? (
            <div className="space-y-1.5">
              <Label htmlFor="wa-tpl">Modelo</Label>
              <Select value={key} onValueChange={pick}>
                <SelectTrigger id="wa-tpl"><SelectValue placeholder="Escolha um modelo" /></SelectTrigger>
                <SelectContent>
                  {templates.data.map((t) => <SelectItem key={`${t.name}|${t.language}`} value={`${t.name}|${t.language}`}>{t.name} ({t.language})</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          ) : null}
          {tpl ? (
            <>
              {tpl.variables.map((v) => (
                <div key={v.key} className="space-y-1.5">
                  <Label htmlFor={`wa-var-${v.key}`}>{v.named ? v.key.replace(/_/g, " ") : `Variável ${v.key}`}</Label>
                  <Input id={`wa-var-${v.key}`} value={values[v.key] ?? ""} onChange={(e) => setValues((s) => ({ ...s, [v.key]: e.target.value }))} />
                </div>
              ))}
              <div className="rounded-md border bg-muted/40 p-3 text-sm" aria-label="Prévia da mensagem">
                <p className="mb-1 text-xs font-medium text-muted-foreground">Prévia</p>
                <p className="whitespace-pre-wrap break-words">{renderTemplatePreview(tpl.body, values)}</p>
              </div>
            </>
          ) : null}
          {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
        </DialogBody>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancelar</Button>
          <Button type="button" onClick={submit} disabled={!tpl || send.isPending}>
            {send.isPending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null} Enviar modelo
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
