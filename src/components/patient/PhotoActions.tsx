import { useRef, useState } from "react";
import { CalendarDays, Crop as CropIcon, Loader2, MoreVertical, RefreshCw, Trash2 } from "lucide-react";

import { PhotoFrameEditor } from "./PhotoFrameEditor";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Label } from "@/components/ui/label";
import { useProgressPhotoActions } from "@/hooks/useBodyAssessments";
import { progressPhotoErrorMessage, type ProgressPhotoWithUrl } from "@/lib/api/assessments";
import { formatDate } from "@/lib/domain/format";
import { cropOf, storedCrop, WHOLE_PHOTO } from "@/lib/domain/photoFrame";
import { todayYmd, validatePhotoDate, validatePhotoFile } from "@/lib/domain/photoPose";

export type PhotoDialog = { kind: "crop" | "date" | "delete"; photo: ProgressPhotoWithUrl };

/** Menu de cada foto: enquadrar, trocar o arquivo, alterar a data e apagar. */
export function PhotoMenu({ photo, patientId, onOpen, onError }: { photo: ProgressPhotoWithUrl; patientId: string; onOpen: (d: PhotoDialog) => void; onError: (m: string | null) => void }) {
  const { replace } = useProgressPhotoActions(patientId);
  const input = useRef<HTMLInputElement>(null);
  const label = formatDate(photo.taken_at);

  async function pick(file: File | undefined) {
    if (!file) return;
    onError(null);
    const invalid = validatePhotoFile(file);
    if (invalid) return onError(invalid);
    try {
      await replace.mutateAsync({ photoId: photo.id, file });
    } catch (err) {
      onError(progressPhotoErrorMessage(err));
    }
  }

  return (
    <>
      {replace.isPending ? (
        <div role="status" className="absolute inset-0 flex flex-col items-center justify-center gap-2 rounded-md bg-background/80 text-xs font-medium text-foreground">
          <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> Trocando a foto…
        </div>
      ) : null}
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <Button variant="outline" size="icon" className="absolute right-1.5 top-1.5 h-10 w-10 bg-background/90" aria-label={`Opções da foto de ${label}`} disabled={replace.isPending}>
            {replace.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <MoreVertical className="h-4 w-4" />}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem className="min-h-10" onSelect={() => onOpen({ kind: "crop", photo })} disabled={!photo.display_url}>
            <CropIcon /> Editar enquadramento
          </DropdownMenuItem>
          <DropdownMenuItem className="min-h-10" onSelect={() => input.current?.click()}>
            <RefreshCw /> Trocar arquivo
          </DropdownMenuItem>
          <DropdownMenuItem className="min-h-10" onSelect={() => onOpen({ kind: "date", photo })}>
            <CalendarDays /> Alterar data
          </DropdownMenuItem>
          <DropdownMenuItem className="min-h-10 text-destructive" onSelect={() => onOpen({ kind: "delete", photo })}>
            <Trash2 /> Apagar
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <input
        ref={input}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="hidden"
        data-testid={`replace-${photo.id}`}
        onChange={(e) => {
          void pick(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
    </>
  );
}

const TITLES: Record<PhotoDialog["kind"], string> = { crop: "Editar enquadramento", date: "Alterar data", delete: "Apagar foto" };

export function PhotoActionDialog({ patientId, dialog, onClose }: { patientId: string; dialog: PhotoDialog; onClose: () => void }) {
  const { kind, photo } = dialog;
  const { crop: saveCrop, date, remove } = useProgressPhotoActions(patientId);
  const [frame, setFrame] = useState(cropOf(photo) ?? WHOLE_PHOTO);
  const [ratio, setRatio] = useState<number | null>(null);
  const [day, setDay] = useState(() => (photo.taken_at ? todayYmd(new Date(photo.taken_at)) : todayYmd()));
  const [error, setError] = useState<string | null>(null);
  const busy = saveCrop.isPending || date.isPending || remove.isPending;

  async function confirm() {
    setError(null);
    try {
      if (kind === "crop") {
        if (!ratio) return;
        await saveCrop.mutateAsync({ photoId: photo.id, crop: storedCrop(frame, ratio) });
      } else if (kind === "date") {
        const invalid = validatePhotoDate(day, todayYmd());
        if (invalid) return setError(invalid);
        await date.mutateAsync({ photoId: photo.id, takenOn: day });
      } else {
        await remove.mutateAsync(photo.id);
      }
      onClose();
    } catch (err) {
      setError(progressPhotoErrorMessage(err));
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{TITLES[kind]}</DialogTitle>
          <DialogDescription>
            {kind === "crop"
              ? "Arraste e aproxime. Vale para a galeria, a comparação, o app do paciente e os relatórios; a foto original não muda."
              : kind === "date"
                ? "A data define a ordem das fotos na linha do tempo."
                : `A foto de ${formatDate(photo.taken_at)} sai das telas e dos relatórios. Você pode restaurar depois em "Fotos apagadas".`}
          </DialogDescription>
        </DialogHeader>
        <DialogBody className="space-y-3">
          {kind === "crop" && photo.display_url ? <PhotoFrameEditor src={photo.display_url} value={frame} onChange={setFrame} onRatio={setRatio} /> : null}
          {kind === "date" ? (
            <div className="space-y-1.5">
              <Label htmlFor="photo-new-day">Data da foto</Label>
              <input id="photo-new-day" type="date" value={day} max={todayYmd()} onChange={(e) => setDay(e.target.value)} className="h-10 w-full rounded-md border border-input bg-background px-2 text-sm" />
            </div>
          ) : null}
          {error ? (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          ) : null}
        </DialogBody>
        <DialogFooter>
          <Button variant="outline" className="h-10" onClick={onClose} disabled={busy}>
            Cancelar
          </Button>
          <Button variant={kind === "delete" ? "destructive" : "default"} className="h-10" onClick={confirm} disabled={busy || (kind === "crop" && !ratio)}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            {kind === "delete" ? "Apagar" : "Salvar"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
