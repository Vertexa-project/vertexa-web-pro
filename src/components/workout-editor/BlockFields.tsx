// Campos editáveis de cardio, mobilidade e aquecimento (Quadro #3428, C08): modalidade, duração, intensidade e dias.
import { useState } from "react";

import { DAY_KEYS, DAY_LABEL, INTENSITY_MODES, TALK_OPTIONS, intensityMode, intensityOutOfScale, type BlockFields as Fields, type IntensityMode } from "@/lib/domain/trainingBlocks";
import { cn } from "@/lib/utils";
import type { EditorItem } from "@/lib/domain/workoutEditor";

const field = "h-10 min-w-0 rounded-md border border-input bg-background px-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
const label = "flex min-w-0 flex-col gap-1 text-xs text-muted-foreground";

interface Props {
  /** Nome para os rótulos de acessibilidade. */
  name: string;
  value: Fields & { kind?: string | null };
  onChange: (patch: Partial<Omit<Fields, "kind">>) => void;
  /** Modalidades/exercícios da biblioteca deste tipo; escolher troca o nome. */
  options?: EditorItem[];
  libraryId?: string | null;
  onPick?: (item: EditorItem) => void;
}

const whole = (v: string, max: number): number | null => (v ? Math.max(1, Math.min(max, Math.round(Number(v)) || 1)) : null);

export function BlockFields({ name, value, onChange, options, libraryId, onPick }: Props) {
  const [hrNote, setHrNote] = useState<string | null>(null);
  const mode = intensityMode(value.intensity);
  const days = value.days ?? [];
  const cardio = value.kind !== "mobilidade";
  const num = /(\d+)/.exec(value.intensity ?? "")?.[1] ?? "";
  const outOfScale = intensityOutOfScale(value.intensity);
  const inverted = mode === "zona" && value.hr_min != null && value.hr_max != null && value.hr_min > value.hr_max;
  // escolha fechada: a escala não aceita "Zona 9" (achado D301)
  const scale = mode === "pse" ? ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9", "10"] : ["1", "2", "3", "4", "5"];
  function setMode(next: IntensityMode) {
    const start: Record<IntensityMode, string | null> = { nenhuma: null, pse: "PSE 5", zona: "Zona 2", fala: TALK_OPTIONS[0], texto: value.intensity || "Leve" };
    onChange({ intensity: start[next], ...(next === "zona" ? {} : { hr_min: null, hr_max: null }) });
  }
  return (
    <div className="grid w-full grid-cols-2 gap-2 sm:grid-cols-4">
      {options && onPick ? (
        <label className={cn(label, "col-span-2")}>{cardio ? "Modalidade" : "Exercício"}
          <select aria-label={`${cardio ? "Modalidade" : "Exercício"} de ${name}`} className={field} value={libraryId ?? ""} onChange={(e) => { const it = options.find((o) => o.id === e.target.value); if (it) onPick(it); }}>
            {options.some((o) => o.id === libraryId) ? null : <option value={libraryId ?? ""}>{name}</option>}
            {options.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
          </select>
        </label>
      ) : null}
      <label className={label}>Duração (min)
        <input type="number" min={1} max={360} className={field} aria-label={`Duração de ${name} (min)`} value={value.duration_seconds != null ? Math.round(value.duration_seconds / 60) : ""}
          onChange={(e) => onChange({ duration_seconds: e.target.value ? (whole(e.target.value, 360) as number) * 60 : null })} />
      </label>
      {cardio ? (
        <>
          <label className={label}>Intensidade por
            <select aria-label={`Tipo de intensidade de ${name}`} className={field} value={mode} onChange={(e) => setMode(e.target.value as IntensityMode)}>
              {INTENSITY_MODES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
          </label>
          {mode === "pse" || mode === "zona" ? (
            <label className={label}>{mode === "pse" ? "PSE (0 a 10)" : "Zona (1 a 5)"}
              <select className={field} aria-label={`${mode === "pse" ? "PSE" : "Zona"} de ${name}`} aria-invalid={outOfScale} value={num} onChange={(e) => onChange({ intensity: `${mode === "pse" ? "PSE" : "Zona"} ${e.target.value}` })}>
                {outOfScale ? <option value={num}>Escolha</option> : null}
                {scale.map((v) => <option key={v} value={v}>{v}</option>)}
              </select>
            </label>
          ) : null}
          {mode === "zona" ? (
            (["hr_min", "hr_max"] as const).map((k) => (
              <label key={k} className={label}>{k === "hr_min" ? "FC de (bpm)" : "FC até (bpm)"}
                <input type="number" min={30} max={230} className={field} aria-label={`${k === "hr_min" ? "FC mínima" : "FC máxima"} de ${name}`} value={value[k] ?? ""} onChange={(e) => onChange({ [k]: e.target.value ? Number(e.target.value) : null })}
                  onBlur={(e) => { const v = Number(e.target.value); if (!e.target.value || (v >= 30 && v <= 230)) return setHrNote(null); const fit = v < 30 ? 30 : 230; onChange({ [k]: fit }); setHrNote(`A frequência vai de 30 a 230 bpm: troquei ${e.target.value} por ${fit}.`); }} />
              </label>
            ))
          ) : null}
          {mode === "fala" ? (
            <label className={label}>Teste da fala
              <select aria-label={`Teste da fala de ${name}`} className={field} value={value.intensity ?? ""} onChange={(e) => onChange({ intensity: e.target.value })}>
                {TALK_OPTIONS.map((o) => <option key={o} value={o}>{o.replace("Fala: ", "")}</option>)}
              </select>
            </label>
          ) : null}
          {mode === "texto" ? (
            <label className={label}>Intensidade
              <input maxLength={40} className={field} aria-label={`Intensidade de ${name}`} value={value.intensity ?? ""} onChange={(e) => onChange({ intensity: e.target.value })} />
            </label>
          ) : null}
        </>
      ) : (
        (["sets", "reps"] as const).map((k) => (
          <label key={k} className={label}>{k === "sets" ? "Séries" : "Repetições"}
            <input type="number" min={1} max={k === "sets" ? 20 : 100} className={field} aria-label={`${k === "sets" ? "Séries" : "Repetições"} de ${name}`} value={value[k] ?? ""} onChange={(e) => onChange({ [k]: whole(e.target.value, k === "sets" ? 20 : 100) })} />
          </label>
        ))
      )}
      {cardio && (outOfScale || inverted || (mode === "zona" && hrNote)) ? (
        <p role="status" className="col-span-2 text-xs text-warning-foreground dark:text-warning sm:col-span-4">
          {[
            outOfScale ? `${num ? `${mode === "pse" ? "PSE" : "Zona"} ${num} não existe. ` : ""}Escolha ${mode === "pse" ? "a PSE de 0 a 10" : "a zona de 1 a 5"}; sem escolha, o treino é salvo sem intensidade.` : "",
            inverted ? `A frequência inicial é maior que a final. Ao salvar, fica de ${value.hr_max} até ${value.hr_min} bpm.` : "",
            mode === "zona" && hrNote ? hrNote : "",
          ].filter(Boolean).join(" ")}
        </p>
      ) : null}
      <div className="col-span-2 flex flex-wrap items-center gap-1 sm:col-span-4" role="group" aria-label={`Dias de ${name}`}>
        <span className="mr-1 text-xs text-muted-foreground">Dias</span>
        {DAY_KEYS.map((d) => (
          <button key={d} type="button" aria-pressed={days.includes(d)} onClick={() => onChange({ days: DAY_KEYS.filter((x) => (x === d ? !days.includes(d) : days.includes(x))) })}
            className={cn("h-10 min-w-10 rounded-full border px-2 text-xs", days.includes(d) ? "border-foreground bg-foreground font-semibold text-background" : "border-border text-muted-foreground hover:bg-accent")}>
            {DAY_LABEL[d]}
          </button>
        ))}
      </div>
    </div>
  );
}
