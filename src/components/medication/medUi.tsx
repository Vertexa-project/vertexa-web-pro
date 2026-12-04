// Peças comuns da aba Medicamentos (E6): campo com rótulo, select nativo, diálogo de motivo e crachá de estado. Texto para leigo; nada de rolagem lateral em 360 px.
import { Loader2 } from "lucide-react";
import { useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { STATE_LABEL, type MedAppState } from "@/lib/domain/treatment";

export const selectClass =
  "flex h-10 w-full min-w-0 rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";

export function Field({ id, label, hint, children }: { id: string; label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0 space-y-1">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

export function DialogShell({ open, onClose, busy, title, description, error, onSave, saveLabel, saveDisabled, children }: {
  open: boolean; onClose: () => void; busy: boolean; title: string; description: string; error: string | null; onSave: () => void; saveLabel: string; saveDisabled?: boolean; children: React.ReactNode;
}) {
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o && !busy) onClose(); }}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <DialogBody className="space-y-4">
          {children}
          {error ? <p className="text-sm text-destructive" role="alert">{error}</p> : null}
        </DialogBody>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={busy}>Voltar</Button>
          <Button onClick={onSave} disabled={busy || saveDisabled}>{busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}{saveLabel}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Pede só um motivo (suspender, encerrar, cancelar aplicação, recusar relato). */
export function ReasonDialog({ open, onClose, title, description, label, saveLabel, busy, error, required = true, onSubmit }: {
  open: boolean; onClose: () => void; title: string; description: string; label: string; saveLabel: string; busy: boolean; error: string | null; required?: boolean; onSubmit: (reason: string) => void;
}) {
  return <ReasonBody key={String(open)} {...{ open, onClose, title, description, label, saveLabel, busy, error, required, onSubmit }} />;
}
function ReasonBody({ open, onClose, title, description, label, saveLabel, busy, error, required, onSubmit }: Parameters<typeof ReasonDialog>[0] & { required: boolean }) {
  const [reason, setReason] = useState("");
  const [local, setLocal] = useState<string | null>(null);
  const go = () => {
    if (required && reason.trim().length < 3) { setLocal("Escreva o motivo (pelo menos 3 letras)."); return; }
    setLocal(null);
    onSubmit(reason.trim());
  };
  return (
    <DialogShell open={open} onClose={onClose} busy={busy} title={title} description={description} error={local ?? error} onSave={go} saveLabel={saveLabel}>
      <Field id="med-reason" label={label}>
        <Textarea id="med-reason" rows={3} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />
      </Field>
    </DialogShell>
  );
}

const TONE: Record<MedAppState, "primary" | "destructive" | "success" | "muted" | "info"> = { planned: "primary", late: "destructive", done: "success", cancelled: "muted", rescheduled: "info" };
export function StateBadge({ state, days }: { state: MedAppState; days?: number }) {
  return <Badge tone={TONE[state]}>{state === "late" && days ? `${STATE_LABEL.late} · ${days} ${days === 1 ? "dia" : "dias"}` : STATE_LABEL[state]}</Badge>;
}
