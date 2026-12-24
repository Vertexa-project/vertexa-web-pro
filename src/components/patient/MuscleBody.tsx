import { useMemo } from "react";

import bodyBack from "@/assets/body/Body_back.png";
import bodyFront from "@/assets/body/Body_front.png";
import { BAND_COLOR, BAND_LABEL, type Band, type MuscleView } from "@/lib/domain/muscleMap";
import { BODY_VIEWBOX, OFFICIAL_MUSCLES, type BodySide } from "@/lib/domain/officialMuscles";

function Face({ side, bands }: { side: BodySide; bands: Map<string, Band> }) {
  const { w, h } = BODY_VIEWBOX[side];
  return (
    <figure className="min-w-0 text-center">
      <div className="relative mx-auto aspect-[816/1456] h-64" data-testid={`mb-${side}`}>
        <img src={side === "front" ? bodyFront : bodyBack} alt="" aria-hidden className="absolute inset-0 h-full w-full select-none object-contain" draggable={false} loading="lazy" />
        <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="xMidYMid meet" className="absolute inset-0 h-full w-full" aria-hidden>
          {OFFICIAL_MUSCLES.filter((m) => m.side === side).map((m) => {
            const band = bands.get(m.muscle) ?? 0;
            return band > 0 ? <path key={m.id} d={m.d} data-muscle={m.muscle} data-band={band} fill={BAND_COLOR[band]} fillOpacity={0.9} /> : null;
          })}
        </svg>
      </div>
      <figcaption className="mt-1 text-xs text-muted-foreground">{side === "front" ? "Frente" : "Costas"}</figcaption>
    </figure>
  );
}

/** Avatar oficial, o mesmo para homens e mulheres, pintado pela faixa de séries por semana (igual ao app do paciente). */
export function MuscleBody({ views }: { views: MuscleView[] }) {
  const bands = useMemo(() => new Map(views.map((v) => [v.key, v.band] as const)), [views]);
  const worked = views.filter((v) => v.band > 0);
  const summary = worked.length ? worked.map((v) => `${v.label}: ${BAND_LABEL[v.band]}`).join("; ") : "nenhum grupo treinado";
  return (
    <div role="img" aria-label={`Mapa muscular. ${summary}`} className="flex items-start justify-center gap-6">
      <Face side="front" bands={bands} />
      <Face side="back" bands={bands} />
    </div>
  );
}
