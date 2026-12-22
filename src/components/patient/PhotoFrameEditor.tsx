import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { Minus, Plus, RotateCcw } from "lucide-react";

import { Button } from "@/components/ui/button";
import { clampCrop, frameStyle, MAX_ZOOM, panCrop, type Crop } from "@/lib/domain/photoFrame";

export const WHOLE_PHOTO: Crop = { x: 0.5, y: 0.5, zoom: 1 };

/** Enquadrar arrastando e aproximando (dedo, mouse ou teclado). Só muda o que aparece; o arquivo fica como está. */
export function PhotoFrameEditor({ src, value, onChange, onRatio }: { src: string; value: Crop; onChange: (c: Crop) => void; onRatio: (r: number) => void }) {
  const [ratio, setRatio] = useState<number | null>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const zoomTo = (zoom: number) => ratio && onChange(clampCrop({ ...value, zoom }, ratio));
  const pan = (dx: number, dy: number) => ratio && onChange(panCrop(value, ratio, dx, dy));

  function move(e: PointerEvent<HTMLDivElement>) {
    const prev = pointers.current.get(e.pointerId);
    if (!prev || !ratio) return;
    const next = { x: e.clientX, y: e.clientY };
    const other = [...pointers.current].find(([id]) => id !== e.pointerId)?.[1];
    pointers.current.set(e.pointerId, next);
    if (other) {
      // dois dedos: a distância entre eles controla o zoom
      const before = Math.hypot(prev.x - other.x, prev.y - other.y);
      if (before > 0) zoomTo(value.zoom * (Math.hypot(next.x - other.x, next.y - other.y) / before));
      return;
    }
    const width = e.currentTarget.getBoundingClientRect().width || 1;
    pan((next.x - prev.x) / width, (next.y - prev.y) / width);
  }

  function key(e: KeyboardEvent) {
    const step = e.shiftKey ? 0.1 : 0.03;
    const actions: Record<string, () => void> = {
      ArrowLeft: () => pan(-step, 0),
      ArrowRight: () => pan(step, 0),
      ArrowUp: () => pan(0, -step),
      ArrowDown: () => pan(0, step),
      "+": () => zoomTo(value.zoom + 0.1),
      "=": () => zoomTo(value.zoom + 0.1),
      "-": () => zoomTo(value.zoom - 0.1),
      "0": () => onChange(WHOLE_PHOTO),
    };
    const run = actions[e.key];
    if (run) {
      e.preventDefault();
      run();
    }
  }

  const release = (e: PointerEvent) => pointers.current.delete(e.pointerId);

  return (
    <div className="mx-auto w-full max-w-[15rem] space-y-2">
      <div
        role="group"
        tabIndex={0}
        aria-label="Enquadramento da foto: arraste para mover, use as setas do teclado e os botões de zoom"
        data-testid="frame-editor"
        onKeyDown={key}
        onPointerDown={(e) => {
          pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
          e.currentTarget.setPointerCapture?.(e.pointerId);
        }}
        onPointerMove={move}
        onPointerUp={release}
        onPointerCancel={release}
        onWheel={(e) => zoomTo(value.zoom - Math.sign(e.deltaY) * 0.1)}
        className="relative aspect-[3/4] w-full cursor-move touch-none select-none overflow-hidden rounded-md border bg-muted focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <img
          src={src}
          alt="Prévia do enquadramento"
          draggable={false}
          onLoad={(e) => {
            const { naturalWidth: w, naturalHeight: h } = e.currentTarget;
            if (!w || !h) return;
            setRatio(w / h);
            onRatio(w / h);
          }}
          className={ratio ? "pointer-events-none absolute max-w-none" : "pointer-events-none absolute inset-0 h-full w-full object-contain"}
          style={ratio ? frameStyle(value, ratio) : undefined}
        />
      </div>
      <div className="flex items-center gap-2">
        <Button type="button" variant="outline" size="icon" className="h-10 w-10 shrink-0" aria-label="Afastar" onClick={() => zoomTo(value.zoom - 0.25)}>
          <Minus className="h-4 w-4" />
        </Button>
        <input
          type="range"
          min={1}
          max={MAX_ZOOM}
          step={0.05}
          value={value.zoom}
          onChange={(e) => zoomTo(Number(e.target.value))}
          aria-label="Zoom"
          className="h-10 min-w-0 flex-1"
        />
        <Button type="button" variant="outline" size="icon" className="h-10 w-10 shrink-0" aria-label="Aproximar" onClick={() => zoomTo(value.zoom + 0.25)}>
          <Plus className="h-4 w-4" />
        </Button>
      </div>
      <Button type="button" variant="ghost" className="h-10 w-full" onClick={() => onChange(WHOLE_PHOTO)}>
        <RotateCcw className="h-4 w-4" />
        Mostrar a foto inteira
      </Button>
    </div>
  );
}
