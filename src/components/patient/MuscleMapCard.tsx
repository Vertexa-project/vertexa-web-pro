import { useState } from "react";
import { Accessibility, Info, Minus, TrendingDown, TrendingUp, type LucideIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { MuscleBody } from "./MuscleBody";
import { useMuscleMap } from "@/hooks/useMuscleMap";
import {
  BANDS, BAND_COLOR, BAND_LABEL, BAND_RANGE, BODY_BACK, BODY_FRONT, EMPTY_TEXT, MOBILITY_NOTE, MUSCLE_PERIODS, ONLY_SUPPORT_TEXT, PERIOD_LONG, PERIOD_SHORT,
  compareNote, isEmptyPeriod, mobilityRowText, muscleLabel, muscleViews, regionName, setsText, sourceText, unclassifiedText, withoutSetsText,
  type DeltaKind, type MuscleMap, type MusclePeriod, type MuscleView,
} from "@/lib/domain/muscleMap";

const DELTA_ICON: Record<DeltaKind, LucideIcon> = { up: TrendingUp, down: TrendingDown, same: Minus };

function MuscleRow({ v }: { v: MuscleView }) {
  const Delta = v.delta ? DELTA_ICON[v.delta.kind] : null;
  return (
    <li className="grid grid-cols-[6.5rem_minmax(0,1fr)] items-center gap-x-2 gap-y-0.5 py-1" data-testid={`mm-row-${v.key}`} data-band={v.band}>
      <span className="text-xs font-medium text-foreground [overflow-wrap:normal] [word-break:keep-all]">{v.label}</span>
      <div role="img" aria-label={`${v.label}: ${setsText(v.weighted)} contando o apoio, faixa ${BAND_LABEL[v.band]}`} className="h-2.5 w-full overflow-hidden rounded-full bg-muted">
        <div className="h-full rounded-full" style={{ width: `${v.bar}%`, backgroundColor: BAND_COLOR[v.band] }} />
      </div>
      <span />
      <p className="min-w-0 text-[11px] leading-tight text-muted-foreground">
        <span className="font-semibold text-foreground">{setsText(v.primary)}</span>
        {v.supportOnly ? ` · ${ONLY_SUPPORT_TEXT}` : ""}{` · ${BAND_LABEL[v.band]}`}
        {v.secondary > 0 && v.primary > 0 ? ` · apoio: ${v.secondary}` : v.secondary > 0 ? ` (${v.secondary} de apoio)` : ""}
        {Delta && v.delta ? <span className="ml-1" data-testid={`mm-delta-${v.key}`}><Delta className="mr-0.5 inline h-3 w-3 align-[-2px]" aria-hidden />{v.delta.text}</span> : null}
      </p>
    </li>
  );
}

function Side({ title, keys, views }: { title: string; keys: readonly string[]; views: MuscleView[] }) {
  return (
    <section aria-label={title} className="min-w-0">
      <h4 className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{title}</h4>
      <ul className="divide-y">{keys.map((k) => { const v = views.find((x) => x.key === k); return v ? <MuscleRow key={k} v={v} /> : null; })}</ul>
    </section>
  );
}

function Body({ map }: { map: MuscleMap }) {
  const cur = map.current;
  if (isEmptyPeriod(cur)) return <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground" data-testid="mm-empty">{EMPTY_TEXT}</p>;
  const views = muscleViews(map, muscleLabel);
  const without = withoutSetsText(cur);
  return (
    <>
      {cur.has_strength ? (
        <div className="space-y-3">
          <p className="text-sm text-foreground" data-testid="mm-total">
            <span className="font-semibold">{setsText(cur.sets_total)}</span> no período. Na faixa, cada série conta 1 no músculo principal e 0,5 no de apoio.
          </p>
          <MuscleBody views={views} />
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Side title="Frente do corpo" keys={BODY_FRONT} views={views} />
            <Side title="Costas" keys={BODY_BACK} views={views} />
          </div>
          <ul className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-muted-foreground" aria-label="Legenda das faixas" data-testid="mm-legend">
            {BANDS.map((b) => (
              <li key={b} className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: BAND_COLOR[b] }} aria-hidden /><span><strong className="font-semibold text-foreground">{BAND_LABEL[b]}</strong>: {BAND_RANGE[b]}</span></li>
            ))}
          </ul>
          <p className="text-xs text-muted-foreground" data-testid="mm-source">{sourceText(cur)}</p>
          {cur.unclassified_sets > 0 ? <p className="text-xs text-foreground" data-testid="mm-unclassified">{unclassifiedText(cur.unclassified_sets)} (exercício ainda sem classificação na biblioteca; fora do mapa).</p> : null}
          {without ? <p className="text-xs text-muted-foreground">{without}</p> : null}
          <p className="text-xs text-muted-foreground" data-testid="mm-compare">{compareNote(map)}{isEmptyPeriod(map.previous) ? " O período anterior não tem treino registrado." : ""}</p>
        </div>
      ) : (
        <p className="rounded-lg border border-dashed p-3 text-sm text-muted-foreground" data-testid="mm-no-strength">Sem treino de força registrado no período.</p>
      )}
      <section className="mt-4 space-y-1.5 rounded-lg border p-3" aria-label="Mobilidade" data-testid="mm-mobility">
        <h4 className="flex items-center gap-1.5 text-sm font-medium text-foreground"><Accessibility className="h-4 w-4 text-primary" aria-hidden />Mobilidade por região</h4>
        {cur.mobility.has_data ? (
          <>
            <p className="text-xs text-foreground">{mobilityRowText({ region: "", sessions: cur.mobility.sessions, minutes: cur.mobility.minutes })} no período</p>
            <ul className="divide-y text-xs">
              {cur.mobility.regions.map((r) => (
                <li key={r.region} className="flex items-baseline justify-between gap-2 py-1"><span className="font-medium text-foreground">{regionName(r.region)}</span><span className="text-right text-muted-foreground">{mobilityRowText(r)}</span></li>
              ))}
            </ul>
          </>
        ) : <p className="text-xs text-muted-foreground">Sem mobilidade registrada no período.</p>}
        <p className="text-[11px] text-muted-foreground">{MOBILITY_NOTE}</p>
      </section>
    </>
  );
}

/**
 * Mapa muscular na ficha, aba Treino (cartão 2055, Entrega 3): séries por músculo (primário conta 1; apoio à parte), faixa de intensidade, legenda, troca de período,
 * comparativo com o período anterior, mobilidade por região e o aviso de leitura. Sem treino = "Sem treino registrado no período" (nunca mapa zerado). Contas do servidor.
 */
export function MuscleMapCard({ patientId }: { patientId: string }) {
  const [period, setPeriod] = useState<MusclePeriod>("week");
  const { data: map, isLoading, isError, refetch } = useMuscleMap(patientId, period);
  return (
    <Card data-testid="muscle-map-card">
      <CardHeader className="space-y-2">
        <CardTitle className="flex items-center gap-2 text-base"><Accessibility className="h-4 w-4 text-primary" aria-hidden />Mapa muscular</CardTitle>
        <div role="group" aria-label="Período do mapa muscular" className="grid grid-cols-3 gap-1">
          {MUSCLE_PERIODS.map((p) => (
            <Button key={p} type="button" size="sm" variant={p === period ? "default" : "outline"} aria-pressed={p === period} title={PERIOD_LONG[p]} onClick={() => setPeriod(p)} className="min-w-0 whitespace-nowrap px-1 text-xs">{PERIOD_SHORT[p]}</Button>
          ))}
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        {isLoading ? <p className="text-sm text-muted-foreground" aria-busy="true">Carregando o mapa muscular…</p> : null}
        {isError && !isLoading ? (
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm"><span className="text-destructive">Não foi possível carregar o mapa muscular.</span><Button type="button" size="sm" variant="outline" onClick={() => refetch()}>Tentar de novo</Button></div>
        ) : null}
        {map && !isLoading ? <Body map={map} /> : null}
        <p className="flex items-start gap-1.5 text-xs text-muted-foreground" data-testid="mm-notice"><Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden /><span>{map?.notice ?? "Volume de séries registradas, não ativação do músculo, ganho de massa ou lesão. Não use o mapa sozinho para concluir sobre recuperação."}</span></p>
      </CardContent>
    </Card>
  );
}
