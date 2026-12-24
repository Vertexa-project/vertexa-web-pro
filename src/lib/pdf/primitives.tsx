/**
 * Primitivos dos PDFs VERTEXA (@react-pdf/renderer): a CASCA visual do guia de redesign (Quadro #3180).
 * Tokens em ./theme, gráficos em ./charts (reexportados daqui), regras de dado em ./dataRules.
 *
 * ============================================================ API
 * CASCA
 *   PageShell {paper?: "canvas"|"white", orientation?, brand?, header: DocHeaderMeta, footer: DocFooterMeta, children}
 *       Uma <Page> A4 (margem 13 mm, topo 12 mm), com Header e Footer repetidos em todas as páginas.
 *       paper "canvas" (#ECECEA) nos documentos do paciente, "white" nos clínicos. Provê a cor da clínica
 *       aos filhos (useBrand()). Não leva o herói: ele é conteúdo da página 1.
 *   Header     {clinicName, specialty?, logoUri?, code, typeLabel, dateLabel}   (usado pelo PageShell)
 *       quadrado 26px com iniciais ou logo + nome + especialidade em mono; direita: código mono, tipo
 *       (chip branco) e data (chip na cor da clínica).
 *   Footer     {professional?, registry?, emittedAt, clinicName?, paper?}      (usado pelo PageShell)
 *       esquerda: profissional · CRM/RQE · emissão · Confidencial (LGPD); direita: "via" + wordmark
 *       VERTEXA oficial (imagem) + paginação "01 / 06".
 *   HeroBlock  {label?, title, subtitle?, right?, children?}   painel na cor da clínica, raio 8, todo texto branco;
 *       UM por documento, na página 1. Nome 30pt peso 300; `right` e `children` para o número herói (HeroNumber)
 *       e para a linha de sinal (<Signal/>).
 *   HeroNumber {value, unit?, caption?}   número 64pt peso 300 branco, unidade menor.
 *   MetaStrip  {items: {label, value}[], paper?}   faixa de 4 colunas com linha de 1px; campo vazio some.
 *   Section    {index?, title, desc?}   índice mono ("02 · PESO") + título 21pt peso 300 + descrição à direita.
 *   Mosaic     {cols?, children}   grade de 2 a 4 colunas com vão de 3px; filhos <Panel span?>; linhas não quebram.
 *   Panel      {tone?: "gray"|"hero"|"black"|"white", span?, title?, label?, children}   painel raio 4, sem sombra.
 *       "hero" = laranja com texto branco (no máximo um por página); "black" = índice, qualidade, recado;
 *       "white" = tabelas e curva. title (11pt) e label (rótulo 8,4pt cinza) são opcionais.
 *   BigNumber  {value, unit?, size?, onDark?}   número de painel 26 a 30pt peso 300 e unidade menor e cinza.
 *   Chip {label, tone?: "light"|"black"|"brand"|"white"}   mono 7,4pt, raio 3 (letra do treino, código, tipo, data).
 *       Também aceita a forma antiga {label, color, tint, dotColor}.
 *   Pill {label, tone?}   metadado ou período, raio 4.   Tag {label, tone?: "gray"|"brand"|"black"}   status mono
 *       (validado = gray, inconsistente = brand).   Note {children}   limitação do dado, uma por página.
 *   Table {columns, rows}   cabeçalho mono caixa alta, linhas de 1px; célula vazia fica em branco.
 *       Uma linha com {_muted: true} sai em cinza (pesagem inconsistente).
 *   Signature  {name, registry?, specialty?, code, signedAt?, notice?}   documentos clínicos: linha + nome + CRM/RQE
 *       à esquerda e painel preto com o código do documento à direita.
 * GRÁFICOS (SVG do react-pdf; ./charts)
 *   Arc {value 0-100}, Ruler {value, lo, hi}, DotsRadial {on, total}, Steps {values, labels}, Signal {values, labels},
 *   Phases {parts}, WeightCurve {points, goal?}  (validados no traço laranja; inconsistentes como × cinza fora do traço;
 *   avaliação clínica em ponto preto; meta preta tracejada).
 *
 * COMPATIBILIDADE (nomes antigos, já no visual novo, para os documentos ainda não redesenhados)
 *   ReportShell {eyebrow, patientName, subtitle?, identity, clinicName, emittedAt, footerLabel?, brand?, children}
 *       = PageShell + Header + HeroBlock (nome do paciente) + MetaStrip(identity). Aceita extras opcionais:
 *       paper, professional, registry, specialty, code, orientation, hero (false esconde o bloco laranja).
 *   SectionTitle {title, hint?}   -> Section.      KpiRow {items}   -> Mosaic de painéis cinza.
 *   DataTable {columns, rows}     -> Table.        DeltaBadge, VriBadge, PhotoPair, EmptyState, Document, Chip.
 *
 * REGRAS: nada de "—", "undefined" ou campo vazio (use isBlank/present de ./dataRules); sem negrito acima de 18px;
 * texto pequeno sobre laranja com no mínimo 9,5pt e peso 500; só as cores de ./theme.
 */
import { Children, createContext, isValidElement, useContext, type ReactElement, type ReactNode } from "react";
import { Document, Page, View, Image, StyleSheet, Svg, Path } from "@react-pdf/renderer";

import { Text } from "./pdfText";

import { VERTEXA_WORDMARK_ON_CANVAS, VERTEXA_WORDMARK_ON_WHITE } from "@/assets/vertexaWordmark";
import { vriLevelShortLabel } from "@/lib/domain/vri";
import { docCode, fmtDelta, fmtPage, initialsOf, isBlank, joinPresent, present, vriDisplay, type Coverage } from "./dataRules";
import { brandTokens, FONT, GAP, PAGE, RADIUS, SP, TOKENS, TYPE, vriColor, type BrandTokens } from "./theme";

export * from "./charts";
export { Document };

// ============================================================ MARCA (white-label)
const BrandCtx = createContext<BrandTokens>(brandTokens(null));
/** Cores da clínica (brand, brandInk, brandSoft) dentro de um PageShell. */
export const useBrand = (): BrandTokens => useContext(BrandCtx);

/** Identidade da clínica no cabeçalho: logo (data URI PNG/JPG) e cor da clínica. */
export interface ReportBrand {
  logoUri: string | null;
  color: string | null;
  /** Nome da clínica para o cabeçalho dos PDFs sem contexto de paciente (estoque, fechamento, extrato). */
  clinicName?: string | null;
}

// ============================================================ ESTILOS
const MONO_TRACK = TYPE.mono * 0.08;
const s = StyleSheet.create({
  body: { lineHeight: 1.5 },
  pageCanvas: { backgroundColor: TOKENS.canvas },
  pageWhite: { backgroundColor: TOKENS.white },
  page: {
    color: TOKENS.inverse,
    fontFamily: FONT.body,
    fontWeight: 400,
    fontSize: TYPE.body,
    paddingHorizontal: PAGE.padX,
    paddingTop: PAGE.padTop,
    paddingBottom: PAGE.padBottom,
  },
  mono: { fontFamily: FONT.mono, fontSize: TYPE.mono, letterSpacing: MONO_TRACK, textTransform: "uppercase", color: TOKENS.muted },

  // ---- cabeçalho ----
  hd: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: SP.lg },
  hdLeft: { flexDirection: "row", alignItems: "center", flex: 1, paddingRight: SP.lg },
  square: { width: 19.5, height: 19.5, borderRadius: RADIUS.md, alignItems: "center", justifyContent: "center", marginRight: SP.md },
  squareText: { fontFamily: FONT.body, fontWeight: 600, fontSize: 8, color: TOKENS.white },
  hdName: { fontFamily: FONT.body, fontWeight: 600, fontSize: 10, lineHeight: 1.15 },
  hdRight: { flexDirection: "row", alignItems: "center" },

  // ---- rodapé ----
  ft: { position: "absolute", left: PAGE.padX, right: PAGE.padX, bottom: PAGE.footerBottom, flexDirection: "row", justifyContent: "space-between", alignItems: "center", borderTopWidth: 1, paddingTop: 6 },
  ftLeft: { flex: 1, paddingRight: SP.lg, fontSize: 7.2, color: TOKENS.muted, lineHeight: 1.35 },
  ftRight: { flexDirection: "row", alignItems: "center" },
  ftVia: { fontSize: 7.2, color: TOKENS.muted, marginRight: 5 },
  ftWord: { height: 9, width: 9 * (1544 / 239), objectFit: "contain" },
  ftPage: { position: "absolute", right: PAGE.padX, bottom: PAGE.footerBottom, width: 44, textAlign: "right", fontFamily: FONT.mono, fontSize: 7.2, color: TOKENS.muted, letterSpacing: MONO_TRACK },

  // ---- herói ----
  hero: { borderRadius: RADIUS.xl, paddingTop: 20, paddingBottom: 18, paddingHorizontal: 24, marginTop: SP.md },
  heroLabel: { fontFamily: FONT.mono, fontWeight: 500, fontSize: 7.8, letterSpacing: 7.8 * 0.08, textTransform: "uppercase", color: TOKENS.white },
  heroTitle: { fontFamily: FONT.body, fontWeight: 300, fontSize: TYPE.name, lineHeight: 1.05, letterSpacing: -TYPE.name * 0.03, color: TOKENS.white, marginTop: 8 },
  heroSub: { fontFamily: FONT.body, fontWeight: 500, fontSize: 9.5, lineHeight: 1.45, color: TOKENS.white, marginTop: 7 },
  heroBig: { fontFamily: FONT.body, fontWeight: 300, fontSize: TYPE.hero, lineHeight: 1, letterSpacing: -TYPE.hero * 0.05, color: TOKENS.white },
  heroUnit: { fontFamily: FONT.body, fontWeight: 300, fontSize: 20, color: TOKENS.white },

  // ---- faixa de metadados ----
  metaRow: { flexDirection: "row" },
  metaCell: { width: "25%", paddingTop: 6, paddingBottom: 6, paddingLeft: 12, borderLeftWidth: 1 },
  metaLabel: { fontFamily: FONT.mono, fontSize: TYPE.mono, letterSpacing: MONO_TRACK, textTransform: "uppercase", color: TOKENS.muted },
  metaValue: { fontFamily: FONT.body, fontWeight: 500, fontSize: 10, marginTop: 3, lineHeight: 1.3 },

  // ---- seção ----
  sec: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-end", marginTop: 20, marginBottom: 11 },
  secIx: { fontFamily: FONT.mono, fontSize: 8, letterSpacing: 8 * 0.06, textTransform: "uppercase", marginBottom: 4 },
  secTitle: { fontFamily: FONT.body, fontWeight: 300, fontSize: TYPE.section, lineHeight: 1.05, letterSpacing: -TYPE.section * 0.03 },
  secDesc: { fontSize: 8.6, color: TOKENS.muted, textAlign: "right", maxWidth: 205, lineHeight: 1.45 },

  // ---- painéis ----
  mosaicRow: { flexDirection: "row" },
  panel: { borderRadius: RADIUS.md, paddingVertical: 12, paddingHorizontal: 14, flexDirection: "column", flexGrow: 1 },
  panelTitle: { fontFamily: FONT.body, fontSize: TYPE.panelTitle, lineHeight: 1.2 },
  panelLabel: { fontFamily: FONT.body, lineHeight: 1.3 },
  bigRow: { flexDirection: "row", alignItems: "flex-end" },
  big: { fontFamily: FONT.body, fontWeight: 300, fontSize: TYPE.panelNumber, lineHeight: 1.05, letterSpacing: -TYPE.panelNumber * 0.04 },
  bigUnit: { fontFamily: FONT.body, fontWeight: 400, fontSize: 10, marginLeft: 3, marginBottom: 2 },

  // ---- chips, pills, tags, nota ----
  chip: { alignSelf: "flex-start", borderRadius: RADIUS.sm, paddingVertical: 2.5, paddingHorizontal: 7, flexDirection: "row", alignItems: "center" },
  chipText: { fontFamily: FONT.mono, fontWeight: 500, fontSize: 7.4, letterSpacing: 7.4 * 0.04, lineHeight: 1.15 },
  pill: { alignSelf: "flex-start", borderRadius: RADIUS.md, paddingVertical: 3.5, paddingHorizontal: 10, borderWidth: 1 },
  pillText: { fontFamily: FONT.body, fontSize: 8.2, lineHeight: 1.2 },
  tag: { alignSelf: "flex-start", borderRadius: RADIUS.sm, paddingVertical: 2, paddingHorizontal: 7 },
  tagText: { fontFamily: FONT.mono, fontSize: 6.8, letterSpacing: 6.8 * 0.05, textTransform: "uppercase", lineHeight: 1.15 },
  note: { borderRadius: RADIUS.md, paddingVertical: 10, paddingHorizontal: 12, fontSize: 8.4, lineHeight: 1.45 },

  // ---- tabela ----
  thRow: { flexDirection: "row", borderBottomWidth: 1 },
  th: { fontFamily: FONT.mono, fontSize: 7, letterSpacing: 7 * 0.08, textTransform: "uppercase", color: TOKENS.muted, lineHeight: 1.25 },
  tr: { flexDirection: "row", alignItems: "center", borderBottomWidth: 1 },
  td: { fontSize: 8.6, lineHeight: 1.3 },

  // ---- assinatura ----
  sign: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-end", marginTop: 34 },
  signLeft: { width: 245 },
  signLine: { borderTopWidth: 0.8, borderTopColor: TOKENS.inverse, marginBottom: 4 },
  signName: { fontFamily: FONT.body, fontWeight: 500, fontSize: 10.5 },
  signReg: { fontFamily: FONT.mono, fontSize: TYPE.mono, letterSpacing: MONO_TRACK, textTransform: "uppercase", color: TOKENS.muted, marginTop: 2 },
  signCode: { borderRadius: RADIUS.md, backgroundColor: TOKENS.inverse, paddingVertical: 10, paddingHorizontal: 14, width: 250 },
  signCodeText: { fontFamily: FONT.mono, fontWeight: 500, fontSize: 10, letterSpacing: 10 * 0.06, color: TOKENS.white },
  signCodeSub: { fontFamily: FONT.mono, fontSize: 6.6, letterSpacing: 6.6 * 0.06, textTransform: "uppercase", color: TOKENS.white, lineHeight: 1.3 },
});

// ============================================================ CASCA
export interface DocHeaderMeta {
  clinicName: string;
  specialty?: string | null;
  logoUri?: string | null;
  /** VTX-xxxxxxxx */
  code: string;
  /** Tipo do documento (chip claro: branco no canvas, cinza do painel no papel branco). */
  typeLabel: string;
  /** Data (chip na cor da clínica). */
  dateLabel: string;
}
export interface DocFooterMeta {
  professional?: string | null;
  /** "CRM-SP 272043 · RQE 6211" (só o que houver). */
  registry?: string | null;
  emittedAt: string;
  clinicName?: string | null;
}

export function Chip(props: { label: string; tone?: "light" | "black" | "brand" | "white"; color?: string; tint?: string; dotColor?: string }) {
  const brand = useBrand();
  if (isBlank(props.label)) return null;
  // forma antiga: color (texto) e tint (fundo)
  const bg = props.tint ?? (props.tone === "black" ? TOKENS.inverse : props.tone === "brand" ? brand.brandBg : props.tone === "white" ? TOKENS.white : TOKENS.panel);
  const fg = props.color ?? (props.tone === "black" || props.tone === "brand" ? TOKENS.white : TOKENS.inverse);
  return (
    <View style={[s.chip, { backgroundColor: bg }]}>
      {props.dotColor ? <View style={{ width: 5, height: 5, borderRadius: 3, backgroundColor: props.dotColor, marginRight: 5 }} /> : null}
      <Text style={[s.chipText, { color: fg }]}>{props.label}</Text>
    </View>
  );
}

export function Header({ clinicName, specialty, logoUri, code, typeLabel, dateLabel, paper = "canvas" }: DocHeaderMeta & { paper?: "canvas" | "white" }) {
  const brand = useBrand();
  return (
    <View fixed style={s.hd}>
      <View style={s.hdLeft}>
        {/* Quadro #3428 C12: logo maior; só a altura fixa, para logo deitada não encolher. */}
        {logoUri ? (
          <Image src={logoUri} style={{ height: 30, maxWidth: 96, objectFit: "contain", marginRight: SP.md }} />
        ) : (
          <View style={[s.square, { backgroundColor: brand.brandBg }]}>
            <Text style={s.squareText}>{initialsOf(clinicName)}</Text>
          </View>
        )}
        <View style={{ flex: 1 }}>
          <Text style={s.hdName}>{clinicName}</Text>
          {present(specialty) ? <Text style={s.mono}>{specialty}</Text> : null}
        </View>
      </View>
      <View style={s.hdRight}>
        <Text style={[s.mono, { marginRight: 8 }]}>{code}</Text>
        {/* Papel branco: chip claro (cinza do painel); no canvas o chip branco aparece sobre o fundo. Em ambos a data vai na cor da clínica. */}
        <Chip label={typeLabel} tone={paper === "white" ? "light" : "white"} />
        <View style={{ width: 4 }} />
        <Chip label={dateLabel} tone="brand" />
      </View>
    </View>
  );
}

export function Footer({ professional, registry, emittedAt, clinicName, paper = "canvas" }: DocFooterMeta & { paper?: "canvas" | "white" }) {
  const left = joinPresent([professional ?? clinicName, registry, `Emitido em ${emittedAt}`, "Confidencial (LGPD)"]);
  return (
    <View fixed style={[s.ft, { borderTopColor: paper === "canvas" ? TOKENS.canvasLine : TOKENS.line }]}>
      <Text style={s.ftLeft}>{left}</Text>
      <View style={s.ftRight}>
        <Text style={s.ftVia}>via</Text>
        <Image src={paper === "canvas" ? VERTEXA_WORDMARK_ON_CANVAS : VERTEXA_WORDMARK_ON_WHITE} style={s.ftWord} />
        <View style={{ width: 44 }} />
      </View>
    </View>
  );
}

/** Paginação "01 / 06": Text fixo e absoluto direto na Page (o único formato estável do react-pdf com `render`). */
function PageNumber() {
  return <Text fixed style={s.ftPage} render={({ pageNumber, totalPages }) => fmtPage(pageNumber, totalPages)} />;
}

export interface PageShellProps {
  paper?: "canvas" | "white";
  orientation?: "portrait" | "landscape";
  brand?: ReportBrand | null;
  header: DocHeaderMeta;
  footer: DocFooterMeta;
  children?: ReactNode;
}
/** Uma <Page> A4 com Header e Footer repetidos. Fundo canvas (paciente) ou branco (clínicos). */
export function PageShell({ paper = "canvas", orientation = "portrait", brand, header, footer, children }: PageShellProps) {
  return (
    <Page size="A4" orientation={orientation} style={[s.page, paper === "canvas" ? s.pageCanvas : s.pageWhite]}>
      <BrandCtx.Provider value={brandTokens(brand?.color)}>
        <Header {...header} paper={paper} logoUri={header.logoUri ?? brand?.logoUri ?? null} />
        <View style={s.body}>{children}</View>
        <Footer {...footer} paper={paper} />
        <PageNumber />
      </BrandCtx.Provider>
    </Page>
  );
}

// ============================================================ HERÓI E FAIXA
export function HeroBlock({ label, title, subtitle, right, children }: { label?: string; title: string; subtitle?: string | null; right?: ReactNode; children?: ReactNode }) {
  const brand = useBrand();
  return (
    <View style={[s.hero, { backgroundColor: brand.brandBg }]}>
      <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start" }}>
        <View style={{ flex: 1, paddingRight: SP.lg }}>
          {present(label) ? <Text style={s.heroLabel}>{label}</Text> : null}
          <Text style={s.heroTitle}>{title}</Text>
          {present(subtitle) ? <Text style={s.heroSub}>{subtitle}</Text> : null}
        </View>
        {right ?? null}
      </View>
      {children ? <View style={{ marginTop: SP.lg }}>{children}</View> : null}
    </View>
  );
}

export function HeroNumber({ value, unit, caption }: { value: string; unit?: string; caption?: string | null }) {
  if (isBlank(value)) return null;
  return (
    <View style={{ alignItems: "flex-end" }}>
      <Text style={s.heroBig}>
        {value}
        {present(unit) ? <Text style={s.heroUnit}>{` ${unit}`}</Text> : null}
      </Text>
      {present(caption) ? <Text style={[s.heroSub, { marginTop: 4 }]}>{caption}</Text> : null}
    </View>
  );
}

export interface IdentityField {
  label: string;
  value: string;
}
/** Faixa de 4 colunas com linha de 1px. Campos vazios somem. */
export function MetaStrip({ items, paper = "canvas" }: { items: IdentityField[]; paper?: "canvas" | "white" }) {
  const rule = paper === "canvas" ? TOKENS.canvasLine : TOKENS.line;
  const shown = items.filter((i) => present(i.value));
  if (shown.length === 0) return null;
  const rows: IdentityField[][] = [];
  for (let i = 0; i < shown.length; i += 4) rows.push(shown.slice(i, i + 4));
  return (
    <View style={{ marginTop: 10, borderTopWidth: 1, borderTopColor: rule, borderBottomWidth: 1, borderBottomColor: rule }}>
      {rows.map((row, ri) => (
        <View key={ri} style={[s.metaRow, ri > 0 ? { borderTopWidth: 1, borderTopColor: rule } : {}]} wrap={false}>
          {row.map((f, i) => (
            <View key={i} style={[s.metaCell, i === 0 ? { paddingLeft: 0, borderLeftWidth: 0 } : { borderLeftColor: rule }]}>
              <Text style={s.metaLabel}>{f.label}</Text>
              <Text style={s.metaValue}>{f.value}</Text>
            </View>
          ))}
        </View>
      ))}
    </View>
  );
}

// ============================================================ SEÇÃO
export function Section({ index, title, desc }: { index?: string | null; title: string; desc?: string | null }) {
  const brand = useBrand();
  return (
    <View style={s.sec} wrap={false} minPresenceAhead={70}>
      <View style={{ flex: 1 }}>
        {present(index) ? <Text style={[s.secIx, { color: brand.brandInk }]}>{index}</Text> : null}
        <Text style={s.secTitle}>{title}</Text>
      </View>
      {present(desc) ? <Text style={s.secDesc}>{desc}</Text> : null}
    </View>
  );
}

// ============================================================ PAINÉIS
export type PanelTone = "gray" | "hero" | "black" | "white";
export interface PanelProps {
  tone?: PanelTone;
  /** Quantas colunas o painel ocupa no Mosaic. */
  span?: number;
  title?: string | null;
  label?: string | null;
  children?: ReactNode;
}

export function Panel({ tone = "gray", title, label, children }: PanelProps) {
  const brand = useBrand();
  const dark = tone === "hero" || tone === "black";
  const onBrand = tone === "hero";
  const bg = tone === "hero" ? brand.brandBg : tone === "black" ? TOKENS.inverse : tone === "white" ? TOKENS.white : TOKENS.panel;
  return (
    <View style={[s.panel, { backgroundColor: bg }, tone === "white" ? { borderWidth: 1, borderColor: TOKENS.line } : {}]}>
      {present(title) ? <Text style={[s.panelTitle, { color: dark ? TOKENS.white : TOKENS.inverse, fontWeight: onBrand ? 600 : 400 }]}>{title}</Text> : null}
      {present(label) ? <Text style={[s.panelLabel, { color: dark ? TOKENS.white : TOKENS.muted, fontWeight: onBrand ? 500 : 400, fontSize: onBrand ? 9.5 : TYPE.label }]}>{label}</Text> : null}
      {children}
    </View>
  );
}

/** Grade com vão de 3px. Filhos: <Panel span?>. Cada linha leva até `cols` colunas e não quebra entre páginas. */
export function Mosaic({ cols = 3, children }: { cols?: number; children?: ReactNode }) {
  const panels = Children.toArray(children).filter(isValidElement) as ReactElement<PanelProps>[];
  const spanOf = (p: ReactElement<PanelProps>) => Math.max(1, Math.min(cols, p.props.span ?? 1));
  const rows: ReactElement<PanelProps>[][] = [];
  let cur: ReactElement<PanelProps>[] = [];
  let used = 0;
  for (const p of panels) {
    if (used + spanOf(p) > cols && cur.length) {
      rows.push(cur);
      cur = [];
      used = 0;
    }
    cur.push(p);
    used += spanOf(p);
  }
  if (cur.length) rows.push(cur);
  return (
    <View>
      {rows.map((row, ri) => (
        <View key={ri} style={[s.mosaicRow, { marginTop: ri === 0 ? 0 : GAP }]} wrap={false}>
          {row.map((p, i) => (
            <View key={i} style={{ flex: spanOf(p), marginLeft: i === 0 ? 0 : GAP, flexDirection: "column" }}>
              {p}
            </View>
          ))}
        </View>
      ))}
    </View>
  );
}

export function BigNumber({ value, unit, size, onDark }: { value: string; unit?: string | null; size?: number; onDark?: boolean }) {
  if (isBlank(value)) return null;
  return (
    <View style={s.bigRow}>
      <Text style={[s.big, { color: onDark ? TOKENS.white : TOKENS.inverse }, size ? { fontSize: size, lineHeight: 1.1, letterSpacing: -size * 0.04 } : {}]}>{value}</Text>
      {present(unit) ? <Text style={[s.bigUnit, { color: onDark ? TOKENS.white : TOKENS.muted }]}>{unit}</Text> : null}
    </View>
  );
}

// ============================================================ PILL, TAG, NOTA
export function Pill({ label, tone = "white" }: { label: string; tone?: "white" | "brand" | "black" | "gray" }) {
  const brand = useBrand();
  if (isBlank(label)) return null;
  const bg = tone === "brand" ? brand.brandBg : tone === "black" ? TOKENS.inverse : tone === "gray" ? TOKENS.panel : TOKENS.white;
  const fg = tone === "brand" || tone === "black" ? TOKENS.white : TOKENS.inverse;
  return (
    <View style={[s.pill, { backgroundColor: bg, borderColor: tone === "white" ? TOKENS.line : bg }]}>
      <Text style={[s.pillText, { color: fg, fontWeight: tone === "brand" ? 600 : 500 }]}>{label}</Text>
    </View>
  );
}

export function Tag({ label, tone = "gray" }: { label: string; tone?: "gray" | "brand" | "black" }) {
  const brand = useBrand();
  if (isBlank(label)) return null;
  const bg = tone === "brand" ? brand.brandSoft : tone === "black" ? TOKENS.inverse : TOKENS.panel;
  const fg = tone === "brand" ? brand.brandInk : tone === "black" ? TOKENS.white : TOKENS.inverse;
  return (
    <View style={[s.tag, { backgroundColor: bg }]}>
      <Text style={[s.tagText, { color: fg }]}>{label}</Text>
    </View>
  );
}

/** Limitação do dado. Uma por página. */
export function Note({ children }: { children: ReactNode }) {
  const brand = useBrand();
  return (
    <View style={[s.note, { backgroundColor: brand.brandSoft }]} wrap={false}>
      {typeof children === "string" ? <Text>{children}</Text> : children}
    </View>
  );
}

// ============================================================ TABELA
export interface Column {
  key: string;
  label: string;
  flex?: number; // largura relativa (default 1)
  align?: "left" | "right" | "center";
  /** Largura fixa (ex.: "20%"). Em tabela longa evita medir cada texto mais de uma vez. */
  width?: string;
  /** Valor em fonte mono (números e datas). Mais largo que o texto normal: use em colunas folgadas. */
  mono?: boolean;
}
/** Sinal de menos verdadeiro no início de número ("-R$ 600,00" não quebra a linha no hífen). */
const cellText = (v: string | number): string => String(v).replace(/^-(?=R\$|\d)/, "\u2212");
const alignOf = (a?: Column["align"]) => (a === "right" ? "right" : a === "center" ? "center" : "left");
const itemsOf = (a?: Column["align"]) => (a === "right" ? "flex-end" : a === "center" ? "center" : "flex-start");

const colSize = (c: Column) => (c.width ? { width: c.width } : { flex: c.flex ?? 1 });
/** `repeatHeader`: o nome das colunas volta em cada página que a tabela ocupar. */
export function Table({ columns, rows, repeatHeader = false }: { columns: Column[]; rows: Array<Record<string, ReactNode>>; repeatHeader?: boolean }) {
  return (
    <View>
      <View style={[s.thRow, { borderBottomColor: TOKENS.line }]} wrap={false} fixed={repeatHeader}>
        {columns.map((c) => (
          <View key={c.key} style={{ ...colSize(c), paddingVertical: 7, paddingHorizontal: 6 }}>
            <Text style={[s.th, { textAlign: alignOf(c.align) }]}>{c.label}</Text>
          </View>
        ))}
      </View>
      {rows.map((row, ri) => {
        const muted = row._muted === true;
        return (
          <View key={ri} style={[s.tr, { borderBottomColor: TOKENS.line }]} wrap={false}>
            {columns.map((c) => {
              const content = row[c.key];
              const text = typeof content === "string" || typeof content === "number";
              return (
                <View key={c.key} style={{ ...colSize(c), alignItems: itemsOf(c.align), paddingVertical: 5, paddingHorizontal: 6 }}>
                  {text ? (
                    isBlank(content) ? null : (
                      <Text style={[s.td, { textAlign: alignOf(c.align), color: muted ? TOKENS.faint : TOKENS.inverse }, c.mono ? { fontFamily: FONT.mono, fontSize: 8 } : {}]}>{cellText(content)}</Text>
                    )
                  ) : typeof content === "boolean" ? null : (
                    (content ?? null)
                  )}
                </View>
              );
            })}
          </View>
        );
      })}
    </View>
  );
}

// ============================================================ TEXTO CORRIDO
/**
 * Texto de várias linhas/parágrafos. Linha em branco vira espaço entre parágrafos (um Text por parágrafo): "\n\n" dentro de um
 * Text só cria linha vazia, que o react-pdf desenha com a fonte padrão (Helvetica) e a embute no arquivo.
 */
export function Paragraphs({ text, style, gap = 6 }: { text: string; style: object | object[]; gap?: number }) {
  const parts = text.split(/\n[ \t]*\n+/).map((t) => t.trim()).filter((t) => t !== "");
  return (
    <View>
      {parts.map((t, i) => (
        <Text key={i} style={[...(Array.isArray(style) ? style : [style]), i < parts.length - 1 ? { marginBottom: gap } : {}]}>{t}</Text>
      ))}
    </View>
  );
}

// ============================================================ ASSINATURA (documentos clínicos)
export interface SignatureProps {
  /** Margem de cima menor (pedidos longos que precisam caber a assinatura na mesma página). */
  compact?: boolean;
  name: string;
  /** "CRM-SP 272043 · RQE 6211" */
  registry?: string | null;
  specialty?: string | null;
  code: string;
  signedAt?: string | null;
  /** Aviso curto dentro do painel preto (sem assinatura digital, demonstração, SNCR). */
  notice?: string | null;
  /** Hash do conteúdo em grupos de 4 ("73f8 fa11 d162 f34a"), sob o código. */
  hash?: string | null;
  /** Linhas extras sob o registro (ex.: "Atendimento de 15/12/2026"). */
  lines?: Array<string | null | undefined>;
}
/** Documentos clínicos: linha + nome + CRM/RQE + emissão à esquerda; painel preto com o código do documento à direita. */
export function Signature({ name, registry, specialty, code, signedAt, notice, compact, hash, lines }: SignatureProps) {
  const reg = joinPresent([registry, specialty ? `(${specialty})` : null], " ");
  return (
    <View style={[s.sign, compact ? { marginTop: 16 } : {}]} wrap={false}>
      <View style={s.signLeft}>
        <View style={s.signLine} />
        <Text style={s.signName}>{name}</Text>
        {reg ? <Text style={s.signReg}>{reg}</Text> : null}
        {present(signedAt) ? <Text style={[s.signReg, { textTransform: "none", letterSpacing: 0 }]}>{`Emitido em ${signedAt}`}</Text> : null}
        {(lines ?? []).filter(present).map((l, i) => (
          <Text key={i} style={[s.signReg, { textTransform: "none", letterSpacing: 0 }]}>{l}</Text>
        ))}
      </View>
      <View style={[s.signCode, { flexDirection: "row", alignItems: "center" }]}>
        <Svg width={22} height={22} viewBox="0 0 22 22" style={{ marginRight: 9 }}>
          <Path d="M11 3 L20 18.5 H2 Z" fill="none" stroke={TOKENS.white} strokeWidth={1.2} />
          <Path d="M11 9 V13.5 M11 15.4 V16" stroke={TOKENS.white} strokeWidth={1.2} />
        </Svg>
        <View style={{ flex: 1 }}>
          <Text style={s.signCodeSub}>Código do documento</Text>
          <Text style={s.signCodeText}>{code}</Text>
          {present(hash) ? <Text style={[s.signCodeSub, { textTransform: "none", marginTop: 1 }]}>{hash}</Text> : null}
          {present(notice) ? <Text style={[s.signCodeSub, { textTransform: "none", letterSpacing: 0, marginTop: 3, lineHeight: 1.3 }]}>{notice}</Text> : null}
        </View>
      </View>
    </View>
  );
}

// ============================================================ COMPATIBILIDADE (nomes antigos)
export interface ReportShellProps {
  /** Quando presente, a CLÍNICA assina o cabeçalho (logo, cor) e a Vertexa aparece só no rodapé ("via"). */
  brand?: ReportBrand | null;
  eyebrow: string; // tipo do documento (chip), ex.: "Relatório de Evolução"
  patientName: string;
  subtitle?: string;
  identity: IdentityField[];
  clinicName: string;
  emittedAt: string; // já formatado
  /** Mantido por compatibilidade; o tipo do documento vem de `eyebrow`. */
  footerLabel?: string;
  children: ReactNode;
  // extras da casca nova (opcionais)
  paper?: "canvas" | "white";
  orientation?: "portrait" | "landscape";
  professional?: string | null;
  registry?: string | null;
  specialty?: string | null;
  /** VTX-xxxxxxxx; sem ele, derivado do tipo, nome e emissão. */
  code?: string;
  /** false tira o bloco laranja (o documento traz o seu). */
  hero?: boolean;
  /** Herói próprio do documento (ver ./blocks Hero); substitui o bloco com o nome do paciente. */
  heroNode?: ReactNode;
}

/** Casca completa: PageShell + Header + herói com o nome + faixa de metadados + conteúdo + Footer. */
export function ReportShell({ eyebrow, patientName, subtitle, identity, clinicName, emittedAt, children, brand, paper = "canvas", orientation, professional, registry, specialty, code, hero = true, heroNode }: ReportShellProps) {
  const prof = professional ?? identity.find((f) => /^profissional$/i.test(f.label) && present(f.value))?.value ?? null;
  return (
    <PageShell
      paper={paper}
      orientation={orientation}
      brand={brand}
      header={{ clinicName, specialty, code: code ?? docCode([eyebrow, patientName, clinicName, emittedAt].join("|")), typeLabel: eyebrow, dateLabel: emittedAt }}
      footer={{ professional: prof, registry, emittedAt, clinicName }}
    >
      {heroNode ?? (hero ? <HeroBlock label={eyebrow} title={patientName} subtitle={subtitle} /> : null)}
      <MetaStrip items={identity} paper={paper} />
      {children}
    </PageShell>
  );
}

export function SectionTitle({ title, hint }: { title: string; hint?: string }) {
  return <Section title={title} desc={hint} />;
}

// ---- KPI ----
export interface Kpi {
  label: string;
  value: string;
  sub?: ReactNode;
  /** Sobrescreve o tamanho do valor (ex.: texto longo como "Objetivo"); limitado a 18pt. */
  valueSize?: number;
}
/** Acima deste tamanho (caracteres) o valor do KPI usa corpo menor. */
const KPI_LONG_VALUE = 10;
export function KpiRow({ items }: { items: Kpi[] }) {
  const shown = items.filter((k) => present(k.value));
  if (shown.length === 0) return null;
  return (
    <Mosaic cols={Math.min(4, shown.length)}>
      {shown.map((k, i) => (
        <Panel key={i} label={k.label}>
          <View style={{ marginTop: 6 }}>
            {/* Valor em texto ("Sem sequência", "5 pesagens") com o corpo grande do número não cabe e encosta na borda do cartão: acima de 10 caracteres usa o corpo de 18 pt. */}
            <BigNumber value={k.value} size={k.valueSize ? Math.min(k.valueSize, 18) : String(k.value).length > KPI_LONG_VALUE ? 18 : undefined} />
          </View>
          {typeof k.sub === "string" ? (present(k.sub) ? <Text style={{ fontSize: 7.8, lineHeight: 1.35, color: TOKENS.muted, marginTop: 4 }}>{k.sub}</Text> : null) : k.sub ? <View style={{ marginTop: 4 }}>{k.sub}</View> : null}
        </Panel>
      ))}
    </Mosaic>
  );
}

export function DataTable(props: { columns: Column[]; rows: Array<Record<string, ReactNode>>; repeatHeader?: boolean }) {
  return <Table {...props} />;
}

// ---- DeltaBadge ----
export interface DeltaBadgeProps {
  value: number; // variação (assinada)
  unit?: string; // ex.: "kg", "%"
  digits?: number;
  /** Qual direção é "boa" (destaque em laranja). Para peso em emagrecimento: "down". */
  goodDirection?: "up" | "down" | "neutral";
}
export function DeltaBadge({ value, unit = "", digits = 1, goodDirection = "neutral" }: DeltaBadgeProps) {
  const brand = useBrand();
  if (!Number.isFinite(value)) return null;
  const dir = value > 0.0001 ? "up" : value < -0.0001 ? "down" : "flat";
  const good = dir !== "flat" && goodDirection !== "neutral" && dir === goodDirection;
  const text = dir === "flat" ? `0${unit ? ` ${unit}` : ""}` : `${fmtDelta(value, digits) ?? ""}${unit ? ` ${unit}` : ""}`;
  return (
    <View style={[s.chip, { backgroundColor: good ? brand.brandSoft : TOKENS.panel }]}>
      <Text style={[s.chipText, { color: good ? brand.brandInk : dir === "flat" ? TOKENS.muted : TOKENS.inverse }]}>{text}</Text>
    </View>
  );
}

/**
 * Badge de adesão (VRI) pela regra de vriDisplay, sempre com a cobertura em texto ("N de M dias com registro"):
 * cobertura abaixo de 30% = sem nível, só a tag "indicativo"; de 30% a 50% = nível + "indicativo"; acima = só o nível.
 * `coverage`: cobertura real do período (dias com registro); sem ela (null) o texto não aparece e a regra não ajusta nada.
 */
export function VriBadge({ level, coverage }: { level: string | null | undefined; coverage?: Pick<Coverage, "daysWith" | "days"> | null }) {
  const brand = useBrand();
  const d = vriDisplay(0, level, coverage);
  let chip: ReactNode = null;
  if (d.levelLabel && !isBlank(level)) {
    const c = vriColor(level);
    const accent = c.fg === TOKENS.brand;
    chip = <Chip label={vriLevelShortLabel(level)} tint={accent ? brand.brandSoft : c.tint} color={accent ? brand.brandInk : c.text} />;
  }
  if (!chip && !d.tag && !d.coverageText) return null;
  return (
    <View>
      {chip || d.tag ? (
        <View style={{ flexDirection: "row", alignItems: "center" }}>
          {chip}
          {chip && d.tag ? <View style={{ width: 4 }} /> : null}
          {d.tag ? <Tag label={d.tag} /> : null}
        </View>
      ) : null}
      {d.coverageText ? <Text style={{ fontSize: 7.8, color: TOKENS.muted, marginTop: chip || d.tag ? 4 : 0 }}>{d.coverageText}</Text> : null}
    </View>
  );
}

// ---- Fotos ----
export interface PhotoSlot {
  uri: string | null;
  caption: string;
}
const PHOTO_BOX_HEIGHT = 250;
export function PhotoPair({ before, after }: { before: PhotoSlot; after: PhotoSlot }) {
  const slot = (p: PhotoSlot, tag: string, gap?: boolean) => (
    <View style={{ flex: 1, marginRight: gap ? GAP : 0 }}>
      <Text style={[s.mono, { marginBottom: 4 }]}>{tag}</Text>
      {p.uri ? (
        <Image src={p.uri} style={{ width: "100%", height: PHOTO_BOX_HEIGHT, borderRadius: RADIUS.md, objectFit: "contain", backgroundColor: TOKENS.panel }} />
      ) : (
        <View style={{ width: "100%", height: PHOTO_BOX_HEIGHT, borderRadius: RADIUS.md, backgroundColor: TOKENS.panel, alignItems: "center", justifyContent: "center" }}>
          <Text style={{ fontSize: 8.4, color: TOKENS.muted }}>{present(p.caption) ? "Imagem indisponível" : "Só uma foto desta vista"}</Text>
        </View>
      )}
      {present(p.caption) ? <Text style={[s.mono, { marginTop: 5, textAlign: "center" }]}>{p.caption}</Text> : null}
    </View>
  );
  return (
    <View style={{ flexDirection: "row" }} wrap={false}>
      {slot(before, "Antes", true)}
      {slot(after, "Depois")}
    </View>
  );
}

export function EmptyState({ text }: { text: string }) {
  return (
    <View style={{ backgroundColor: TOKENS.panel, borderRadius: RADIUS.md, paddingVertical: 18, paddingHorizontal: 14, alignItems: "center" }}>
      <Text style={{ fontSize: 8.6, color: TOKENS.muted }}>{text}</Text>
    </View>
  );
}
