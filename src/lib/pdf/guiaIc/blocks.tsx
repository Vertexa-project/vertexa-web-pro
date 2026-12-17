// Blocos do PDF do guia de IC (Quadro #3183): o vocabulário visual do "Coração em Equilíbrio" no padrão novo da Vertexa
// (Geist, cor da clínica, painéis cinza e preto; sem verde, vermelho nem azul). Só desenha; não decide conteúdo.
import { Circle, Image, Line, Path, Svg, View } from "@react-pdf/renderer";
import { createContext, useContext, type ReactNode } from "react";

import { Text } from "../pdfText";
import { useBrand } from "../primitives";
import { FONT, RADIUS, TOKENS } from "../theme";
import { ICONS } from "./icons";

export const BODY = 12.2;

/** Escala do texto da página (as páginas densas do guia, como vacinas e meu plano, usam menos que as de leitura). */
export const ZoomCtx = createContext(1);
export const useZoom = (): ((n: number) => number) => {
  const z = useContext(ZoomCtx);
  return (n) => Math.round(n * z * 10) / 10;
};
export const LH = 1.42;

/** Texto com **negrito** (peso 600). */
export function Rich({ text, style }: { text: string; style?: { fontSize?: number } & Record<string, unknown> }) {
  const z = useZoom();
  const parts = text.split(/(\*\*[^*]+\*\*)/g).filter((p) => p !== "");
  return (
    <Text style={{ fontFamily: FONT.body, lineHeight: LH, ...style, fontSize: z(style?.fontSize ?? BODY) }}>
      {parts.map((p, i) => (p.startsWith("**") ? <Text key={i} style={{ fontWeight: 600 }}>{p.slice(2, -2)}</Text> : p))}
    </Text>
  );
}

/** Título de página (Geist 300, 24 pt, sem negrito acima de 18 pt). */
export function Title({ children, size = 27, color = TOKENS.inverse, style }: { children: string; size?: number; color?: string; style?: object }) {
  const z = useZoom();
  const sz = z(size);
  return <Text style={{ fontFamily: FONT.display, fontWeight: 300, fontSize: sz, lineHeight: 1.08, letterSpacing: -sz * 0.03, color, marginBottom: 10, ...style }}>{children}</Text>;
}

export function Para({ children, style }: { children: string; style?: object }) {
  return <Rich text={children} style={{ marginBottom: 8, ...style }} />;
}

export function Icon({ name, size = 18, color = TOKENS.inverse }: { name: string; size?: number; color?: string }) {
  const nodes = ICONS[name] ?? [];
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      {nodes.map(([tag, a], i) => {
        const common = { stroke: color, strokeWidth: 1.7, fill: "none", strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
        if (tag === "path") return <Path key={i} {...common} d={String(a.d)} />;
        if (tag === "circle") return <Circle key={i} {...common} cx={Number(a.cx)} cy={Number(a.cy)} r={Number(a.r)} />;
        if (tag === "line") return <Line key={i} {...common} x1={Number(a.x1)} y1={Number(a.y1)} x2={Number(a.x2)} y2={Number(a.y2)} />;
        return null;
      })}
    </Svg>
  );
}

/** Ilustração da biblioteca, por id. `src` já vem resolvido (URL do app ou caminho de disco nos testes). */
export function Img({ src, w, h, radius = RADIUS.md, fit = "cover", style }: { src: string | null; w?: number | string; h: number; radius?: number; fit?: "cover" | "contain"; style?: object }) {
  if (!src) return <View style={{ height: h }} />;
  return <Image src={src} style={{ width: w ?? "100%", height: h, objectFit: fit, borderRadius: radius, ...style }} />;
}

export type Tone = "dark" | "soft" | "panel" | "black" | "line";

/** Caixa de destaque. dark = cor da clínica com texto branco; soft = cor da clínica clareada; panel = cinza; black = preto; line = só contorno. */
export function Box({ tone = "panel", children, style }: { tone?: Tone; children: ReactNode; style?: object }) {
  const brand = useBrand();
  const bg = tone === "dark" ? brand.brandBg : tone === "soft" ? brand.brandSoft : tone === "black" ? TOKENS.inverse : tone === "line" ? TOKENS.white : TOKENS.panel;
  const border = tone === "line" ? { borderWidth: 1, borderColor: TOKENS.inverse } : {};
  return <View style={{ backgroundColor: bg, borderRadius: RADIUS.md, paddingVertical: 11, paddingHorizontal: 14, ...border, ...style }}>{children}</View>;
}

export const onDark = (tone: Tone): boolean => tone === "dark" || tone === "black";
export const inkOf = (tone: Tone): string => (onDark(tone) ? TOKENS.white : TOKENS.inverse);

/** Marcador de lista: quadradinho na cor da clínica. */
export function Bullets({ items, size = BODY, gap = 5, color }: { items: string[]; size?: number; gap?: number; color?: string }) {
  const brand = useBrand();
  const z = useZoom();
  return (
    <View>
      {items.map((it, i) => (
        <View key={i} wrap={false} style={{ flexDirection: "row", marginTop: i === 0 ? 0 : gap }}>
          <View style={{ width: z(4.5), height: z(4.5), backgroundColor: brand.brand, marginRight: 8, marginTop: z(4.6) }} />
          <Rich text={it} style={{ flex: 1, fontSize: size, ...(color ? { color } : {}) }} />
        </View>
      ))}
    </View>
  );
}

/** Número em círculo (passos). */
export function Step({ n, children }: { n: number; children: ReactNode }) {
  const brand = useBrand();
  const z = useZoom();
  return (
    <View wrap={false} style={{ flexDirection: "row", alignItems: "center", marginBottom: 7 }}>
      <View style={{ width: z(22), height: z(22), borderRadius: z(11), backgroundColor: brand.brandBg, alignItems: "center", justifyContent: "center", marginRight: 9 }}>
        <Text style={{ fontFamily: FONT.mono, fontWeight: 500, fontSize: z(9.6), lineHeight: 1, color: TOKENS.white }}>{String(n)}</Text>
      </View>
      <View style={{ flex: 1 }}>{children}</View>
    </View>
  );
}

/** Ícone numa pastilha (cinza) com o rótulo embaixo. */
export function IconTile({ icon, label, w, tone = "panel", h }: { icon: string; label: string; w?: number | string; tone?: Tone; h?: number }) {
  const brand = useBrand();
  const z = useZoom();
  return (
    <Box tone={tone} style={{ width: w ?? "100%", height: h, alignItems: "center", paddingVertical: 14 }}>
      <Icon name={icon} size={z(24)} color={onDark(tone) ? TOKENS.white : brand.brandInk} />
      <Text style={{ fontFamily: FONT.body, fontWeight: 500, fontSize: z(11.5), marginTop: 7, textAlign: "center", color: inkOf(tone), lineHeight: 1.25 }}>{label}</Text>
    </Box>
  );
}

/** Linhas para escrever à mão (campo em branco). */
export function Ruled({ lines = 2, gap = 19 }: { lines?: number; gap?: number }) {
  return (
    <View>
      {Array.from({ length: lines }, (_, i) => (
        <View key={i} style={{ height: gap, borderBottomWidth: 0.8, borderBottomColor: TOKENS.inverse }} />
      ))}
    </View>
  );
}

/** Rótulo mono em caixa alta. */
export function Eyebrow({ children, color = TOKENS.muted }: { children: string; color?: string }) {
  const z = useZoom();
  return <Text style={{ fontFamily: FONT.mono, fontSize: z(8.9), letterSpacing: 0.7, textTransform: "uppercase", color }}>{children}</Text>;
}

/** Campo do plano individual dentro de uma página de conteúdo: rótulo + valor preenchido (confirmado ou não) ou linhas em branco. */
export function PlanField({ label, value, lines = 2 }: { label: string; value: string; lines?: number }) {
  const z = useZoom();
  return (
    <Box tone="line" style={{ paddingVertical: 10 }}>
      <Text style={{ fontFamily: FONT.body, fontWeight: 600, fontSize: z(11.3), marginBottom: 6 }}>{label}</Text>
      {value.trim() ? <Rich text={value.replace(/\*\*/g, "")} style={{ fontSize: 12.5 }} /> : <Ruled lines={lines} />}
    </Box>
  );
}

/** Pastilha grande do guia (ícone no alto, rótulo embaixo, alinhados à esquerda), como "Fique de olho". */
export function BigTile({ icon, label, h = 120 }: { icon: string; label: string; h?: number }) {
  const brand = useBrand();
  const z = useZoom();
  return (
    <Box tone="panel" style={{ height: h, justifyContent: "space-between", paddingVertical: 14, paddingHorizontal: 16 }}>
      <Icon name={icon} size={z(26)} color={brand.brandInk} />
      <Text style={{ fontFamily: FONT.body, fontWeight: 500, fontSize: z(12.5), lineHeight: 1.25 }}>{label}</Text>
    </Box>
  );
}
