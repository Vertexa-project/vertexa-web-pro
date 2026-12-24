import { useId } from "react";

import { MIN_BODY, type BodyMarks } from "@/lib/domain/analysis/align";

/** Marcação do topo da cabeça e dos pés em uma foto, para alinhar o par pela altura do corpo. */
export function PhotoHeightMarker({ uri, label, marks, onChange }: { uri: string; label: string; marks: BodyMarks; onChange: (m: BodyMarks) => void }) {
  const id = useId();
  const slider = (key: keyof BodyMarks, name: string, min: number, max: number) => (
    <div>
      <label htmlFor={`${id}-${key}`} className="text-xs text-muted-foreground">{name}</label>
      <input
        id={`${id}-${key}`}
        type="range"
        aria-label={`${name}, ${label}`}
        className="block h-8 w-full accent-primary"
        min={Math.round(min * 100)}
        max={Math.round(max * 100)}
        value={Math.round(marks[key] * 100)}
        onChange={(e) => onChange({ ...marks, [key]: Number(e.target.value) / 100 })}
      />
    </div>
  );
  return (
    <figure className="min-w-0">
      <div className="relative mx-auto w-fit max-w-full">
        <img src={uri} alt={label} className="block h-56 max-w-full" />
        {(["top", "bottom"] as const).map((k) => (
          <div key={k} aria-hidden className="pointer-events-none absolute inset-x-0 border-t-2 border-primary" style={{ top: `${marks[k] * 100}%` }} />
        ))}
      </div>
      <figcaption className="mt-1 text-center text-xs">{label}</figcaption>
      {slider("top", "Topo da cabeça", 0, marks.bottom - MIN_BODY)}
      {slider("bottom", "Pés", marks.top + MIN_BODY, 1)}
    </figure>
  );
}
