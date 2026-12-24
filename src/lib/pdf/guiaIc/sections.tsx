// Páginas do guia de IC (Quadro #3183): uma função por seção da biblioteca, fiel ao "Coração em Equilíbrio" (ordem, títulos, blocos, ilustrações e
// campos a preencher), na marca da clínica. Os textos são os da biblioteca aprovada (nunca reescritos aqui). Cada página cabe em uma folha A4.
import { View } from "@react-pdf/renderer";
import type { ReactElement, ReactNode } from "react";

import { medLinha } from "../../../../supabase/functions/_shared/guiaIc/plano";
import type { Biblioteca, GuiaDoc, PlanoCampo } from "../../../../supabase/functions/_shared/guiaIc/types";
import type { BookletProfile } from "@/lib/api/clinicLibrary";
import { QrPdf } from "../QrPdf";
import { Text } from "../pdfText";
import { useBrand } from "../primitives";
import { FONT, RADIUS, TOKENS } from "../theme";
import { BigTile, Box, Bullets, Eyebrow, Icon, IconTile, Img, inkOf, Para, PlanField, Rich, Ruled, Step, Title, useZoom, ZoomCtx, type Tone } from "./blocks";

export interface Ctx {
  /** Dados da clínica para a última página (contatos e QR); nulo = nada cadastrado. */
  profile: BookletProfile | null;
  lib: Biblioteca;
  doc: GuiaDoc;
  clinicName: string;
  /** Resolve o id da ilustração para a fonte da imagem (URL do app ou caminho de disco). */
  src: (ilustracaoId: string | null | undefined) => string | null;
  /** Ilustração escolhida para a seção (ilustracao_id do documento). */
  ilustracao: string | null;
}

type D = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const campo = (c: Ctx, k: PlanoCampo): string => c.doc.meu_plano_individual[k]?.valor ?? "";
const row = (_gap: number, children: ReactNode, style: object = {}) => <View style={{ flexDirection: "row", ...style }}>{children}</View>;
const gapW = (w: number) => <View style={{ width: w }} />;

// ---------------------------------------------------------------- 1 capa
function Capa({ c, d }: { c: Ctx; d: D }) {
  const z = useZoom();
  const brand = useBrand();
  const prof = c.doc.profissional_nome.trim();
  return (
    <View>
      <View style={{ alignItems: "center", marginTop: 4 }}>
        <Img src={c.src(c.ilustracao)} w={363} h={363} fit="contain" radius={0} />
      </View>
      <View style={{ backgroundColor: brand.brandBg, borderRadius: RADIUS.xl, paddingVertical: 38, paddingHorizontal: 30, marginTop: 38, alignItems: "center" }}>
        <Text style={{ fontFamily: FONT.display, fontWeight: 300, fontSize: 34, lineHeight: 1.05, letterSpacing: -1, color: TOKENS.white, textAlign: "center" }}>{d.titulo}</Text>
        <Text style={{ fontFamily: FONT.body, fontWeight: 500, fontSize: z(14.4), lineHeight: 1.4, color: TOKENS.white, textAlign: "center", marginTop: 14 }}>{d.subtitulo}</Text>
        <Text style={{ fontFamily: FONT.body, fontWeight: 400, fontSize: z(12.2), color: TOKENS.white, textAlign: "center", marginTop: 16 }}>{[c.clinicName, prof].filter(Boolean).join(" · ")}</Text>
      </View>
    </View>
  );
}

// ---------------------------------------------------------------- 2 o que é IC
function OQueEIc({ c, d }: { c: Ctx; d: D }) {
  const z = useZoom();
  return (
    <View>
      <Title>{d.titulo}</Title>
      <Para>{d.intro}</Para>
      {row(0, d.etapas.map((e: D, i: number) => (
        <View key={e.n} style={{ flex: 1, marginRight: i === 0 ? 16 : 0 }}>
          <Step n={e.n}><Text style={{ fontFamily: FONT.body, fontWeight: 600, fontSize: z(13.2) }}>{e.titulo}</Text></Step>
          <Rich text={e.texto} style={{ marginLeft: 26, marginTop: -2 }} />
        </View>
      )), { marginTop: 2, marginBottom: 12 })}
      <Img src={c.src(c.ilustracao)} h={165} />
      {row(0, d.legendas.map((l: string) => <Text key={l} style={{ flex: 1, textAlign: "center", fontFamily: FONT.body, fontWeight: 600, fontSize: z(12) }}>{l}</Text>), { marginTop: 7, marginBottom: 14 })}
      <Rich text={d.destaque} style={{ marginBottom: 3 }} />
      <Para>{d.texto}</Para>
      {row(0, d.sintomas.map((s: D, i: number) => <View key={s.texto} style={{ flex: 1, marginRight: i < 2 ? 8 : 0 }}><IconTile icon={s.icone} label={s.texto} tone="panel" /></View>), { marginTop: 4 })}
    </View>
  );
}

// ---------------------------------------------------------------- 3 formas de IC
function Formas({ c, d }: { c: Ctx; d: D }) {
  const z = useZoom();
  const brand = useBrand();
  return (
    <View>
      <Title>{d.titulo}</Title>
      {row(0, d.cartoes.map((k: D, i: number) => (
        <Box key={k.titulo} tone="line" style={{ flex: 1, marginRight: i === 0 ? 10 : 0, paddingVertical: 14 }}>
          <Icon name={k.icone} size={z(28.8)} color={brand.brandInk} />
          <Text style={{ fontFamily: FONT.body, fontWeight: 600, fontSize: z(14.4), lineHeight: 1.2, marginTop: 9, marginBottom: 6 }}>{k.titulo}</Text>
          <Rich text={k.texto} style={{ fontSize: z(11.5) }} />
        </Box>
      )), { marginBottom: 14 })}
      <Img src={c.src(c.ilustracao)} h={253} />
      <Para style={{ marginTop: 12 }}>{d.texto}</Para>
      <Box tone="dark" style={{ marginTop: 6, paddingVertical: 13 }}><Rich text={d.destaque} style={{ color: TOKENS.white }} /></Box>
    </View>
  );
}

// ---------------------------------------------------------------- 4 causas
function Causas({ c, d }: { c: Ctx; d: D }) {
  const z = useZoom();
  const itens: D[] = d.itens;
  const duas = [itens.slice(0, 2), itens.slice(2, 4), itens.slice(4, 6)];
  return (
    <View>
      <View style={{ alignItems: "center", marginBottom: 4 }}><Img src={c.src(c.ilustracao)} w={165} h={165} fit="contain" radius={0} /></View>
      <Title size={23.5} style={{ textAlign: "center", marginBottom: 14 }}>{d.titulo}</Title>
      {duas.map((par, r) => (
        <View key={r} style={{ flexDirection: "row", marginBottom: 8 }}>
          {par.map((it, i) => (
            <Box key={it.texto} tone="soft" style={{ flex: 1, marginRight: i === 0 ? 8 : 0, flexDirection: "row", alignItems: "center", paddingVertical: 10 }}>
              <Img src={c.src(it.ilustracao)} w={55} h={55} radius={RADIUS.sm} style={{ marginRight: 10 }} />
              <Rich text={it.texto} style={{ flex: 1, fontSize: z(11.8), fontWeight: 500 }} />
            </Box>
          ))}
        </View>
      ))}
      <Rich text={d.texto} style={{ textAlign: "center", marginTop: 6, marginBottom: 14 }} />
      <PlanField label={d.campo.rotulo} value={campo(c, d.campo.campo_plano)} lines={3} />
    </View>
  );
}

// ---------------------------------------------------------------- 5 por que tratar
function PorQueTratar({ d }: { c: Ctx; d: D }) {
  const z = useZoom();
  return (
    <View>
      <Title size={29.1}>{d.titulo}</Title>
      <Para>{d.texto}</Para>
      {row(0, d.beneficios.map((b: D, i: number) => <View key={b.texto} style={{ flex: 1, marginRight: i < 2 ? 8 : 0 }}><IconTile icon={b.icone} label={b.texto} /></View>), { marginVertical: 8 })}
      <Para style={{ marginTop: 8 }}>{d.texto2}</Para>
      <Box tone="soft" style={{ marginTop: 10, paddingVertical: 16 }}>
        <Text style={{ fontFamily: FONT.body, fontWeight: 600, fontSize: z(13.8), lineHeight: 1.3, marginBottom: 6 }}>{d.destaque.titulo}</Text>
        <Rich text={d.destaque.texto} />
      </Box>
    </View>
  );
}

// ---------------------------------------------------------------- 6 medicamentos
function Medicamentos({ c, d }: { c: Ctx; d: D }) {
  return (
    <View>
      <Title size={29.1}>{d.titulo}</Title>
      <Img src={c.src(c.ilustracao)} h={236.5} />
      <View style={{ marginTop: 14, marginBottom: 12 }}><Bullets items={d.itens} /></View>
      <Box tone="soft" style={{ paddingVertical: 13 }}><Rich text={d.destaque} /></Box>
      <Rich text={d.rodape} style={{ marginTop: 12 }} />
    </View>
  );
}

// ---------------------------------------------------------------- 7 peso e inchaço
function PesoInchaco({ c, d }: { c: Ctx; d: D }) {
  const z = useZoom();
  const brand = useBrand();
  return (
    <View>
      <Title size={23.5}>{d.titulo}</Title>
      <Para>{d.intro}</Para>
      {row(0, (
        <>
          <Img src={c.src(c.ilustracao)} w={165} h={236.5} fit="contain" radius={RADIUS.md} />
          {gapW(12)}
          <Box tone="soft" style={{ flex: 1, justifyContent: "center" }}>
            {d.passos.map((p: string, i: number) => <Step key={p} n={i + 1}><Rich text={p} /></Step>)}
          </Box>
        </>
      ), { marginBottom: 12 })}
      {row(0, (
        <>
          <Box tone="panel" style={{ flex: 1 }}>
            <View style={{ flexDirection: "row", marginBottom: 8 }}>{d.observe.icones.map((n: string) => <View key={n} style={{ marginRight: 8 }}><Icon name={n} size={z(28.8)} color={brand.brandInk} /></View>)}</View>
            <Rich text={d.observe.texto} style={{ fontSize: z(11.8) }} />
          </Box>
          {gapW(10)}
          <Box tone="line" style={{ flex: 1 }}>
            <View style={{ marginBottom: 7 }}><Icon name={d.alerta.icone} size={z(28.8)} color={TOKENS.inverse} /></View>
            <Rich text={d.alerta.texto} style={{ fontSize: z(11.8) }} />
          </Box>
        </>
      ), { marginBottom: 12 })}
      <Box tone="dark" style={{ paddingVertical: 12 }}><Rich text={d.rodape} style={{ color: TOKENS.white, fontWeight: 500 }} /></Box>
    </View>
  );
}

// ---------------------------------------------------------------- 8 água
function Agua({ c, d }: { c: Ctx; d: D }) {
  const z = useZoom();
  const brand = useBrand();
  const liquidos: D[] = d.liquidos;
  return (
    <View>
      <Title size={23.5}>{d.titulo}</Title>
      <Rich text={d.intro} style={{ marginBottom: 12 }} />
      {row(0, (
        <>
          <View style={{ flex: 1 }}><PlanField label={d.campo.rotulo} value={campo(c, d.campo.campo_plano)} lines={4} /></View>
          {gapW(10)}
          <Box tone="dark" style={{ flex: 1, paddingVertical: 14 }}>
            <Rich text={d.painel.antes} style={{ color: TOKENS.white, fontSize: z(11.3) }} />
            <Text style={{ fontFamily: FONT.display, fontWeight: 300, fontSize: z(28.8), color: TOKENS.white, marginVertical: 7, letterSpacing: -0.7 }}>{d.painel.destaque}</Text>
            <Rich text={d.painel.depois} style={{ color: TOKENS.white, fontSize: z(11.3) }} />
          </Box>
        </>
      ), { marginBottom: 14 })}
      <Text style={{ fontFamily: FONT.body, fontWeight: 600, fontSize: z(14.4), marginBottom: 5 }}>{d.subtitulo}</Text>
      <Para>{d.texto}</Para>
      {[0, 1].map((r) => (
        <View key={r} style={{ flexDirection: "row", marginBottom: 6 }}>
          {liquidos.slice(r * 4, r * 4 + 4).map((l, i) => (
            <Box key={l.texto} tone="panel" style={{ flex: 1, marginRight: i < 3 ? 6 : 0, flexDirection: "row", alignItems: "center", paddingVertical: 11 }}>
              <Icon name={l.icone} size={z(20.4)} color={brand.brandInk} />
              <Text style={{ fontFamily: FONT.body, fontWeight: 500, fontSize: z(11.5), marginLeft: 8 }}>{l.texto}</Text>
            </Box>
          ))}
        </View>
      ))}
      <Box tone="panel" style={{ marginTop: 4, flexDirection: "row", alignItems: "center" }}>
        <View style={{ marginRight: 9 }}><Icon name="cup-soda" size={z(20.4)} color={brand.brandInk} /></View>
        <Rich text={d.nota} style={{ flex: 1 }} />
      </Box>
    </View>
  );
}

// ---------------------------------------------------------------- 9 sinais que aumentam
function SinaisAumentam({ d }: { c: Ctx; d: D }) {
  const z = useZoom();
  const sinais: D[] = d.sinais;
  const tone = (t: string): Tone => (t === "atencao" ? "line" : t === "suave" ? "soft" : "panel");
  return (
    <View>
      <Title size={23.5}>{d.titulo}</Title>
      {[0, 1].map((r) => (
        <View key={r} style={{ flexDirection: "row", marginBottom: 8 }}>
          {sinais.slice(r * 2, r * 2 + 2).map((s, i) => (
            <View key={s.texto} style={{ flex: 1, marginRight: i === 0 ? 8 : 0 }}><BigTile icon={s.icone} label={s.texto} h={118} /></View>
          ))}
        </View>
      ))}
      <Box tone="soft" style={{ marginVertical: 6, paddingVertical: 13 }}><Rich text={d.aviso} /></Box>
      {d.notas.map((n: D) => (
        <Box key={n.texto} tone={tone(n.tipo)} style={{ marginTop: 9, flexDirection: "row", alignItems: "center", paddingVertical: 13 }}>
          <View style={{ marginRight: 11 }}><Icon name={n.icone} size={z(28.8)} color={TOKENS.inverse} /></View>
          <Rich text={n.texto} style={{ flex: 1 }} />
        </Box>
      ))}
    </View>
  );
}

// ---------------------------------------------------------------- 10 alimentação e sal
function AlimentacaoSal({ c, d }: { c: Ctx; d: D }) {
  const z = useZoom();
  return (
    <View>
      <Title size={29.1}>{d.titulo}</Title>
      {row(0, (
        <>
          <Box tone="panel" style={{ flex: 1, padding: 0, overflow: "hidden" }}>
            <Img src={c.src(c.ilustracao)} h={154} radius={0} />
            <View style={{ padding: 12 }}>
              <Text style={{ fontFamily: FONT.body, fontWeight: 600, fontSize: z(15.6), marginBottom: 6 }}>{d.prefira.titulo}</Text>
              <Rich text={d.prefira.texto} style={{ fontSize: z(11.8) }} />
            </View>
          </Box>
          {gapW(10)}
          <Box tone="soft" style={{ flex: 1, padding: 0, overflow: "hidden" }}>
            <Img src={c.src(d.reduza.ilustracao)} h={154} radius={0} />
            <View style={{ padding: 12 }}>
              <Text style={{ fontFamily: FONT.body, fontWeight: 600, fontSize: z(15.6), marginBottom: 6 }}>{d.reduza.titulo}</Text>
              <Rich text={d.reduza.texto} style={{ fontSize: z(11.8) }} />
            </View>
          </Box>
        </>
      ), { marginBottom: 14 })}
      <Para>{d.texto}</Para>
      <Para>{d.texto2}</Para>
      <Box tone="soft" style={{ marginTop: 4, paddingVertical: 13 }}><Rich text={d.destaque} /></Box>
    </View>
  );
}

// ---------------------------------------------------------------- 11 exercício
function Exercicio({ c, d }: { c: Ctx; d: D }) {
  return (
    <View>
      <Title size={29.1}>{d.titulo}</Title>
      <Para>{d.intro}</Para>
      <Img src={c.src(c.ilustracao)} h={209} />
      <View style={{ marginTop: 13, marginBottom: 11 }}><Bullets items={d.itens} /></View>
      <Para>{d.texto}</Para>
      <Box tone="soft" style={{ marginBottom: 14, paddingVertical: 13 }}><Rich text={d.destaque} /></Box>
      <PlanField label={d.campo.rotulo} value={campo(c, d.campo.campo_plano)} lines={2} />
    </View>
  );
}

// ---------------------------------------------------------------- 12 cuidar do coração
function Cuidar({ d }: { c: Ctx; d: D }) {
  const z = useZoom();
  const brand = useBrand();
  return (
    <View>
      <Title size={29.1}>{d.titulo}</Title>
      {d.itens.map((it: D, i: number) => (
        <View key={it.titulo} wrap={false} style={{ flexDirection: "row", paddingVertical: 12, borderTopWidth: i === 0 ? 0 : 0.8, borderTopColor: TOKENS.line }}>
          <View style={{ width: 30, height: 30, borderRadius: 15, backgroundColor: brand.brandBg, alignItems: "center", justifyContent: "center", marginRight: 13 }}><Icon name={it.icone} size={z(19.2)} color={TOKENS.white} /></View>
          <View style={{ flex: 1 }}>
            <Text style={{ fontFamily: FONT.body, fontWeight: 600, fontSize: z(14.2), marginBottom: 3 }}>{it.titulo}</Text>
            <Rich text={it.texto} />
          </View>
        </View>
      ))}
    </View>
  );
}

// ---------------------------------------------------------------- 13 vacinas
function Vacinas({ c, d }: { c: Ctx; d: D }) {
  const z = useZoom();
  const brand = useBrand();
  const grid = (items: D[], tone: Tone) => [0, 1].map((r) => (
    <View key={r} style={{ flexDirection: "row", marginBottom: 6 }}>
      {items.slice(r * 2, r * 2 + 2).map((v, i) => (
        <Box key={v.titulo} tone={tone} style={{ flex: 1, marginRight: i === 0 ? 6 : 0, paddingVertical: 10 }}>
          {v.icone ? <View style={{ marginBottom: 5 }}><Icon name={v.icone} size={z(19.2)} color={inkOf(tone)} /></View> : null}
          <Text style={{ fontFamily: FONT.body, fontWeight: 600, fontSize: z(12.5), marginBottom: 3, color: inkOf(tone) }}>{v.titulo}</Text>
          <Rich text={v.texto} style={{ fontSize: z(10.6), color: inkOf(tone) }} />
        </Box>
      ))}
    </View>
  ));
  const valor = campo(c, d.campo.campo_plano);
  return (
    <View>
      <Title size={23.5}>{d.titulo}</Title>
      <Rich text={d.intro} style={{ marginBottom: 9, fontSize: z(11.5) }} />
      <Text style={{ fontFamily: FONT.body, fontWeight: 600, fontSize: z(13.2), marginBottom: 6 }}>{d.essenciais_titulo}</Text>
      {grid(d.essenciais, "dark")}
      <Text style={{ fontFamily: FONT.body, fontWeight: 600, fontSize: z(13.2), marginVertical: 6 }}>{d.conforme_titulo}</Text>
      {grid(d.conforme, "soft")}
      {row(0, (
        <>
          <Box tone="panel" style={{ flex: 1, paddingVertical: 10 }}>
            <Text style={{ fontFamily: FONT.body, fontWeight: 600, fontSize: z(12.5), marginBottom: 3 }}>{d.calendario.titulo}</Text>
            <Rich text={d.calendario.texto} style={{ fontSize: z(10.6) }} />
          </Box>
          {gapW(6)}
          <Box tone="line" style={{ flex: 1, paddingVertical: 10 }}>
            <Text style={{ fontFamily: FONT.body, fontWeight: 600, fontSize: z(12.5), marginBottom: 4 }}>{d.campo.rotulo}</Text>
            {valor.trim() ? <Rich text={valor} style={{ fontSize: z(11.5) }} /> : <Ruled lines={2} gap={16} />}
          </Box>
        </>
      ), { marginBottom: 10 })}
      <View style={{ flexDirection: "row", alignItems: "flex-start" }}>
        <View style={{ marginRight: 9, marginTop: 1 }}><Icon name="syringe" size={z(20.4)} color={brand.brandInk} /></View>
        <Rich text={d.rodape} style={{ flex: 1, fontSize: z(10.6) }} />
      </View>
    </View>
  );
}

// ---------------------------------------------------------------- 14 quando pedir ajuda (sinais de alerta: bloco padrão, fixo)
function Alerta({ d }: { c: Ctx; d: D }) {
  const z = useZoom();
  const tone = (t: string): Tone => (t === "emergencia" ? "black" : t === "mesmo_dia" ? "soft" : "panel");
  return (
    <View>
      <Title size={29.1}>{d.titulo}</Title>
      {d.faixas.map((f: D) => {
        const t = tone(f.tipo);
        const ink = inkOf(t);
        return (
          <Box key={f.titulo} tone={t} style={{ marginBottom: 13, paddingVertical: 15, paddingHorizontal: 17 }}>
            <View style={{ flexDirection: "row", alignItems: "center", marginBottom: 8 }}>
              <View style={{ marginRight: 9 }}><Icon name={f.icone} size={z(22.8)} color={ink} /></View>
              <Text style={{ fontFamily: FONT.mono, fontWeight: 500, fontSize: z(11.5), letterSpacing: 0.5, color: ink }}>{f.titulo}</Text>
            </View>
            {f.texto ? <Rich text={f.texto} style={{ color: ink }} /> : null}
            {f.itens.length > 0 ? <Bullets items={f.itens} color={ink} /> : null}
            {f.rodape ? <Rich text={f.rodape} style={{ color: ink, marginTop: 9 }} /> : null}
          </Box>
        );
      })}
    </View>
  );
}

// ---------------------------------------------------------------- 15 um minuto de cuidado + diário
function UmMinuto({ d }: { c: Ctx; d: D }) {
  const z = useZoom();
  const cols: string[] = d.diario.colunas;
  const widths = [0.18, 0.18, 0.32, 0.32];
  return (
    <View>
      <Title size={33.6}>{d.titulo}</Title>
      <View style={{ marginBottom: 16 }}>
        {d.checklist.map((t: string) => (
          <View key={t} wrap={false} style={{ flexDirection: "row", alignItems: "center", marginBottom: 7 }}>
            <View style={{ width: 11, height: 11, borderRadius: 6, borderWidth: 1, borderColor: TOKENS.inverse, marginRight: 9 }} />
            <Rich text={t} />
          </View>
        ))}
      </View>
      <Text style={{ fontFamily: FONT.body, fontWeight: 600, fontSize: z(15.6), marginBottom: 7 }}>{d.diario.titulo}</Text>
      <View style={{ borderWidth: 1, borderColor: TOKENS.inverse, borderRadius: RADIUS.md, overflow: "hidden" }}>
        <View style={{ flexDirection: "row", backgroundColor: TOKENS.panel }}>
          {cols.map((h, i) => <View key={h} style={{ width: `${widths[i]! * 100}%`, padding: 7, borderRightWidth: i < 3 ? 0.8 : 0, borderRightColor: TOKENS.inverse }}><Eyebrow color={TOKENS.inverse}>{h}</Eyebrow></View>)}
        </View>
        {Array.from({ length: d.diario.linhas }, (_, r) => (
          <View key={r} style={{ flexDirection: "row", height: 31, borderTopWidth: 0.8, borderTopColor: TOKENS.inverse }}>
            {cols.map((h, i) => <View key={h} style={{ width: `${widths[i]! * 100}%`, borderRightWidth: i < 3 ? 0.8 : 0, borderRightColor: TOKENS.inverse }} />)}
          </View>
        ))}
      </View>
    </View>
  );
}

// ---------------------------------------------------------------- 16 meu plano individual
function MeuPlano({ c, d }: { c: Ctx; d: D }) {
  const z = useZoom();
  const meds = c.doc.medicamentos_lista.map(medLinha);
  return (
    <View>
      <Title size={26} style={{ marginBottom: 4 }}>{d.titulo}</Title>
      <Rich text={d.subtitulo} style={{ color: TOKENS.muted, marginBottom: 12 }} />
      {d.campos.map((f: D) => {
        const k = f.campo_plano as PlanoCampo;
        const lines = k === "medicamentos" ? meds : campo(c, k).split("\n").filter((l) => l.trim());
        const small = lines.length > 4;
        return (
          <View key={k} wrap={false} style={{ borderTopWidth: 0.8, borderTopColor: TOKENS.inverse, paddingTop: 6, paddingBottom: 6, minHeight: z(small ? 38 : 46) }}>
            <Text style={{ fontFamily: FONT.body, fontWeight: 500, fontSize: z(10), color: TOKENS.muted }}>{f.rotulo}</Text>
            {lines.map((l, i) => <Text key={i} style={{ fontFamily: FONT.body, fontSize: z(small ? 10 : 12), lineHeight: 1.3, marginTop: i === 0 ? 4 : 1.5 }}>{l}</Text>)}
          </View>
        );
      })}
      <Box tone="soft" style={{ marginTop: 14, paddingVertical: 11 }}><Rich text={d.rodape} style={{ fontSize: 10.5 }} /></Box>
    </View>
  );
}

// ---------------------------------------------------------------- 17 informação e acompanhamento
function Contracapa({ c, d }: { c: Ctx; d: D }) {
  const z = useZoom();
  // nada fixo: tudo vem dos dados da própria clínica; em branco não aparece
  const p = c.profile, sign = [p?.professional ?? c.doc.profissional_nome, p?.professional ? p.registry : c.doc.profissional_registro].filter(Boolean).join(" · ");
  const em = (c.lib as { personalizado?: { em: string } }).personalizado?.em;
  const edited = em ? new Date(em).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" }) : null;
  return (
    <View>
      <Title size={29.1}>{d.titulo}</Title>
      <Box tone="dark" style={{ paddingVertical: 15, marginBottom: 18 }}><Rich text={d.faixa} style={{ color: TOKENS.white, fontWeight: 500, fontSize: z(13.8) }} /></Box>
      {p?.qr_link ? (
        <View style={{ alignItems: "center", marginBottom: 6 }}>
          <QrPdf text={p.qr_link} size={165} />
          {p.qr_caption ? <Rich text={p.qr_caption} style={{ marginTop: 6 }} /> : null}
        </View>
      ) : null}
      <View style={{ borderTopWidth: 0.8, borderTopColor: TOKENS.line, marginTop: 14, paddingTop: 14 }}>
        <Text style={{ fontFamily: FONT.body, fontWeight: 600, fontSize: 11.5, marginBottom: 4 }}>{c.clinicName}</Text>
        {sign ? <Text style={{ fontFamily: FONT.body, fontSize: 10, marginBottom: 4 }}>{sign}</Text> : null}
        {p?.specialties ? <Rich text={p.specialties} style={{ marginBottom: 4 }} /> : null}
        {[p?.contact, p?.site, p?.instagram].map((l, i) => (l ? <Text key={i} style={{ fontFamily: FONT.body, fontWeight: 600, fontSize: z(10.5), marginBottom: 4 }}>{l}</Text> : null))}
        <Rich text={d.atualizado} style={{ fontSize: z(10.1), color: TOKENS.muted }} />
        {edited ? <Rich text={`Texto personalizado por ${c.clinicName} em ${edited}.`} style={{ fontSize: z(10.1), color: TOKENS.muted }} /> : null}
      </View>
      <Rich text={d.referencias} style={{ fontSize: z(9.4), color: TOKENS.muted, marginTop: 16, lineHeight: 1.4 }} />
    </View>
  );
}

/** Escala do texto por página: leitura em letra grande como no guia original; as páginas densas (vacinas, meu plano, sinais) ficam menores para caber em uma folha. */
const ZOOM: Record<string, number> = { vacinas: 1.0, um_minuto_de_cuidado: 1.05, meu_plano_individual: 1.0, sinais_aumentam: 1.1, agua: 1.1, informacao_acompanhamento: 1.12 };

const RENDERERS: Record<string, (p: { c: Ctx; d: D }) => ReactElement> = {
  capa: Capa, o_que_e_ic: OQueEIc, formas_de_ic: Formas, causas: Causas, por_que_tratar: PorQueTratar, medicamentos: Medicamentos, peso_inchaco: PesoInchaco,
  agua: Agua, sinais_aumentam: SinaisAumentam, alimentacao_sal: AlimentacaoSal, exercicio: Exercicio, cuidar_do_coracao: Cuidar, vacinas: Vacinas,
  sinais_de_alerta: Alerta, um_minuto_de_cuidado: UmMinuto, meu_plano_individual: MeuPlano, informacao_acompanhamento: Contracapa,
};

/** Conteúdo da página de uma seção da biblioteca; null se o id não tem desenho (o validador já barra id fora da biblioteca). */
export function SectionPage({ c, id }: { c: Ctx; id: string }): ReactElement | null {
  const lib = c.lib.secoes.find((s) => s.id === id);
  const R = RENDERERS[id];
  if (!lib || !R) return null;
  return (
    <ZoomCtx.Provider value={ZOOM[id] ?? 1.2}>
      <R c={c} d={lib.dados} />
    </ZoomCtx.Provider>
  );
}

export const SECTION_IDS = Object.keys(RENDERERS);
