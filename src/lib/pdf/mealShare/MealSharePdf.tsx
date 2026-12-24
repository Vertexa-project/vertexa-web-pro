// PDF 104 x 225 mm do plano alimentar compartilhável (Quadro #3181): capa, uma página por refeição e "Na sua rotina".
// Fiel ao modelo do cliente (template/cardapio.html + style.css). Só desenha o ViewPlan já calculado; não calcula nada.
import { Document, Image, Page, Path, Svg, Circle, Text as PdfText, View, type TextProps } from "@react-pdf/renderer";
import { Children, type ReactElement, type ReactNode } from "react";

import { inTwemojiSet } from "@/lib/domain/mealShare/emojiSet";
import { fontSafeWithEmoji } from "../pdfText";
import { blockColor } from "@/lib/domain/mealShare/brandColor";
import type { ViewItem, ViewMeal, ViewOption, ViewPlan } from "@/lib/domain/mealShare/view";
import { C, FONT, PAGE_PT, RADIUS, px } from "./tokens";

/** O Geist não tem todos os sinais ("≈" saía como um "H" por cima do número, D306): troca pelo equivalente e mantém os emojis. */
function Text({ children, ...props }: Omit<TextProps, "children"> & { children?: ReactNode }): ReactElement {
  return <PdfText {...props}>{Children.map(children, (c) => (typeof c === "string" ? fontSafeWithEmoji(c, inTwemojiSet) : c))}</PdfText>;
}

export interface MealSharePdfProps {
  view: ViewPlan;
  clinicName: string;
  /** Logo da clínica (data URI) e cor da marca (pdfBrandOf); sem cor usa o laranja #FF4D1F. */
  logoUri: string | null;
  color: string | null;
  /** Wordmark VERTEXA do rodapé ("via"). */
  wordmarkSrc: string;
}

const t = {
  mono: { fontFamily: FONT.mono, fontWeight: 400 },
  label: { fontFamily: FONT.mono, fontSize: px(9), letterSpacing: px(0.9), color: C.mute },
} as const;

function Header({ clinicName, logoUri, cover = false }: { clinicName: string; logoUri: string | null; cover?: boolean }): ReactElement {
  const side = px(cover ? 44 : 28); // Quadro #3428 C12: logo maior na capa
  return (
    <View fixed style={{ flexDirection: "row", alignItems: "center", marginBottom: px(12) }}>
      {logoUri ? <Image src={logoUri} style={{ width: side, height: side, borderRadius: RADIUS.card, backgroundColor: C.white, objectFit: "contain", marginRight: px(8) }} /> : null}
      <Text style={{ fontFamily: FONT.sans, fontWeight: 500, fontSize: px(12), color: C.ink, flex: 1 }}>{clinicName}</Text>
      <Text style={{ ...t.mono, fontSize: px(8.5), letterSpacing: px(0.85), color: C.mute }}>PLANO ALIMENTAR</Text>
    </View>
  );
}

function Footer({ nome, registro, wordmarkSrc }: { nome: string; registro: string; wordmarkSrc: string }): ReactElement {
  const left = [nome, registro].filter((s) => s.trim()).join(" · ") || "Profissional responsável";
  return (
    <View fixed style={{ position: "absolute", left: px(12), right: px(12), bottom: px(12), flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingHorizontal: px(2) }}>
      <Text style={{ fontFamily: FONT.sans, fontSize: px(9.5), color: C.mute, maxWidth: "62%" }}>{left}</Text>
      <View style={{ flexDirection: "row", alignItems: "center" }}>
        <Text style={{ fontFamily: FONT.sans, fontSize: px(9.5), color: C.mute }}>via </Text>
        <Image src={wordmarkSrc} style={{ height: px(8), width: (px(8) * 1544) / 239 }} />
        <Text style={{ fontFamily: FONT.sans, fontSize: px(9.5), color: C.mute }}>{"  ·  "}</Text>
        <Text style={{ fontFamily: FONT.mono, fontWeight: 500, fontSize: px(9.5), color: C.ink }} render={({ pageNumber, totalPages }) => `${pageNumber} / ${totalPages}`} />
      </View>
    </View>
  );
}

function Ring({ frac, color, g, label }: { frac: number; color: string; g: string; label: string }): ReactElement {
  const f = Math.min(Math.max(frac, 0), 0.999);
  const a = 2 * Math.PI * f;
  const ex = 18 + 15 * Math.sin(a);
  const ey = 18 - 15 * Math.cos(a);
  return (
    <View style={{ flex: 1, flexDirection: "row", alignItems: "center", backgroundColor: C.card, borderRadius: RADIUS.card, padding: px(8) }}>
      <Svg width={px(40)} height={px(40)} viewBox="0 0 36 36">
        <Circle cx={18} cy={18} r={15} fill="none" stroke={C.line} strokeWidth={4} />
        {f > 0.001 ? <Path d={`M 18 3 A 15 15 0 ${f > 0.5 ? 1 : 0} 1 ${ex.toFixed(3)} ${ey.toFixed(3)}`} fill="none" stroke={color} strokeWidth={4} strokeLinecap="round" /> : null}
      </Svg>
      <View style={{ marginLeft: px(6), flex: 1 }}>
        <Text style={{ fontFamily: FONT.sans, fontWeight: 500, fontSize: px(14), color: C.ink }}>{g} g</Text>
        <Text style={{ fontFamily: FONT.sans, fontSize: px(9), color: C.mute }}>{label}</Text>
      </View>
    </View>
  );
}

function Note({ emoji, titulo, texto }: { emoji: string; titulo: string; texto: string }): ReactElement {
  return (
    <View wrap={false} style={{ flexDirection: "row", alignItems: "flex-start", backgroundColor: C.card, borderRadius: RADIUS.card, paddingVertical: px(10), paddingHorizontal: px(12), marginTop: px(3) }}>
      {emoji ? <Text style={{ fontFamily: FONT.sans, fontSize: px(17), width: px(27), lineHeight: 1.2 }}>{emoji}</Text> : null}
      <Text style={{ fontFamily: FONT.sans, fontSize: px(10.8), lineHeight: 1.45, color: C.ink2, flex: 1 }}>
        <Text style={{ fontWeight: 600, color: C.ink }}>{/[.?!:]$/.test(titulo.trim()) ? titulo.trim() : `${titulo.trim()}.`} </Text>
        {texto}
      </Text>
    </View>
  );
}

function OrangeBlock({ color, children }: { color: string; children: ReactNode }): ReactElement {
  return <View style={{ marginTop: px(12), backgroundColor: color, borderRadius: RADIUS.block, paddingVertical: px(14), paddingHorizontal: px(16), flexDirection: "row", justifyContent: "space-between", alignItems: "flex-end" }}>{children}</View>;
}

function ItemRow({ it, tight = false }: { it: ViewItem; tight?: boolean }): ReactElement {
  return (
    <View wrap={false} style={{ flexDirection: "row", alignItems: "center", paddingVertical: px(tight ? 3 : 5), borderTopWidth: px(1), borderTopColor: C.line, borderTopStyle: "solid" }}>
      <Text style={{ fontFamily: FONT.sans, fontSize: px(15), width: px(20), textAlign: "center", marginRight: px(8) }}>{it.emoji ?? " "}</Text>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={{ fontFamily: FONT.sans, fontWeight: 500, fontSize: px(11.5), color: C.ink }}>{it.nome}</Text>
        {it.medida ? <Text style={{ fontFamily: FONT.sans, fontSize: px(9.5), color: C.mute }}>{it.medida}</Text> : null}
      </View>
      <View style={{ marginLeft: px(8), alignItems: "flex-end" }}>
        {it.porcao ? <Text style={{ fontFamily: FONT.sans, fontWeight: 600, fontSize: px(11.5), color: C.ink }}>{it.porcao}</Text> : null}
        {it.kcal ? <Text style={{ fontFamily: FONT.sans, fontSize: px(9.5), color: C.mute }}>{it.kcal}</Text> : null}
      </View>
    </View>
  );
}

function OptionCard({ o, tight }: { o: ViewOption; tight: boolean }): ReactElement {
  return (
    <View wrap={false} style={{ backgroundColor: C.card, borderRadius: RADIUS.card, paddingTop: px(tight ? 8 : 10), paddingHorizontal: px(12), paddingBottom: px(tight ? 4 : 6), marginTop: px(3) }}>
      <View style={{ flexDirection: "row", alignItems: "center" }}>
        <Text style={{ fontFamily: FONT.mono, fontSize: px(8.5), letterSpacing: px(0.68), color: C.white, backgroundColor: C.ink, paddingVertical: px(3), paddingHorizontal: px(6), borderRadius: RADIUS.chip, marginRight: px(7) }}>OPÇÃO {o.letra}</Text>
        <Text style={{ fontFamily: FONT.sans, fontWeight: 500, fontSize: px(14), color: C.ink, flex: 1 }}>{o.nome}</Text>
        {o.kcal ? <Text style={{ fontFamily: FONT.sans, fontWeight: 600, fontSize: px(13), color: C.ink }}>{o.kcal}</Text> : null}
      </View>
      {o.macros ? <Text style={{ fontFamily: FONT.mono, fontSize: px(9.5), color: C.ink2, marginTop: px(5), marginBottom: px(4) }}>{o.macros}</Text> : <View style={{ height: px(5) }} />}
      {o.itens.map((it) => (
        <ItemRow key={it.id} it={it} tight={tight} />
      ))}
      {o.observacao ? <Text style={{ fontFamily: FONT.sans, fontWeight: 500, fontSize: px(10), color: C.obs, paddingTop: px(4), paddingBottom: px(2) }}>{o.observacao}</Text> : null}
    </View>
  );
}

function CommonCard({ meal, tight }: { meal: ViewMeal; tight: boolean }): ReactElement | null {
  if (meal.comuns.length === 0) return null;
  return (
    <View wrap={false} style={{ backgroundColor: C.card, borderRadius: RADIUS.card, paddingTop: px(tight ? 8 : 10), paddingHorizontal: px(12), paddingBottom: px(tight ? 4 : 6), marginTop: px(3) }}>
      <View style={{ flexDirection: "row", alignItems: "center" }}>
        <Text style={{ fontFamily: FONT.mono, fontSize: px(8.5), letterSpacing: px(0.68), color: C.white, backgroundColor: C.ink, paddingVertical: px(3), paddingHorizontal: px(6), borderRadius: RADIUS.chip, marginRight: px(7) }}>EM TODAS</Text>
        <Text style={{ fontFamily: FONT.sans, fontWeight: 500, fontSize: px(14), color: C.ink, flex: 1 }}>Em todas as opções</Text>
        {meal.comunsKcal ? <Text style={{ fontFamily: FONT.sans, fontWeight: 600, fontSize: px(13), color: C.ink }}>{meal.comunsKcal}</Text> : null}
      </View>
      <Text style={{ fontFamily: FONT.mono, fontSize: px(9.5), color: C.ink2, marginTop: px(5), marginBottom: px(4) }}>Já somado em cada opção.</Text>
      {meal.comuns.map((it) => (
        <ItemRow key={it.id} it={it} tight={tight} />
      ))}
    </View>
  );
}

const pageStyle = { backgroundColor: C.bg, paddingTop: px(16), paddingHorizontal: px(12), paddingBottom: px(40) } as const;

function Cover({ p, color, clinicName, logoUri, wordmarkSrc }: { p: MealSharePdfProps; color: string; clinicName: string; logoUri: string | null; wordmarkSrc: string }): ReactElement {
  const v = p.view;
  const agua = v.rotina.find((g) => /^[aá]gua/i.test(g.titulo));
  const rows = [...v.refeicoes, ...v.extras];
  const faixa = v.faixa ? `Faixa inicial de ${v.faixa} kcal por dia. ` : "";
  const multi = v.refeicoes.some((m) => m.opcoes.length > 1);
  const intro = `${faixa}${multi ? `Siga a ${v.todasA ? "opção A" : "primeira opção"} ou troque por outra da mesma refeição.` : "Siga as refeições nos horários indicados."}`;
  return (
    <Page size={[PAGE_PT.width, PAGE_PT.height]} style={pageStyle}>
      <Header clinicName={clinicName} logoUri={logoUri} cover />
      <View style={{ backgroundColor: color, borderTopLeftRadius: RADIUS.block, borderTopRightRadius: RADIUS.block, paddingTop: px(16), paddingHorizontal: px(16), paddingBottom: px(6) }}>
        <Text style={{ fontFamily: FONT.sans, fontWeight: 300, fontSize: px(26), letterSpacing: -px(0.78), color: C.white }}>{v.saudacao || "Seu plano alimentar"}</Text>
        <Text style={{ fontFamily: FONT.sans, fontSize: px(12), lineHeight: 1.45, color: C.white, marginTop: px(6) }}>{intro}</Text>
      </View>
      <View style={{ backgroundColor: color, borderBottomLeftRadius: RADIUS.block, borderBottomRightRadius: RADIUS.block, paddingTop: px(6), paddingHorizontal: px(16), paddingBottom: px(14) }}>
        {v.kcalDia ? (
          <View style={{ flexDirection: "row", alignItems: "flex-start" }}>
            <Text style={{ fontFamily: FONT.mono, fontSize: px(9), letterSpacing: px(0.9), color: C.white, marginTop: px(12), marginRight: px(6) }}>KCAL</Text>
            <Text style={{ fontFamily: FONT.sans, fontWeight: 300, fontSize: px(56), letterSpacing: -px(2.8), lineHeight: 1, color: C.white }}>{v.kcalDia}</Text>
            <Text style={{ fontFamily: FONT.sans, fontSize: px(11), color: C.white, marginTop: px(14), marginLeft: px(6) }}>{`/ dia com ${v.todasA ? "as opções A" : "a 1ª opção de cada refeição"}${v.kcalNota ? `\n${v.kcalNota}` : ""}`}</Text>
          </View>
        ) : (
          <Text style={{ fontFamily: FONT.sans, fontWeight: 300, fontSize: px(18), color: C.white, marginTop: px(8), marginBottom: px(4) }}>Sem valores calculados</Text>
        )}
        {v.macros ? (
          <View style={{ flexDirection: "row", marginTop: px(3) }}>
            <Ring frac={v.macros.proteina.frac} color={color} g={v.macros.proteina.g} label={`proteína · ${v.macros.proteina.pct}%`} />
            <View style={{ width: px(3) }} />
            <Ring frac={v.macros.carbo.frac} color={C.ink} g={v.macros.carbo.g} label={`carbo · ${v.macros.carbo.pct}%`} />
            <View style={{ width: px(3) }} />
            <Ring frac={v.macros.gordura.frac} color={C.mute2} g={v.macros.gordura.g} label={`gordura · ${v.macros.gordura.pct}%`} />
          </View>
        ) : null}
      </View>
      <Text style={{ ...t.label, marginTop: px(12), marginBottom: px(5), marginHorizontal: px(2) }}>SEU DIA</Text>
      <View style={{ backgroundColor: C.card, borderRadius: RADIUS.card, paddingVertical: px(2), paddingHorizontal: px(12) }}>
        {rows.map((m, i) => (
          <View key={m.id} wrap={false} style={{ flexDirection: "row", alignItems: "center", paddingVertical: px(8), borderTopWidth: i === 0 ? 0 : px(1), borderTopColor: C.line, borderTopStyle: "solid" }}>
            <Text style={{ fontFamily: FONT.sans, fontSize: px(19), width: px(26), textAlign: "center", marginRight: px(10) }}>{m.emoji}</Text>
            <View style={{ flex: 1 }}>
              <Text style={{ fontFamily: FONT.sans, fontWeight: 500, fontSize: px(13), color: C.ink }}>{m.nome}</Text>
              <Text style={{ fontFamily: FONT.sans, fontSize: px(10), color: C.mute }}>{m.extra ? [m.horario, "livre"].filter(Boolean).join(" · ") : [m.horario, m.opcoesLabel].filter(Boolean).join(" · ")}</Text>
            </View>
            <View style={{ alignItems: "flex-end" }}>
              {m.kcalA ? <Text style={{ fontFamily: FONT.sans, fontWeight: 500, fontSize: px(12.5), color: C.ink }}>{`${m.kcalA} kcal${m.kcalANota ? ` (${m.kcalANota})` : ""}`}</Text> : null}
              {m.proteinaA ? <Text style={{ fontFamily: FONT.sans, fontSize: px(10), color: C.mute }}>{m.proteinaA} g proteína</Text> : null}
            </View>
          </View>
        ))}
      </View>
      {agua ? <Note emoji={agua.emoji} titulo={agua.titulo} texto={agua.texto} /> : null}
      <Footer nome={v.rodape.nome} registro={v.rodape.registro} wordmarkSrc={wordmarkSrc} />
    </Page>
  );
}

function MealPage({ m, color, clinicName, logoUri, wordmarkSrc, rodape }: { m: ViewMeal; color: string; clinicName: string; logoUri: string | null; wordmarkSrc: string; rodape: ViewPlan["rodape"] }): ReactElement {
  // Refeição com 3 ou mais opções usa espaçamento compacto (classe .tight do modelo) para caber numa página.
  const tight = m.opcoes.length >= 3;
  return (
    <Page size={[PAGE_PT.width, PAGE_PT.height]} style={pageStyle}>
      <Header clinicName={clinicName} logoUri={logoUri} />
      <OrangeBlock color={color}>
        <View style={{ flex: 1 }}>
          <Text style={{ fontFamily: FONT.mono, fontSize: px(9), letterSpacing: px(0.9), color: C.white }}>{[m.horario, m.opcoesLabel].filter(Boolean).join(" · ").toUpperCase()}</Text>
          <Text style={{ fontFamily: FONT.sans, fontWeight: 300, fontSize: px(26), letterSpacing: -px(0.78), color: C.white, marginTop: px(6) }}>{`${m.nome} ${m.emoji}`.trim()}</Text>
        </View>
        {m.kcalA ? (
          <View style={{ alignItems: "flex-end", marginLeft: px(8) }}>
            <Text style={{ fontFamily: FONT.sans, fontWeight: 300, fontSize: px(30), letterSpacing: -px(0.9), lineHeight: 1, color: C.white }}>{m.kcalA}</Text>
            <Text style={{ fontFamily: FONT.sans, fontSize: px(9.5), color: C.white }}>{`kcal na opção ${m.letraA}${m.kcalANota ? ` · ${m.kcalANota}` : ""}`}</Text>
          </View>
        ) : null}
      </OrangeBlock>
      {m.opcoes.length > 1 ? <Text style={{ fontFamily: FONT.sans, fontSize: px(11), color: C.mute, marginTop: px(8), marginHorizontal: px(2), marginBottom: px(5) }}>Escolha uma opção. Todas valem a mesma refeição.</Text> : <View style={{ height: px(8) }} />}
      {m.aviso ? <Text style={{ fontFamily: FONT.sans, fontWeight: 500, fontSize: px(10), color: C.obs, marginHorizontal: px(2), marginBottom: px(5) }}>{m.aviso}</Text> : null}
      {m.opcoes.map((o) => (
        <OptionCard key={o.letra} o={o} tight={tight} />
      ))}
      <CommonCard meal={m} tight={tight} />
      {m.orientacoes.map((g) => (
        <Note key={g.id} emoji={g.emoji} titulo={g.titulo} texto={g.texto} />
      ))}
      <Footer nome={rodape.nome} registro={rodape.registro} wordmarkSrc={wordmarkSrc} />
    </Page>
  );
}

function RoutinePage({ p, color, clinicName, logoUri }: { p: MealSharePdfProps; color: string; clinicName: string; logoUri: string | null }): ReactElement {
  const v = p.view;
  const agua = v.rotina.find((g) => /^[aá]gua/i.test(g.titulo));
  const notes = v.rotina.filter((g) => g !== agua);
  return (
    <Page size={[PAGE_PT.width, PAGE_PT.height]} style={pageStyle}>
      <Header clinicName={clinicName} logoUri={logoUri} />
      <OrangeBlock color={color}>
        <View style={{ flex: 1 }}>
          <Text style={{ fontFamily: FONT.mono, fontSize: px(9), letterSpacing: px(0.9), color: C.white }}>TODOS OS DIAS</Text>
          <Text style={{ fontFamily: FONT.sans, fontWeight: 300, fontSize: px(26), letterSpacing: -px(0.78), color: C.white, marginTop: px(6) }}>Na sua rotina 🌿</Text>
        </View>
      </OrangeBlock>
      <View style={{ height: px(8) }} />
      {v.extras.map((m) => (
        <View key={m.id} wrap={false} style={{ backgroundColor: C.card, borderRadius: RADIUS.card, paddingTop: px(10), paddingHorizontal: px(12), paddingBottom: px(8), marginTop: px(3) }}>
          <View style={{ flexDirection: "row", alignItems: "center" }}>
            <Text style={{ fontFamily: FONT.mono, fontSize: px(8.5), letterSpacing: px(0.68), color: C.white, backgroundColor: C.ink, paddingVertical: px(3), paddingHorizontal: px(6), borderRadius: RADIUS.chip, marginRight: px(7) }}>EXTRA</Text>
            <Text style={{ fontFamily: FONT.sans, fontWeight: 500, fontSize: px(14), color: C.ink, flex: 1 }}>{`${m.emoji} ${m.nome}`.trim()}</Text>
            {m.kcalA ? <Text style={{ fontFamily: FONT.sans, fontWeight: 600, fontSize: px(13), color: C.ink }}>{`${m.kcalA} kcal${m.kcalANota ? ` (${m.kcalANota})` : ""}`}</Text> : null}
          </View>
          {m.opcoes.flatMap((o) => o.itens).map((it) => (
            <ItemRow key={it.id} it={it} />
          ))}
          {m.opcoes[0]?.observacao ? <Text style={{ fontFamily: FONT.sans, fontWeight: 500, fontSize: px(10), color: C.obs, paddingTop: px(4) }}>{m.opcoes[0].observacao}</Text> : null}
        </View>
      ))}
      {notes.map((g) => (
        <Note key={g.id} emoji={g.emoji} titulo={g.titulo} texto={g.texto} />
      ))}
      {agua && v.refeicoes.length === 0 ? <Note emoji={agua.emoji} titulo={agua.titulo} texto={agua.texto} /> : null}
      <Text style={{ fontFamily: FONT.sans, fontSize: px(9.5), color: C.mute, marginTop: px(10), marginHorizontal: px(2), lineHeight: 1.4 }}>{v.fonte}</Text>
      <Footer nome={v.rodape.nome} registro={v.rodape.registro} wordmarkSrc={p.wordmarkSrc} />
    </Page>
  );
}

export function MealSharePdf(p: MealSharePdfProps): ReactElement {
  // cor da clínica (pdfBrandOf) com texto branco; sem cor, #FF4D1F; cor clara demais é escurecida só no fundo (brandColor.ts)
  const color = blockColor(p.color);
  const v = p.view;
  return (
    <Document title={`Plano alimentar${v.paciente ? ` de ${v.paciente}` : ""}`} author={p.clinicName} creator="Vertexa" producer="Vertexa" language="pt-BR">
      <Cover p={p} color={color} clinicName={p.clinicName} logoUri={p.logoUri} wordmarkSrc={p.wordmarkSrc} />
      {v.refeicoes.map((m) => (
        <MealPage key={m.id} m={m} color={color} clinicName={p.clinicName} logoUri={p.logoUri} wordmarkSrc={p.wordmarkSrc} rodape={v.rodape} />
      ))}
      <RoutinePage p={p} color={color} clinicName={p.clinicName} logoUri={p.logoUri} />
    </Document>
  );
}
