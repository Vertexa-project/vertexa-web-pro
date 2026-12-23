/**
 * Gráficos de instrumento dos PDFs VERTEXA em SVG do react-pdf (nítidos no PDF, sem canvas).
 * Porte das funções arc, ruler, dots, steps, signal e phases do gerador de referência do guia (gen.py),
 * mais a curva de peso. Finos, rotulados direto no traço, no máximo duas cores de dado.
 * Laranja = dado atual ou destaque; preto = histórico ou referência; cinza = sem dado.
 */
import { Svg, Path, Circle, Rect, Line, Polyline, Text as SvgText } from "@react-pdf/renderer";

import { validateWeighings, fmtDayMonth, fmtNumber, type WeighingInput } from "./dataRules";
import { FONT, TOKENS } from "./theme";

const MONO = FONT.mono;
const r1 = (n: number): number => Math.round(n * 10) / 10;

// ============================================================ arco (VRI, adesão, sono, conclusão)
export interface ArcProps {
  /** 0 a 100. */
  value: number;
  width?: number;
  stroke?: number;
  color?: string;
  track?: string;
}
/** Semicírculo de 0 a 100 com o ponto no valor. Altura = width / 2 + 4. */
export function Arc({ value, width = 170, stroke = 3, color = TOKENS.brand, track = TOKENS.track }: ArcProps) {
  const v = Math.max(0, Math.min(100, Number.isFinite(value) ? value : 0)) / 100;
  const r = width / 2 - stroke;
  const cx = width / 2;
  const cy = width / 2;
  const pt = (a: number): [number, number] => [cx + r * Math.cos(Math.PI * (1 - a)), cy - r * Math.sin(Math.PI * (1 - a))];
  const [x0, y0] = pt(0);
  const [x1, y1] = pt(1);
  const [xv, yv] = pt(v);
  return (
    <Svg width={width} height={width / 2 + 4} viewBox={`0 0 ${width} ${width / 2 + 4}`}>
      <Path d={`M${r1(x0)},${r1(y0)} A${r},${r} 0 0 1 ${r1(x1)},${r1(y1)}`} fill="none" stroke={track} strokeWidth={stroke} />
      {v > 0 ? <Path d={`M${r1(x0)},${r1(y0)} A${r},${r} 0 0 1 ${r1(xv)},${r1(yv)}`} fill="none" stroke={color} strokeWidth={stroke} /> : null}
      <Circle cx={r1(xv)} cy={r1(yv)} r={4} fill={color} />
    </Svg>
  );
}

// ============================================================ régua vertical (% gordura, IMC)
export interface RulerProps {
  value: number;
  lo: number;
  hi: number;
  height?: number;
  width?: number;
  color?: string;
}
/** Régua preta com marcas brancas e preenchimento laranja até o valor; extremos em mono cinza à direita. */
export function Ruler({ value, lo, hi, height = 118, width = 46, color = TOKENS.brand }: RulerProps) {
  const span = hi - lo || 1;
  const clamped = Math.max(lo, Math.min(hi, value));
  const y = (v: number) => height - 6 - ((v - lo) / span) * (height - 12);
  const ticks = Array.from({ length: 21 }, (_, k) => y(lo + (k * span) / 20));
  const yv = y(clamped);
  return (
    <Svg width={width + 30} height={height} viewBox={`0 0 ${width + 30} ${height}`}>
      <Rect x={12} y={0} width={width - 12} height={height} fill={TOKENS.inverse} />
      {ticks.map((ty, k) => (
        <Line key={k} x1={k % 5 ? width - 14 : width - 20} x2={width} y1={r1(ty)} y2={r1(ty)} stroke={TOKENS.white} strokeWidth={0.8} />
      ))}
      <Rect x={12} y={r1(yv)} width={width - 12} height={r1(height - yv)} fill={color} />
      <Line x1={0} x2={width + 6} y1={r1(yv)} y2={r1(yv)} stroke={TOKENS.inverse} strokeWidth={1} />
      <SvgText x={width + 8} y={r1(y(hi) + 4)} style={{ fontFamily: MONO, fontSize: 7 }} fill={TOKENS.muted}>{String(hi)}</SvgText>
      <SvgText x={width + 8} y={r1(y(lo) + 2)} style={{ fontFamily: MONO, fontSize: 7 }} fill={TOKENS.muted}>{String(lo)}</SvgText>
    </Svg>
  );
}

// ============================================================ radial de pontos (cobertura)
export interface DotsProps {
  /** Dias com registro. */
  on: number;
  /** Dias do período. */
  total?: number;
  size?: number;
  color?: string;
}
/** Um ponto por dia do período em três anéis; os dias com registro em laranja e maiores. */
export function DotsRadial({ on, total = 91, size = 96, color = TOKENS.brand }: DotsProps) {
  const n = Math.max(1, Math.round(total));
  const have = Math.max(0, Math.min(n, Math.round(on)));
  const sel = new Set<number>();
  for (let k = 0; k < have; k++) sel.add(Math.floor((k * n) / Math.max(have, 1)));
  return (
    <Svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
      {Array.from({ length: n }, (_, i) => {
        const ring = i % 3;
        const a = (2 * Math.PI * i) / n;
        const rad = size / 2 - 4 - ring * 9;
        const on_ = sel.has(i);
        return <Circle key={i} cx={r1(size / 2 + rad * Math.cos(a))} cy={r1(size / 2 + rad * Math.sin(a))} r={on_ ? 2.1 : 1.3} fill={on_ ? color : TOKENS.dotOff} />;
      })}
    </Svg>
  );
}

// ============================================================ degraus (peso validado por registro)
export interface StepsProps {
  values: number[];
  labels: string[];
  width?: number;
  height?: number;
  lo?: number;
  hi?: number;
  color?: string;
}
/** Linha em degraus preta, valor em mono sobre cada degrau e o último ponto laranja. */
export function Steps({ values, labels, width = 230, height = 92, lo, hi, color = TOKENS.brand }: StepsProps) {
  if (values.length === 0) return null;
  const mn = lo ?? Math.min(...values) - 1;
  const mx = hi ?? Math.max(...values) + 1;
  const n = values.length;
  const X = (i: number) => (n === 1 ? width / 2 : 22 + (i * (width - 44)) / (n - 1));
  const Y = (v: number) => 10 + ((mx - v) / (mx - mn || 1)) * (height - 30);
  let d = `M${r1(X(0))},${r1(Y(values[0]!))}`;
  for (let i = 1; i < n; i++) d += ` H${r1(X(i))} V${r1(Y(values[i]!))}`;
  return (
    <Svg width={width} height={height} viewBox={`0 0 ${width} ${height}`}>
      {n > 1 ? <Path d={d} fill="none" stroke={TOKENS.inverse} strokeWidth={1.6} /> : null}
      <Circle cx={r1(X(n - 1))} cy={r1(Y(values[n - 1]!))} r={4} fill={color} />
      {values.map((v, i) => (
        <SvgText key={`v${i}`} x={r1(X(i))} y={r1(Math.min(Y(v), Y(values[i - 1] ?? v)) - 5)} textAnchor="middle" style={{ fontFamily: MONO, fontSize: 7.5 }} fill={TOKENS.inverse}>{fmtNumber(v, Number.isInteger(v) ? 0 : 1) ?? ""}</SvgText>
      ))}
      {labels.map((l, i) => (
        <SvgText key={`l${i}`} x={r1(X(i))} y={height - 4} textAnchor="middle" style={{ fontFamily: MONO, fontSize: 7 }} fill={TOKENS.muted}>{l}</SvgText>
      ))}
    </Svg>
  );
}

// ============================================================ linha de sinal (dentro do bloco laranja)
export interface SignalProps {
  values: number[];
  labels: string[];
  width?: number;
  height?: number;
  /** Cor do traço e dos rótulos: branco dentro do bloco laranja. */
  color?: string;
  labelColor?: string;
}
/** Traço fino em ziguezague entre os valores (visual de osciloscópio), determinístico. Padrão: branco. */
export function Signal({ values, labels, width = 300, height = 96, color = TOKENS.white, labelColor = TOKENS.white }: SignalProps) {
  if (values.length === 0) return null;
  const lo = Math.min(...values) - 1.5;
  const hi = Math.max(...values) + 1.5;
  const n = values.length;
  const X = (i: number) => (n === 1 ? width / 2 : 22 + (i * (width - 44)) / (n - 1));
  const Y = (v: number) => 14 + ((hi - v) / (hi - lo || 1)) * (height - 28);
  let seed = 4;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  const pts: string[] = [];
  for (let i = 0; i < n - 1; i++) {
    for (let k = 0; k < 8; k++) {
      const t = k / 8;
      const v = values[i]! + (values[i + 1]! - values[i]!) * t + (rnd() - 0.5) * 0.9 * ((k % 2) * 2 - 1);
      pts.push(`${r1(22 + (i + t) * ((width - 44) / (n - 1)))},${r1(Y(v))}`);
    }
  }
  pts.push(`${r1(X(n - 1))},${r1(Y(values[n - 1]!))}`);
  return (
    <Svg width={width} height={height} viewBox={`0 0 ${width} ${height}`}>
      {n > 1 ? <Polyline points={pts.join(" ")} fill="none" stroke={color} strokeWidth={1.1} /> : null}
      <Circle cx={r1(X(n - 1))} cy={r1(Y(values[n - 1]!))} r={3.5} fill={color} />
      {values.map((v, i) => (
        <SvgText key={i} x={r1(X(i))} y={r1(Y(v) - 7)} textAnchor="middle" style={{ fontFamily: MONO, fontSize: 8 }} fill={labelColor}>{labels[i] ?? ""}</SvgText>
      ))}
    </Svg>
  );
}

// ============================================================ barras de fase (qualidade, macros)
export interface PhasePart {
  label?: string;
  value: number;
  color: string;
}
/** Barras escalonadas lado a lado, largura proporcional ao valor. Partes com valor 0 não aparecem. */
export function Phases({ parts, width = 230, height = 34 }: { parts: PhasePart[]; width?: number; height?: number }) {
  const shown = parts.filter((p) => p.value > 0);
  const tot = shown.reduce((a, p) => a + p.value, 0);
  if (tot <= 0) return null;
  let x = 0;
  return (
    <Svg width={width} height={height} viewBox={`0 0 ${width} ${height}`}>
      {shown.map((p, i) => {
        const w = (p.value / tot) * width;
        const el = <Rect key={i} x={r1(x)} y={4 + i * 7} width={r1(Math.max(w - 2, 1))} height={Math.max(height - 8 - i * 7, 2)} fill={p.color} />;
        x += w;
        return el;
      })}
    </Svg>
  );
}

// ============================================================ curva de peso
export interface WeightCurveProps {
  points: ReadonlyArray<WeighingInput>;
  /** Meta em kg: linha preta tracejada com etiqueta. */
  goal?: number | null;
  width?: number;
  height?: number;
  color?: string;
  period?: { from?: string | null; to?: string | null };
}
const dayMs = (iso: string): number => Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)));

/** Largura de um rótulo "dd/mm" em mono 8 (≈ 24 pt) mais uma folga. */
const DATE_LABEL_W = 28;
/** Pula o rótulo que encostaria no anterior, mantendo sempre o primeiro e o último. */
export function spacedTicks(idx: number[], x: (i: number) => number, gap = DATE_LABEL_W): number[] {
  if (idx.length < 2) return idx;
  const last = idx[idx.length - 1]!;
  const kept = [idx[0]!];
  for (const i of idx.slice(1, -1)) if (x(i) - x(kept[kept.length - 1]!) >= gap && x(last) - x(i) >= gap) kept.push(i);
  if (x(last) !== x(kept[0]!)) kept.push(last);
  return kept;
}

/**
 * Curva de peso do guia: só as pesagens VALIDADAS entram no traço laranja; as inconsistentes aparecem como
 * × cinza fora do traço; a avaliação clínica é ponto preto; a meta é uma linha preta tracejada com etiqueta.
 * Duplicadas não são desenhadas. Grade quase invisível e eixos em mono cinza, sem legenda separada.
 */
export function WeightCurve({ points, goal = null, width = 515, height = 200, color = TOKENS.brand, period }: WeightCurveProps) {
  const v = validateWeighings(points, period);
  const drawn = v.items.filter((i) => i.status !== "duplicado");
  if (drawn.length === 0) return null;
  const padL = 34;
  const padR = 40;
  const padT = 16;
  const padB = 22;
  const x0 = padL;
  const x1 = width - padR;
  const y0 = padT;
  const y1 = height - padB;
  const times = drawn.map((p) => dayMs(p.date));
  const tMin = Math.min(...times);
  const tMax = Math.max(...times);
  const X = (t: number) => (tMax > tMin ? x0 + ((t - tMin) / (tMax - tMin)) * (x1 - x0) : (x0 + x1) / 2);

  const base = [...v.validated, ...v.clinical].map((p) => p.weight);
  if (goal != null && Number.isFinite(goal)) base.push(goal);
  const ref = base.length ? base : drawn.map((p) => p.weight);
  let lo = Math.floor(Math.min(...ref) - 1);
  let hi = Math.ceil(Math.max(...ref) + 1);
  if (hi - lo < 4) {
    lo -= 2;
    hi += 2;
  }
  const clampY = (y: number) => Math.max(y0, Math.min(y1, y));
  const Y = (w: number) => clampY(y1 - ((w - lo) / (hi - lo)) * (y1 - y0));
  const step = Math.max(1, Math.ceil((hi - lo) / 4));
  const yTicks: number[] = [];
  for (let t = Math.ceil(lo / step) * step; t <= hi; t += step) yTicks.push(t);
  const xIdx = drawn.length <= 4 ? drawn.map((_, i) => i) : [0, Math.round((drawn.length - 1) / 3), Math.round((2 * (drawn.length - 1)) / 3), drawn.length - 1];
  const xTicks = spacedTicks(Array.from(new Set(xIdx)), (i) => X(times[i]!));

  const line = v.validated.map((p) => `${r1(X(dayMs(p.date)))},${r1(Y(p.weight))}`).join(" ");
  const lastV = v.validated[v.validated.length - 1];
  const firstV = v.validated[0];
  const firstX = v.inconsistent[0];

  return (
    <Svg width={width} height={height} viewBox={`0 0 ${width} ${height}`}>
      {yTicks.map((t) => (
        <Line key={`g${t}`} x1={x0} x2={x1} y1={r1(Y(t))} y2={r1(Y(t))} stroke={TOKENS.grid} strokeWidth={0.8} />
      ))}
      {yTicks.map((t) => (
        <SvgText key={`y${t}`} x={x0 - 6} y={r1(Y(t) + 2.5)} textAnchor="end" style={{ fontFamily: MONO, fontSize: 8 }} fill={TOKENS.muted}>{String(t)}</SvgText>
      ))}
      {xTicks.map((i) => (
        <SvgText key={`x${i}`} x={r1(X(times[i]!))} y={height - 6} textAnchor="middle" style={{ fontFamily: MONO, fontSize: 8 }} fill={TOKENS.muted}>{fmtDayMonth(drawn[i]!.date) ?? ""}</SvgText>
      ))}
      {goal != null && Number.isFinite(goal) ? (
        <>
          <Line x1={x0} x2={x1} y1={r1(Y(goal))} y2={r1(Y(goal))} stroke={TOKENS.inverse} strokeWidth={1} strokeDasharray="4 3" />
          <SvgText x={x1 + 4} y={r1(Y(goal) + 2.5)} style={{ fontFamily: MONO, fontSize: 7.5 }} fill={TOKENS.inverse}>{`META ${fmtNumber(goal, Number.isInteger(goal) ? 0 : 1) ?? ""}`}</SvgText>
        </>
      ) : null}
      {v.validated.length > 1 ? <Polyline points={line} fill="none" stroke={color} strokeWidth={1.8} /> : null}
      {v.validated.map((p, i) => (
        <Circle key={`v${i}`} cx={r1(X(dayMs(p.date)))} cy={r1(Y(p.weight))} r={i === v.validated.length - 1 ? 3.6 : 2.4} fill={color} />
      ))}
      {v.inconsistent.map((p, i) => {
        const cx = r1(X(dayMs(p.date)));
        const cy = r1(Y(p.weight));
        return (
          <Line key={`a${i}`} x1={cx - 3} x2={cx + 3} y1={cy - 3} y2={cy + 3} stroke={TOKENS.muted} strokeWidth={1.2} />
        );
      })}
      {v.inconsistent.map((p, i) => {
        const cx = r1(X(dayMs(p.date)));
        const cy = r1(Y(p.weight));
        return <Line key={`b${i}`} x1={cx - 3} x2={cx + 3} y1={cy + 3} y2={cy - 3} stroke={TOKENS.muted} strokeWidth={1.2} />;
      })}
      {v.clinical.map((p, i) => (
        <Circle key={`c${i}`} cx={r1(X(dayMs(p.date)))} cy={r1(Y(p.weight))} r={3.2} fill={TOKENS.inverse} />
      ))}
      {firstV ? (
        <SvgText x={r1(X(dayMs(firstV.date)))} y={r1(Y(firstV.weight) - 7)} textAnchor="start" style={{ fontFamily: MONO, fontSize: 8 }} fill={TOKENS.inverse}>{fmtNumber(firstV.weight, 1) ?? ""}</SvgText>
      ) : null}
      {lastV && lastV !== firstV ? (
        <SvgText x={r1(X(dayMs(lastV.date)))} y={r1(Y(lastV.weight) - 7)} textAnchor="end" style={{ fontFamily: MONO, fontSize: 8 }} fill={TOKENS.inverse}>{fmtNumber(lastV.weight, 1) ?? ""}</SvgText>
      ) : null}
      {firstX ? (
        <SvgText x={r1(X(dayMs(firstX.date)) + 6)} y={r1(Y(firstX.weight) + 3)} style={{ fontFamily: MONO, fontSize: 7 }} fill={TOKENS.muted}>FORA DO TRAÇO</SvgText>
      ) : null}
    </Svg>
  );
}

// ============================================================ anel completo (VRI no herói do Relatório de Pontos)
/** Anel de 0 a 100 (círculo inteiro, início no topo) com o ponto no valor. O número vai por cima, no componente que o usa. */
export function Ring({ value, size = 110, stroke = 4, color = TOKENS.brand, track = TOKENS.darkTrack }: { value: number; size?: number; stroke?: number; color?: string; track?: string }) {
  const v = Math.max(0, Math.min(100, Number.isFinite(value) ? value : 0)) / 100;
  const r = size / 2 - stroke - 2;
  const c = size / 2;
  const pt = (a: number): [number, number] => [c + r * Math.sin(2 * Math.PI * a), c - r * Math.cos(2 * Math.PI * a)];
  const [xv, yv] = pt(v);
  const [x0, y0] = pt(0);
  const large = v > 0.5 ? 1 : 0;
  return (
    <Svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
      <Circle cx={c} cy={c} r={r} fill="none" stroke={track} strokeWidth={stroke} />
      {v >= 0.999 ? <Circle cx={c} cy={c} r={r} fill="none" stroke={color} strokeWidth={stroke} /> : v > 0 ? <Path d={`M${r1(x0)},${r1(y0)} A${r},${r} 0 ${large} 1 ${r1(xv)},${r1(yv)}`} fill="none" stroke={color} strokeWidth={stroke} /> : null}
      <Circle cx={r1(xv)} cy={r1(yv)} r={stroke + 0.5} fill={color} />
    </Svg>
  );
}
