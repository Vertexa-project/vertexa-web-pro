// Blocos visuais das duas versões do relatório de análise. A cor é a da clínica; o mapa muscular usa os tons de laranja da tela.
import { Fragment, type ReactNode } from "react";
import { Image, Path, Svg, View } from "@react-pdf/renderer";

import { BAND_COLOR, BAND_LABEL, BANDS, type Band } from "@/lib/domain/muscleMap";
import { BODY_VIEWBOX, OFFICIAL_MUSCLES, type BodySide } from "@/lib/domain/officialMuscles";
import type { Metric } from "@/lib/domain/analysis/body";
import { NO_RECORD } from "@/lib/domain/analysis/delta";
import { brDate, type Step } from "@/lib/domain/analysis/next";
import { PERIOD_CHOICES, type PeriodChoice } from "@/lib/domain/analysis/period";
import type { AreaView } from "@/lib/domain/analysis/routine";
import type { MuscleLine } from "@/lib/domain/analysis/training";
import { Text } from "../pdfText";
import { Ring, Table, useBrand, type Column } from "../primitives";
import { RADIUS, TOKENS } from "../theme";

export interface PhotoShot { uri: string | null; date: string }
export interface PhotoView { label: string; before: PhotoShot | null; after: PhotoShot | null }
export interface BodyImages { front: string; back: string }

const small = { fontSize: 7.6, color: TOKENS.muted, lineHeight: 1.35 } as const;

export function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={{ marginTop: 9 }} wrap={false}>
      <Text style={{ fontSize: 10.5, fontWeight: 600, lineHeight: 1.3, marginBottom: 4 }}>{title}</Text>
      {children}
    </View>
  );
}

export function Missing({ titles }: { titles: string[] }) {
  return (
    <View style={{ marginTop: 9 }}>
      {titles.map((t) => <Text key={t} style={{ ...small, fontSize: 8.6 }}>{`${t}: ${NO_RECORD}`}</Text>)}
    </View>
  );
}

export const Small = ({ children }: { children: ReactNode }) => <Text style={small}>{children}</Text>;

export function Metrics({ items, size = 17, column }: { items: Array<Metric & { goal?: string | null; /** O único bloco na cor da clínica da página. */ highlight?: boolean }>; size?: number; /** Um embaixo do outro, para ficar ao lado das fotos. */ column?: boolean }) {
  const brand = useBrand();
  return (
    <View style={column ? {} : { flexDirection: "row", marginHorizontal: -1.5 }}>
      {items.map((m) => {
        const on = m.highlight ? { color: TOKENS.white } : {};
        return (
          <View key={m.key} style={{ ...(column ? { marginBottom: 4 } : { flex: 1 }), backgroundColor: m.highlight ? brand.brandBg : TOKENS.white, borderRadius: RADIUS.md, padding: 7, marginHorizontal: 1.5 }}>
            <Text style={{ ...small, ...on }}>{m.label}</Text>
            <Text style={{ fontSize: m.value === NO_RECORD ? 9 : size, fontWeight: m.value === NO_RECORD ? 400 : 300, lineHeight: 1.25, marginTop: 2, ...on }}>{m.value}</Text>
            {m.change ? <Text style={{ ...small, fontSize: 7, ...on }}>{m.change}</Text> : null}
            {m.goal ? <Text style={{ ...small, fontSize: 7, ...on }}>{m.goal}</Text> : null}
          </View>
        );
      })}
    </View>
  );
}

export function PeriodChips({ choice }: { choice: PeriodChoice }) {
  const brand = useBrand();
  return (
    <View style={{ flexDirection: "row", marginTop: 5 }}>
      {PERIOD_CHOICES.map((c) => (
        <View key={c.value} style={{ backgroundColor: c.value === choice ? brand.brandBg : TOKENS.white, borderRadius: RADIUS.sm, paddingVertical: 2, paddingHorizontal: 8, marginRight: 3 }}>
          <Text style={{ fontSize: 7.4, lineHeight: 1.3, color: c.value === choice ? TOKENS.white : TOKENS.muted }}>{c.short}</Text>
        </View>
      ))}
    </View>
  );
}

function Shot({ shot, tag, height }: { shot: PhotoShot | null; tag: string; height: number }) {
  return (
    <View style={{ width: height * 0.75, marginRight: 4 }}>
      <View style={{ height, backgroundColor: TOKENS.white, borderRadius: RADIUS.md, alignItems: "center", justifyContent: "center", overflow: "hidden" }}>
        {shot?.uri ? <Image src={shot.uri} style={{ width: height * 0.75, height, objectFit: "contain" }} /> : <Text style={{ ...small, textAlign: "center", padding: 4 }}>{shot ? "Imagem indisponível" : tag === "Antes" ? "Só uma foto no período" : "Sem foto no período"}</Text>}
      </View>
      <Text style={{ ...small, textAlign: "center" }}>{shot ? `${tag}: ${brDate(shot.date)}` : tag}</Text>
    </View>
  );
}

/** Antes e agora de cada vista escolhida, lado a lado. */
export function Photos({ views, height, aside }: { views: PhotoView[]; height: number; /** Ocupa o espaço livre ao lado da última foto. */ aside?: ReactNode }) {
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
      {views.map((v) => (
        <View key={v.label} style={{ marginRight: 10, marginBottom: 4 }}>
          <Text style={{ fontSize: 8.4, lineHeight: 1.3, marginBottom: 2 }}>{v.label}</Text>
          <View style={{ flexDirection: "row" }}>
            <Shot shot={v.before} tag="Antes" height={height} />
            <Shot shot={v.after} tag="Agora" height={height} />
          </View>
        </View>
      ))}
      {aside ? <View style={{ flex: 1, paddingTop: 13 }}>{aside}</View> : null}
    </View>
  );
}

function Figure({ side, image, bands, height }: { side: BodySide; image: string; bands: Map<string, Band>; height: number }) {
  const { w, h } = BODY_VIEWBOX[side];
  const width = (height * w) / h;
  return (
    <View style={{ width, height, marginRight: 8 }}>
      <Image src={image} style={{ position: "absolute", width, height }} />
      <Svg width={width} height={height} viewBox={`0 0 ${w} ${h}`} style={{ position: "absolute" }}>
        {OFFICIAL_MUSCLES.filter((m) => m.side === side && (bands.get(m.muscle) ?? 0) > 0).map((m) => (
          <Path key={m.id} d={m.d} fill={BAND_COLOR[bands.get(m.muscle)!]} fillOpacity={0.9} />
        ))}
      </Svg>
    </View>
  );
}

/** Avatar oficial, frente e costas, pintado pela mesma faixa e cor da tela. */
export function MuscleMap({ muscles, images, height }: { muscles: MuscleLine[]; images: BodyImages; height: number }) {
  const bands = new Map(muscles.map((m) => [m.key, m.band] as const));
  return (
    <View>
      <View style={{ flexDirection: "row" }}>
        <Figure side="front" image={images.front} bands={bands} height={height} />
        <Figure side="back" image={images.back} bands={bands} height={height} />
      </View>
      <View style={{ flexDirection: "row", flexWrap: "wrap", marginTop: 3, width: Math.max(200, height * 1.25) }}>
        {BANDS.map((b) => (
          <View key={b} style={{ flexDirection: "row", alignItems: "center", marginRight: 6 }}>
            <View style={{ width: 6, height: 6, backgroundColor: BAND_COLOR[b], marginRight: 2 }} />
            <Text style={{ ...small, fontSize: 6.6 }}>{BAND_LABEL[b]}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}

export function Trained({ muscles }: { muscles: MuscleLine[] }) {
  const names = (f: (m: MuscleLine) => boolean) => muscles.filter(f).map((m) => m.label).join(", ") || "nenhum";
  return (
    <View style={{ marginTop: 4 }}>
      <Text style={{ fontSize: 8.4, lineHeight: 1.4 }}>{`Treinou: ${names((m) => m.band > 0)}`}</Text>
      <Text style={{ fontSize: 8.4, lineHeight: 1.4 }}>{`Faltou: ${names((m) => m.band === 0)}`}</Text>
    </View>
  );
}

export function Rings({ areas }: { areas: AreaView[] }) {
  const brand = useBrand();
  return (
    <View style={{ flexDirection: "row" }}>
      {areas.map((a) => (
        <View key={a.area} style={{ flex: 1, alignItems: "center" }}>
          <View style={{ width: 52, height: 52 }}>
            <Ring value={a.percent ?? 0} size={52} stroke={4} color={a.percent == null ? TOKENS.track : brand.brand} track={TOKENS.track} />
            <Text style={{ position: "absolute", top: 20, left: 0, width: 52, textAlign: "center", fontSize: a.percent == null ? 6 : 9, lineHeight: 1.2 }}>{a.value}</Text>
          </View>
          <Text style={{ fontSize: 8, lineHeight: 1.3 }}>{a.label}</Text>
          {a.change && a.percent != null ? <Text style={{ ...small, fontSize: 6.4, textAlign: "center", paddingHorizontal: 3 }}>{a.change}</Text> : null}
        </View>
      ))}
    </View>
  );
}

export function Steps({ steps }: { steps: Step[] }) {
  const brand = useBrand();
  return (
    <View style={{ flexDirection: "row", marginHorizontal: -1.5 }}>
      {steps.map((s, i) => (
        <View key={`${s.title}${i}`} style={{ flex: 1, backgroundColor: TOKENS.white, borderRadius: RADIUS.md, padding: 7, marginHorizontal: 1.5 }}>
          <Text style={{ fontSize: 8, color: brand.brandInk, lineHeight: 1.3 }}>{`Passo ${i + 1}`}</Text>
          <Text style={{ fontSize: 8.8, lineHeight: 1.3 }}>{s.title}</Text>
          <Text style={small}>{s.detail}</Text>
        </View>
      ))}
    </View>
  );
}

/** Barras por semana; o traço é o previsto da ficha. */
export function WeekBars({ weeks, planned, since }: { weeks: Array<{ label: string; done: number; planned: boolean }>; planned: number | null; since: string | null }) {
  const brand = useBrand();
  const top = Math.max(1, planned ?? 0, ...weeks.map((w) => w.done));
  const H = 42;
  const step = Math.ceil(weeks.length / 13);
  return (
    <View>
      {/* o número fica numa linha própria, acima das barras: o traço do previsto nunca passa por ele */}
      <View style={{ flexDirection: "row", marginTop: 5, marginBottom: 2 }}>
        {weeks.map((w) => <Text key={w.label} style={{ ...small, flex: 1, fontSize: 6.4, textAlign: "center" }}>{String(w.done)}</Text>)}
      </View>
      <View style={{ flexDirection: "row", alignItems: "flex-end", height: H + 1 }}>
        {weeks.map((w) => (
          <View key={w.label} style={{ flex: 1, height: H + 1, alignItems: "center", justifyContent: "flex-end" }}>
            <View style={{ width: "60%", height: (w.done / top) * H, backgroundColor: brand.brand }} />
            {planned && w.planned ? <View style={{ position: "absolute", left: 0, right: 0, bottom: (planned / top) * H, borderTopWidth: 0.8, borderTopColor: TOKENS.inverse }} /> : null}
          </View>
        ))}
      </View>
      <View style={{ flexDirection: "row" }}>
        {weeks.map((w, i) => <Text key={w.label} style={{ ...small, flex: 1, fontSize: 5.6, textAlign: "center" }}>{i % step === 0 ? w.label : ""}</Text>)}
      </View>
      {planned ? <Small>{`Traço preto: previsto na ficha atual${since ? ` (desde ${since})` : ""}, ${planned.toLocaleString("pt-BR")} por semana.`}</Small> : null}
    </View>
  );
}

export function List({ lines, max = 8 }: { lines: string[]; max?: number }) {
  return (
    <View>
      {lines.slice(0, max).map((l, i) => <Text key={`${l}${i}`} style={{ fontSize: 8.4, lineHeight: 1.45 }}>{`• ${l}`}</Text>)}
      {lines.length > max ? <Small>{`e mais ${lines.length - max}`}</Small> : null}
    </View>
  );
}

export function Rows({ columns, rows, max = 10 }: { columns: Column[]; rows: Array<Record<string, string>>; max?: number }) {
  return (
    <Fragment>
      <View style={{ backgroundColor: TOKENS.white, borderRadius: RADIUS.md, paddingHorizontal: 8, paddingBottom: 2 }}>
        <Table columns={columns} rows={rows.slice(0, max)} />
      </View>
      {rows.length > max ? <Small>{`e mais ${rows.length - max}`}</Small> : null}
    </Fragment>
  );
}

export function Signature({ name, registry }: { name: string | null; registry: string | null }) {
  return (
    <View style={{ marginTop: 16 }} wrap={false}>
      <View style={{ width: 230, borderTopWidth: 0.8, borderTopColor: TOKENS.inverse, paddingTop: 3 }}>
        <Text style={{ fontSize: 8.6, lineHeight: 1.3 }}>{`Revisado por ${name ?? ""}`.trim()}</Text>
        <Small>{registry ? `Registro ${registry}` : "CRM:"}</Small>
      </View>
      <Small>Montado pela VertexAI com os registros do período. Vale depois da revisão do profissional.</Small>
    </View>
  );
}
