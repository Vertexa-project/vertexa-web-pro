/**
 * PDF do relatório de retorno (Quadro #2660 · E5; layout do modelo 13 do cliente, Quadro #3180): herói laranja com a frase do paciente e o
 * cartão do próximo marco; ponto de partida com perda no período, peso atual e meta; exames com status; treino em tiles; alimentação e
 * suplementação em tabelas; próximos passos em datas. O conteúdo continua sendo o do rascunho editável (domain/returnReport): linhas
 * que não casam com o formato aparecem como lista comum.
 */
import { View } from "@react-pdf/renderer";
import type { ReactNode } from "react";

import { Text } from "./pdfText";
import { BigNumber, Document, Mosaic, Note, Panel, ReportShell, Section, Table, Tag, useBrand } from "./primitives";
import { Hero, MonoLabel, Meter, WhitePanel } from "./blocks";
import type { PlanPdfContext } from "./PlanPdfs";
import { present } from "./dataRules";
import { parseExams, parseMeals, parsePartida, parseSupplements, parseTraining, wayToGoal } from "./returnReportParse";
import { FONT, RADIUS, SP, TOKENS } from "./theme";
import { milestoneRows, sectionIsEmpty, type ReportMilestone, type ReportSection, type ReturnReportContent } from "@/lib/domain/returnReport";
import { isoDateBRText } from "@/lib/domain/patientReminders";

const L = (x: object): never => ({ lineHeight: 1.35, ...x }) as never;
const paragraphs = (t: string): string[] => t.split(/\n\s*\n/).map((p) => p.replace(/\s*\n\s*/g, " ").trim()).filter(Boolean);
const firstName = (full: string): string => full.trim().split(/\s+/)[0] ?? full;

function Bullets({ items }: { items: string[] }) {
  const brand = useBrand();
  return (
    <View>
      {items.map((it, i) => (
        <View key={i} style={{ flexDirection: "row", marginTop: i === 0 ? 0 : 4 }} wrap={false}>
          <View style={{ width: 4, height: 4, backgroundColor: brand.brand, marginRight: 7, marginTop: 4 }} />
          <Text style={L({ flex: 1, fontSize: 9.4 })}>{it}</Text>
        </View>
      ))}
    </View>
  );
}

function TextBlock({ s, items }: { s: ReportSection; items?: string[] }) {
  const paras = paragraphs(s.text);
  const list = items ?? s.items.map((i) => i.trim()).filter(Boolean);
  return (
    <WhitePanel>
      {paras.map((p, i) => (
        <Text key={i} style={L({ fontSize: 9.6, marginBottom: i < paras.length - 1 || list.length ? 5 : 0 })}>{p}</Text>
      ))}
      {list.length ? <Bullets items={list} /> : null}
    </WhitePanel>
  );
}

function SectionBox({ s, index, children }: { s: ReportSection; index: string; children: ReactNode }) {
  return (
    // Seção curta não parte entre páginas (vai inteira para a seguinte); a longa corre normalmente.
    <View wrap={s.items.length > 10 || s.text.length >= 900}>
      <Section index={index} title={s.title} desc={s.lead} />
      {children}
    </View>
  );
}

function Partida({ s, index }: { s: ReportSection; index: string }) {
  const f = parsePartida(s.items.map((i) => i.trim()).filter(Boolean));
  const way = wayToGoal(f);
  const paras = paragraphs(s.text);
  const hasFacts = f.weightNow || f.target || f.period || f.height || f.bmi;
  return (
    <SectionBox s={s} index={index}>
      {paras.length ? (
        <View style={{ marginBottom: 3 }}>
          <WhitePanel>
            {paras.map((p, i) => (
              <Text key={i} style={L({ fontSize: 9.6, marginBottom: i < paras.length - 1 ? 5 : 0 })}>{p}</Text>
            ))}
          </WhitePanel>
        </View>
      ) : null}
      {hasFacts ? (
        <Mosaic cols={3}>
          {f.period ? (
            <Panel tone="hero" title={f.period.kind === "perda" ? "Perda no período" : f.period.kind === "ganho" ? "Ganho no período" : "Variação no período"}>
              <View style={{ marginTop: SP.sm }}>
                <BigNumber value={`${f.period.kind === "perda" ? "\u2212" : f.period.kind === "ganho" ? "+" : ""}${f.period.delta.replace(/ kg$/, "")}`} unit="kg" size={34} onDark />
              </View>
              <Text style={L({ fontSize: 9.5, fontWeight: 500, color: TOKENS.white, marginTop: 5 })}>{`De ${f.period.from} kg (${f.period.fromDate.slice(0, 5)}) para ${f.period.to} kg (${f.period.toDate.slice(0, 5)})`}</Text>
            </Panel>
          ) : null}
          {f.weightNow ? (
            <Panel tone="gray" label="Peso atual">
              <View style={{ marginTop: 4 }}>
                <BigNumber value={f.weightNow.replace(/ kg$/, "")} unit="kg" size={26} />
              </View>
              {f.height || f.bmi ? <Text style={L({ fontSize: 7.8, color: TOKENS.muted, marginTop: 4 })}>{[f.height ? `Altura ${f.height}` : null, f.bmi ? `IMC ${f.bmi}` : null].filter(present).join(" · ")}</Text> : null}
            </Panel>
          ) : null}
          {f.target ? (
            <Panel tone="gray" label="Meta">
              <View style={{ marginTop: 4 }}>
                <BigNumber value={f.target.replace(/ kg$/, "")} unit="kg" size={26} />
              </View>
              {way ? (
                <View style={{ marginTop: SP.sm }}>
                  <Meter pct={way.pct} />
                  <Text style={L({ fontSize: 7.8, color: TOKENS.muted, marginTop: 3 })}>{`${way.pct}% do caminho · faltam ${String(way.remaining).replace(".", ",")} kg`}</Text>
                </View>
              ) : null}
            </Panel>
          ) : null}
        </Mosaic>
      ) : null}
      {f.rest.length ? (
        <View style={{ marginTop: 3 }}>
          <WhitePanel>
            <Bullets items={f.rest} />
          </WhitePanel>
        </View>
      ) : null}
    </SectionBox>
  );
}

function Exames({ s, index }: { s: ReportSection; index: string }) {
  const rows = parseExams(s.items.map((i) => i.trim()).filter(Boolean));
  const paras = paragraphs(s.text);
  return (
    <SectionBox s={s} index={index}>
      <WhitePanel>
        {paras.map((p, i) => (
          <Text key={i} style={L({ fontSize: 9.4, marginBottom: 5 })}>{p}</Text>
        ))}
        {rows.map((r, i) => (
          <View key={i} style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingVertical: 5, borderTopWidth: i === 0 && !paras.length ? 0 : 1, borderTopColor: TOKENS.line }} wrap={false}>
            <View style={{ flex: 1, paddingRight: SP.md }}>
              <Text style={L({ fontSize: 9, fontWeight: 500 })}>{r.name}</Text>
              {present(r.note) ? <Text style={L({ fontSize: 7.8, color: TOKENS.muted })}>{r.note}</Text> : null}
            </View>
            {r.status ? <Tag label={r.status === "recebido" ? "recebido" : "pendente"} tone={r.status === "pendente" ? "brand" : "gray"} /> : null}
          </View>
        ))}
      </WhitePanel>
    </SectionBox>
  );
}

function Treino({ s, index }: { s: ReportSection; index: string }) {
  const tiles = parseTraining(s.items.map((i) => i.trim()).filter(Boolean));
  const lettered = tiles.filter((t) => t.letter);
  const other = tiles.filter((t) => !t.letter).map((t) => t.line);
  return (
    <SectionBox s={s} index={index}>
      {s.text.trim() ? (
        <View style={{ marginBottom: 3 }}>
          <WhitePanel>
            <Text style={L({ fontSize: 9.4 })}>{paragraphs(s.text).join(" ")}</Text>
          </WhitePanel>
        </View>
      ) : null}
      {lettered.length ? (
        <Mosaic cols={Math.min(4, lettered.length)}>
          {lettered.slice(0, 8).map((t, i) => (
            <Panel key={i} tone="gray">
              <View style={{ alignSelf: "flex-start", backgroundColor: TOKENS.inverse, borderRadius: RADIUS.sm, paddingVertical: 2, paddingHorizontal: 6 }}>
                <Text style={L({ fontFamily: FONT.mono, fontWeight: 500, fontSize: 7.6, color: TOKENS.white })}>{t.letter}</Text>
              </View>
              <Text style={L({ fontSize: 9, fontWeight: 500, marginTop: 5 })}>{t.name}</Text>
              {t.exercises ? <Text style={L({ fontSize: 7.8, color: TOKENS.muted, marginTop: 2 })}>{t.exercises}</Text> : null}
            </Panel>
          ))}
        </Mosaic>
      ) : null}
      {other.length ? (
        <View style={{ marginTop: 3 }}>
          <WhitePanel>
            <Bullets items={other} />
          </WhitePanel>
        </View>
      ) : null}
    </SectionBox>
  );
}

function Alimentacao({ s, index }: { s: ReportSection; index: string }) {
  const rows = parseMeals(s.items.map((i) => i.trim()).filter(Boolean));
  return (
    <SectionBox s={s} index={index}>
      {s.text.trim() ? (
        <View style={{ marginBottom: 3 }}>
          <WhitePanel>
            <Text style={L({ fontSize: 9.4 })}>{paragraphs(s.text).join(" ")}</Text>
          </WhitePanel>
        </View>
      ) : null}
      {rows.length ? (
        <WhitePanel>
          <Table
            columns={[
              { key: "name", label: "Refeição", flex: 1.4 },
              { key: "time", label: "Hora", flex: 0.7, mono: true },
              { key: "body", label: "Alimentos", flex: 3 },
              { key: "kcal", label: "Energia", flex: 1, align: "right", mono: true },
            ]}
            rows={rows.map((r) => ({ name: r.name, time: r.time ?? "", body: r.body, kcal: r.kcal ?? "" }))}
          />
        </WhitePanel>
      ) : null}
    </SectionBox>
  );
}

function Suplementos({ s, index }: { s: ReportSection; index: string }) {
  const rows = parseSupplements(s.items.map((i) => i.trim()).filter(Boolean));
  return (
    <SectionBox s={s} index={index}>
      <WhitePanel>
        <Table
          columns={[
            { key: "name", label: "Nome", flex: 2 },
            { key: "dose", label: "Dose", flex: 1.2, mono: true },
            { key: "when", label: "Quando", flex: 1.8 },
            { key: "note", label: "Observação", flex: 2 },
          ]}
          rows={rows.map((r) => ({ name: r.name, dose: r.dose, when: r.when, note: r.note }))}
        />
      </WhitePanel>
    </SectionBox>
  );
}

export interface ReturnReportPdfProps {
  ctx: PlanPdfContext;
  content: ReturnReportContent;
  milestones: ReportMilestone[];
  professionalRegistry?: string | null;
}

export function ReturnReportPdf({ ctx, content, milestones, professionalRegistry }: ReturnReportPdfProps) {
  const sections = content.sections.filter((s) => s.include && (s.key === "proximos" || !sectionIsEmpty(s)));
  const rows = milestoneRows(milestones, ctx.emittedIso);
  const proximos = sections.find((s) => s.key === "proximos");
  const others = sections.filter((s) => s.key !== "proximos");
  const emitted = isoDateBRText(ctx.emittedIso);
  const partida = content.sections.find((s) => s.key === "partida");
  const goalLine = paragraphs(partida?.text ?? "")[0]?.replace(/^Objetivo:\s*/i, "") ?? "";
  const next = rows[0];
  const idx = (n: number) => String(n).padStart(2, "0");
  const label: Record<string, string> = { partida: "Ponto de partida", exames: "Exames", condutas: "Condutas", treino: "Treino", alimentacao: "Alimentação", suplementos: "Suplementação" };

  return (
    <Document title={`Relatório de retorno · ${ctx.patientName}`} author={ctx.clinicName} subject="Relatório de retorno" creator="VERTEXA">
      <ReportShell
        brand={ctx.brand}
        eyebrow="Relatório de retorno"
        patientName={ctx.patientName}
        identity={[
          { label: "Profissional", value: ctx.professionalName ?? "" },
          { label: "Paciente", value: ctx.patientName },
          { label: "Objetivo", value: goalLine },
          { label: "Emitido em", value: emitted },
        ]}
        clinicName={ctx.clinicName}
        emittedAt={emitted}
        professional={ctx.professionalName}
        registry={professionalRegistry}
        footerLabel="Relatório de retorno"
        heroNode={
          <Hero
            variant="brand"
            chip={`Relatório de retorno · emitido em ${emitted}`}
            title={`${firstName(ctx.patientName)}, seu próximo passo.`}
            subtitle="Onde você está agora, o que está em uso e o que fazer até o retorno."
            card={
              next ? (
                <View style={{ backgroundColor: TOKENS.white, borderRadius: RADIUS.md, padding: 11, width: 150 }}>
                  <MonoLabel>Próximo marco</MonoLabel>
                  <Text style={L({ fontFamily: FONT.body, fontWeight: 300, fontSize: 24, marginTop: 2 })}>{next.date.slice(0, 5)}</Text>
                  <Text style={L({ fontSize: 7.8, color: TOKENS.muted })}>{`${next.what} · ${next.date.slice(6)}`}</Text>
                  <Text style={L({ fontSize: 7.8, color: TOKENS.muted })}>{next.when}</Text>
                </View>
              ) : undefined
            }
          />
        }
      >
        {others.map((s, i) => (
          <View key={s.key} style={{ marginTop: 0 }}>
            {s.key === "partida" ? <Partida s={s} index={`${idx(i + 1)} · ${label.partida}`} /> : null}
            {s.key === "exames" ? <Exames s={s} index={`${idx(i + 1)} · ${label.exames}`} /> : null}
            {s.key === "treino" ? <Treino s={s} index={`${idx(i + 1)} · ${label.treino}`} /> : null}
            {s.key === "alimentacao" ? <Alimentacao s={s} index={`${idx(i + 1)} · ${label.alimentacao}`} /> : null}
            {s.key === "suplementos" ? <Suplementos s={s} index={`${idx(i + 1)} · ${label.suplementos}`} /> : null}
            {s.key === "condutas" ? (
              <SectionBox s={s} index={`${idx(i + 1)} · ${label.condutas}`}>
                <TextBlock s={s} />
              </SectionBox>
            ) : null}
          </View>
        ))}
        {proximos || rows.length ? (
          <View wrap={false}>
            <Section index={`${idx(others.length + 1)} · Próximos passos`} title="Seus próximos passos" desc={rows.length ? "Você recebe um lembrete no app antes de cada data." : (proximos?.lead ?? "O que vem pela frente.")} />
            {proximos && (proximos.text.trim() || proximos.items.some((i) => i.trim())) ? (
              <View style={{ marginBottom: 3 }}>
                <TextBlock s={proximos} />
              </View>
            ) : null}
            {rows.length ? (
              <Mosaic cols={Math.min(4, rows.length + 1)}>
                <Panel tone="black">
                  <MonoLabel color={TOKENS.white}>Hoje</MonoLabel>
                  <Text style={L({ fontFamily: FONT.body, fontWeight: 300, fontSize: 14, color: TOKENS.white, marginTop: 4 })}>{emitted}</Text>
                  <Text style={L({ fontSize: 7.8, color: TOKENS.white })}>Relatório emitido</Text>
                </Panel>
                {rows.slice(0, 7).map((r, i) => (
                  <Panel key={i} tone="gray">
                    <MonoLabel>{r.when}</MonoLabel>
                    <Text style={L({ fontFamily: FONT.body, fontWeight: 300, fontSize: 14, marginTop: 4 })}>{r.date}</Text>
                    <Text style={L({ fontSize: 7.8, color: TOKENS.muted })}>{r.what}</Text>
                  </Panel>
                ))}
              </Mosaic>
            ) : null}
            <View style={{ marginTop: SP.md }}>
              <Note>
                {`${[ctx.professionalName, professionalRegistry].filter(Boolean).join(" · ")}${ctx.professionalName ? ". " : ""}Plano de acompanhamento individual e confidencial; não substitui pedidos e receitas emitidos separadamente.${rows.length ? " Se precisar remarcar, fale com a sua equipe." : ""}`}
              </Note>
            </View>
          </View>
        ) : null}
      </ReportShell>
    </Document>
  );
}
