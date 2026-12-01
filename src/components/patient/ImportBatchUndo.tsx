import { useState } from "react";
import { Loader2, Undo2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { useUndoImportBatch } from "@/hooks/usePatientImportExport";
import { importExportErrorMessage } from "@/lib/api/patientImportExport";
import { undoResultMessage } from "@/lib/domain/patientImport";

interface Props {
  clinicId: string | null;
  batchId: string;
  /** Quantos pacientes o lote criou (mostrado na confirmação). */
  count: number;
  filename: string;
  onUndone?: (message: string) => void;
}

/** "Desfazer este lote": confirmação explícita, depois apaga só o que o lote criou e ainda não tem atividade. */
export function ImportBatchUndo({ clinicId, batchId, count, filename, onUndone }: Props) {
  const [confirming, setConfirming] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const undo = useUndoImportBatch(clinicId);

  async function run() {
    setError(null);
    try {
      const res = await undo.mutateAsync(batchId);
      const msg = undoResultMessage(res);
      setMessage(msg);
      setConfirming(false);
      onUndone?.(msg);
    } catch (e) {
      setError(importExportErrorMessage(e, "Não foi possível desfazer o lote. Nada foi apagado. Tente de novo."));
    }
  }

  if (message) {
    return (
      <p role="status" className="min-w-0 break-words text-sm font-medium text-foreground">
        Lote desfeito. {message}
      </p>
    );
  }
  return (
    <div className="min-w-0 space-y-2" data-testid={`undo-${batchId}`}>
      {confirming ? (
        <div role="alertdialog" aria-label="Confirmar desfazer lote" className="min-w-0 space-y-2 rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-sm">
          <p className="break-words text-foreground">
            Isto apaga até {count} {count === 1 ? "paciente criado" : "pacientes criados"} por <span className="break-all font-medium">{filename}</span>.
            Quem já tem peso, plano, consulta, documento ou mensagem <strong>não é apagado</strong>. Os pacientes que já existiam e foram atualizados continuam como estão. Não dá para refazer.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" variant="destructive" disabled={undo.isPending} onClick={() => void run()}>
              {undo.isPending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
              Sim, desfazer o lote
            </Button>
            <Button type="button" size="sm" variant="outline" disabled={undo.isPending} onClick={() => setConfirming(false)}>
              Cancelar
            </Button>
          </div>
        </div>
      ) : (
        <Button type="button" size="sm" variant="outline" onClick={() => setConfirming(true)}>
          <Undo2 className="h-4 w-4" aria-hidden />
          Desfazer este lote
        </Button>
      )}
      {error ? (
        <p role="alert" className="break-words text-sm font-medium text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}
