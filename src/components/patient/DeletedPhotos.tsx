import { useState } from "react";
import { RotateCcw } from "lucide-react";

import { FramedPhoto } from "./FramedPhoto";
import { Button } from "@/components/ui/button";
import { useDeletedProgressPhotos, useProgressPhotoActions } from "@/hooks/useBodyAssessments";
import { progressPhotoErrorMessage } from "@/lib/api/assessments";
import { formatDate } from "@/lib/domain/format";

/** Lixeira das fotos: fora das telas e dos relatórios até alguém restaurar. */
export function DeletedPhotos({ patientId }: { patientId: string }) {
  const deleted = useDeletedProgressPhotos(patientId);
  const { restore } = useProgressPhotoActions(patientId);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const list = deleted.data ?? [];
  if (list.length === 0) return null;

  return (
    <div className="space-y-3 border-t pt-3">
      <Button variant="ghost" className="h-10" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        Fotos apagadas ({list.length})
      </Button>
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      {open ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
          {list.map((p) => (
            <figure key={p.id} className="space-y-1.5">
              {p.display_url ? <FramedPhoto src={p.display_url} alt={`Foto apagada de ${formatDate(p.taken_at)}`} photo={p} lazy className="opacity-70" /> : <div className="aspect-[3/4] rounded-md bg-muted" />}
              <figcaption className="text-xs text-muted-foreground">{formatDate(p.taken_at)}</figcaption>
              <Button
                variant="outline"
                className="h-10 w-full"
                disabled={restore.isPending}
                aria-label={`Restaurar foto de ${formatDate(p.taken_at)}`}
                onClick={() => restore.mutate(p.id, { onSuccess: () => setError(null), onError: (e) => setError(progressPhotoErrorMessage(e)) })}
              >
                <RotateCcw className="h-4 w-4" />
                Restaurar
              </Button>
            </figure>
          ))}
        </div>
      ) : null}
    </div>
  );
}
