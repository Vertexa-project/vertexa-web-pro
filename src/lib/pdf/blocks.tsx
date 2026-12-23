/**
 * Blocos compostos dos modelos do cliente (Quadro #3180, partes 2 a 4): herói em três variantes (laranja com número e linha de sinal,
 * claro com cartão, preto com anel), mono-rótulos, barras, painel branco com título e legenda de gráfico. Só compõe os
 * primitivos de ./primitives e os tokens de ./theme; nenhuma cor nova. Texto sempre pelo Text de ./pdfText.
 */
import type { ReactNode } from "react";
import { View, StyleSheet } from "@react-pdf/renderer";

import { Text } from "./pdfText";
import { present, isBlank } from "./dataRules";
import { Chip, Panel, useBrand } from "./primitives";
import { FONT, RADIUS, SP, TOKENS, TYPE } from "./theme";

const MONO_TRACK = TYPE.mono * 0.08;
const s = StyleSheet.create({
  mono: { fontFamily: FONT.mono, fontSize: TYPE.mono, letterSpacing: MONO_TRACK, textTransform: "uppercase", color: TOKENS.muted, lineHeight: 1.3 },
  heroMono: { fontFamily: FONT.mono, fontWeight: 500, fontSize: 7.8, letterSpacing: 7.8 * 0.08, textTransform: "uppercase", color: TOKENS.white },
  title: { fontFamily: FONT.body, fontWeight: 300, fontSize: TYPE.name, lineHeight: 1.05, letterSpacing: -TYPE.name * 0.03 },
  sub: { fontFamily: FONT.body, fontSize: 9.5, lineHeight: 1.45 },
  big: { fontFamily: FONT.body, fontWeight: 300, fontSize: TYPE.hero, lineHeight: 1, letterSpacing: -TYPE.hero * 0.05, color: TOKENS.white },
  bigUnit: { fontFamily: FONT.body, fontWeight: 300, fontSize: 20, letterSpacing: 0, color: TOKENS.white },
});

export interface HeroSpec {
  /** brand = bloco na cor da clínica (texto branco); plain = painel claro (planos); black = painel preto (pontos). */
  variant?: "brand" | "plain" | "black";
  /** Linha mono em caixa alta no topo (variante brand). */
  label?: string | null;
  /** Etiqueta branca arredondada acima do nome (plain e black). */
  chip?: string | null;
  /** Canto superior direito: "PESO ATUAL" + valor (brand). */
  corner?: { label: string; value: string; unit?: string } | null;
  title: string;
  subtitle?: string | null;
  /** Número herói (64 pt) com legenda, embaixo à esquerda (brand). */
  big?: { value: string; unit?: string; caption?: string | null } | null;
  /** Coluna da direita: linha de sinal (brand), cartão (plain) ou anel (black). */
  side?: ReactNode;
  /** Abaixo do subtítulo (pílulas de período e situação). */
  extras?: ReactNode;
  /** Cartão branco no canto superior direito do herói laranja (próximo marco). */
  card?: ReactNode;
}

/** Herói do documento: UM por documento, na página 1. Cada variante usa só as cores do tema; o texto sobre cor é branco. */
export function Hero({ variant = "brand", label, chip, corner, title, subtitle, big, side, extras, card }: HeroSpec) {
  const brand = useBrand();
  const bg = variant === "brand" ? brand.brandBg : variant === "black" ? TOKENS.inverse : TOKENS.panel;
  const onDark = variant !== "plain";
  const fg = onDark ? TOKENS.white : TOKENS.inverse;
  return (
    <View style={{ backgroundColor: bg, borderRadius: RADIUS.xl, paddingTop: 15, paddingBottom: 14, paddingHorizontal: 24, marginTop: SP.sm }} wrap={false}>
      {variant === "brand" && present(label) ? <Text style={[s.heroMono, { maxWidth: 330 }]}>{label}</Text> : null}
      {variant === "brand" && present(chip) ? (
        <View style={{ alignSelf: "flex-start", flexDirection: "row", alignItems: "center", backgroundColor: TOKENS.white, borderRadius: RADIUS.sm, paddingVertical: 3, paddingHorizontal: 7, marginBottom: SP.sm }}>
          <View style={{ width: 5, height: 5, borderRadius: 3, backgroundColor: brand.brand, marginRight: 5 }} />
          <Text style={{ fontFamily: FONT.body, fontWeight: 500, fontSize: 7.4, lineHeight: 1.3, color: TOKENS.inverse }}>{chip}</Text>
        </View>
      ) : null}
      {variant === "brand" && card ? <View style={{ position: "absolute", top: 15, right: 24 }}>{card}</View> : null}
      {variant === "brand" && corner ? (
        <View style={{ position: "absolute", top: 16, right: 24, alignItems: "flex-end" }}>
          <Text style={s.heroMono}>{corner.label}</Text>
          <Text style={{ fontFamily: FONT.body, fontWeight: 300, fontSize: 22, lineHeight: 1.1, color: TOKENS.white, marginTop: 2 }}>
            {corner.value}
            {present(corner.unit) ? <Text style={{ lineHeight: 1.3, fontSize: 10, color: TOKENS.white }}>{` ${corner.unit}`}</Text> : null}
          </Text>
        </View>
      ) : null}
      {variant === "brand" ? (
        <View>
          <Text style={[s.title, { color: fg, marginTop: 4, maxWidth: card ? 290 : 480 }]}>{title}</Text>
          {present(subtitle) ? <Text style={[s.sub, { color: fg, fontWeight: 500, marginTop: 6, maxWidth: card ? 250 : 340 }]}>{subtitle}</Text> : null}
          {extras ? <View style={{ marginTop: SP.lg }}>{extras}</View> : null}
          {(big && !isBlank(big.value)) || side ? (
            <View style={{ flexDirection: "row", alignItems: "flex-end", marginTop: SP.md }}>
              <View style={{ flex: 1, paddingRight: SP.lg }}>
                {big && !isBlank(big.value) ? (
                  <View>
                    <Text style={s.big}>
                      {big.value}
                      {present(big.unit) ? <Text style={s.bigUnit}>{` ${big.unit}`}</Text> : null}
                    </Text>
                    {present(big.caption) ? <Text style={[s.sub, { color: TOKENS.white, fontWeight: 500, fontSize: 8.6, marginTop: 13, maxWidth: 250 }]}>{big.caption}</Text> : null}
                  </View>
                ) : null}
              </View>
              {side ? <View style={{ alignItems: "flex-end" }}>{side}</View> : null}
            </View>
          ) : null}
        </View>
      ) : (
        <View style={{ flexDirection: "row", alignItems: "center" }}>
          <View style={{ flex: 1.15, paddingRight: SP.lg }}>
            {present(chip) ? (
              <View style={{ alignSelf: "flex-start", flexDirection: "row", alignItems: "center", backgroundColor: onDark ? TOKENS.darkChip : TOKENS.white, borderRadius: RADIUS.sm, paddingVertical: 3, paddingHorizontal: 7, marginBottom: SP.md }}>
                <View style={{ width: 5, height: 5, borderRadius: 3, backgroundColor: brand.brand, marginRight: 5 }} />
                <Text style={{ fontFamily: FONT.body, fontWeight: 500, lineHeight: 1.3, fontSize: 7.4, color: fg }}>{chip}</Text>
              </View>
            ) : null}
            <Text style={[s.title, { color: fg }]}>{title}</Text>
            {present(subtitle) ? <Text style={[s.sub, { color: fg, marginTop: 7 }]}>{subtitle}</Text> : null}
            {extras ? <View style={{ marginTop: SP.lg }}>{extras}</View> : null}
          </View>
          {side ? <View style={{ flex: 1, alignItems: "center" }}>{side}</View> : null}
        </View>
      )}
    </View>
  );
}

/** Texto mono em caixa alta (rótulos de painel, tabela e seção). */
export function MonoLabel({ children, color, style }: { children: ReactNode; color?: string; style?: object }) {
  return <Text style={[s.mono, color ? { color } : {}, (style ?? {}) as never]}>{children}</Text>;
}

/** Barra horizontal de 0 a 100 (trilho cinza, preenchimento na cor da clínica ou preto). */
export function Meter({ pct, height = 4, black = false, track = TOKENS.track }: { pct: number; height?: number; black?: boolean; track?: string }) {
  const brand = useBrand();
  const w = Math.max(0, Math.min(100, Number.isFinite(pct) ? pct : 0));
  return (
    <View style={{ height, backgroundColor: track, borderRadius: height / 2, overflow: "hidden" }}>
      <View style={{ width: `${w}%`, height, backgroundColor: black ? TOKENS.inverse : brand.brand }} />
    </View>
  );
}

/** Barra empilhada: uma parte preta e uma na cor da clínica, com rótulos embaixo (composição corporal). */
export function StackedBar({ left, right, leftLabel, rightLabel, height = 8 }: { left: number; right: number; leftLabel: string; rightLabel: string; height?: number }) {
  const brand = useBrand();
  const tot = left + right;
  if (!(tot > 0)) return null;
  return (
    <View>
      <View style={{ flexDirection: "row", height }}>
        <View style={{ flex: right, backgroundColor: brand.brand }} />
        <View style={{ flex: left, backgroundColor: TOKENS.inverse }} />
      </View>
      <View style={{ flexDirection: "row", justifyContent: "space-between", marginTop: 4 }}>
        <Text style={{ lineHeight: 1.3, fontSize: 7.4, color: TOKENS.muted }}>{rightLabel}</Text>
        <Text style={{ lineHeight: 1.3, fontSize: 7.4, color: TOKENS.muted }}>{leftLabel}</Text>
      </View>
    </View>
  );
}

/** Painel branco com título e, opcionalmente, legenda à direita (tabelas e curvas). */
export function WhitePanel({ title, right, children }: { title?: string | null; right?: ReactNode; children?: ReactNode }) {
  return (
    <View style={{ backgroundColor: TOKENS.white, borderRadius: RADIUS.md, borderWidth: 1, borderColor: TOKENS.line, paddingVertical: 11, paddingHorizontal: 14 }}>
      {present(title) || right ? (
        <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: SP.md }}>
          <Text style={{ lineHeight: 1.3, fontSize: TYPE.panelTitle, fontFamily: FONT.body }}>{title ?? ""}</Text>
          {right ?? null}
        </View>
      ) : null}
      {children}
    </View>
  );
}

/** Legenda de curva de peso: validado (cor da clínica), inconsistente (×) e avaliação clínica (preto). Só o que existe. */
export function CurveLegend({ validated = true, inconsistent, clinical }: { validated?: boolean; inconsistent?: boolean; clinical?: boolean }) {
  const brand = useBrand();
  return (
    <View style={{ flexDirection: "row", alignItems: "center" }}>
      {validated ? <Chip label="Registro validado" color={brand.brandInk} tint={brand.brandSoft} dotColor={brand.brand} /> : null}
      {inconsistent ? <View style={{ marginLeft: 4 }}><Chip label="× Inconsistente" color={TOKENS.muted} tint={TOKENS.panel} /></View> : null}
      {clinical ? <View style={{ marginLeft: 4 }}><Chip label="Avaliação clínica" tone="black" dotColor={TOKENS.white} /></View> : null}
    </View>
  );
}

/** Painel cinza com rótulo mono no topo (índice, qualidade, "origem dos dados"). */
export function LabeledPanel({ label, tone = "gray", children }: { label: string; tone?: "gray" | "black" | "white"; children?: ReactNode }) {
  return (
    <Panel tone={tone}>
      <MonoLabel color={tone === "black" ? TOKENS.white : undefined}>{label}</MonoLabel>
      <View style={{ marginTop: SP.md }}>{children}</View>
    </Panel>
  );
}

/** Nota de revisão interna: avisos de dado do problemas.csv (meta sem sentido, método ausente, VRI incoerente...). Some quando não há aviso. */
export function ReviewNote({ items }: { items: ReadonlyArray<string | null | undefined> }) {
  const brand = useBrand();
  const list = items.filter((x): x is string => present(x));
  if (list.length === 0) return null;
  return (
    <View style={{ backgroundColor: brand.brandSoft, borderRadius: RADIUS.md, paddingVertical: 10, paddingHorizontal: 12 }} wrap={false}>
      <Text style={{ fontFamily: FONT.body, fontWeight: 600, fontSize: 8.4, lineHeight: 1.3, color: brand.brandInk }}>Para revisar antes de enviar ao paciente</Text>
      {list.map((x, i) => (
        <Text key={i} style={{ fontSize: 8.4, lineHeight: 1.4, marginTop: 3 }}>{`· ${x}`}</Text>
      ))}
    </View>
  );
}

// ============================================================ ícones pequenos (traço próprio, sem emoji)
import { Svg, Path, Circle as SvgCircle } from "@react-pdf/renderer";
/** Bolinha preta com check branco (ponto forte). */
export function CheckDot({ size = 14 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 14 14">
      <SvgCircle cx={7} cy={7} r={7} fill={TOKENS.inverse} />
      <Path d="M4 7.2 L6.2 9.4 L10 5" fill="none" stroke={TOKENS.white} strokeWidth={1.4} />
    </Svg>
  );
}
/** Bolinha na cor da clínica com seta para cima e à direita (próximo passo). */
export function ArrowDot({ size = 14 }: { size?: number }) {
  const brand = useBrand();
  return (
    <Svg width={size} height={size} viewBox="0 0 14 14">
      <SvgCircle cx={7} cy={7} r={7} fill={brand.brandBg} />
      <Path d="M4.6 9.4 L9.4 4.6 M5.6 4.6 H9.4 V8.4" fill="none" stroke={TOKENS.white} strokeWidth={1.3} />
    </Svg>
  );
}
