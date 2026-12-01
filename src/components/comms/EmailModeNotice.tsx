// Aviso do e-mail em teste (Quadro #2114 · E8). Aparece onde o e-mail pode ser escolhido ou lido; some quando o envio real está ligado.
import { MailWarning } from "lucide-react";

import { useEmailMode } from "@/hooks/useCommunications";
import { EMAIL_SIMULATED_NOTICE, SIMULATED_REASON_TEXT } from "@/lib/domain/communication";

export function EmailModeNotice({ clinicId, className = "" }: { clinicId: string | null | undefined; className?: string }) {
  const { data } = useEmailMode(clinicId);
  if (!data || data.mode === "real") return null;
  return (
    <div role="status" data-testid="email-simulado" className={`flex min-w-0 items-start gap-2 rounded-md border border-warning/40 bg-warning/10 p-3 text-sm text-foreground ${className}`}>
      <MailWarning className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden />
      <p className="min-w-0 break-words">
        <strong className="font-semibold">{EMAIL_SIMULATED_NOTICE}</strong>{" "}
        <span className="text-muted-foreground">{SIMULATED_REASON_TEXT[data.reason]}</span>
      </p>
    </div>
  );
}
