/**
 * PDF do plano de consulta e retorno (#3428 C15). Desenha só o que está em `sections` (o que a tela aprovou): módulo sem dado
 * nem chega aqui, então não há página em branco. Um único bloco laranja (a capa).
 */
import { View } from "@react-pdf/renderer";

import { Hero, MonoLabel, WhitePanel } from "./blocks";
import type { PlanPdfContext } from "./PlanPdfs";
import { Text } from "./pdfText";
import { Document, Mosaic, Note, Panel, ReportShell, Section, useBrand } from "./primitives";
import { FONT, RADIUS, SP, TOKENS } from "./theme";
import type { PrintedSection } from "@/lib/domain/carePlan/types";
import { isoDateBRText } from "@/lib/domain/patientReminders";
import { milestoneRows, type MilestoneRow, type ReportMilestone } from "@/lib/domain/returnReport";

const L = (x: object): never => ({ lineHeight: 1.35, ...x }) as never;
const firstName = (full: string): string => full.trim().split(/\s+/)[0] ?? full;

/** "Nome: resto" ou "07:00 · resto": o começo em destaque. */
function Line({ text, first }: { text: string; first: boolean }) {
  const brand = useBrand();
  const m = /^([^:·]{1,48}?)(: | · )(.+)$/.exec(text);
  return (
    <View style={{ flexDirection: "row", paddingVertical: 4, borderTopWidth: first ? 0 : 1, borderTopColor: TOKENS.line }} wrap={false}>
      <View style={{ width: 4, height: 4, backgroundColor: brand.brand, marginRight: 7, marginTop: 4 }} />
      <Text style={L({ flex: 1, fontSize: 9.4 })}>
        {m ? <Text style={L({ fontWeight: 600 })}>{`${m[1]}${m[2] === ": " ? ": " : " · "}`}</Text> : null}
        {m ? m[3] : text}
      </Text>
    </View>
  );
}

function Body({ section }: { section: PrintedSection }) {
  return (
    <WhitePanel>
      {section.lines.map((l, i) => <Line key={i} text={l} first={i === 0} />)}
    </WhitePanel>
  );
}

function Timeline({ rows, emitted }: { rows: MilestoneRow[]; emitted: string }) {
  return (
    <View style={{ marginBottom: 3 }} wrap={false}>
      <Mosaic cols={Math.min(4, rows.length + 1)}>
        <Panel tone="black">
          <MonoLabel color={TOKENS.white}>Hoje</MonoLabel>
          <Text style={L({ fontFamily: FONT.body, fontWeight: 300, fontSize: 14, color: TOKENS.white, marginTop: 4 })}>{emitted}</Text>
          <Text style={L({ fontSize: 7.8, color: TOKENS.white })}>Plano aprovado</Text>
        </Panel>
        {rows.map((r, i) => (
          <Panel key={i} tone="gray">
            <MonoLabel>{r.when}</MonoLabel>
            <Text style={L({ fontFamily: FONT.body, fontWeight: 300, fontSize: 14, marginTop: 4 })}>{r.date}</Text>
            <Text style={L({ fontSize: 7.8, color: TOKENS.muted })}>{r.what}</Text>
          </Panel>
        ))}
      </Mosaic>
    </View>
  );
}

export interface CarePlanPdfProps {
  ctx: PlanPdfContext;
  sections: PrintedSection[];
  milestones: ReportMilestone[];
  professionalRegistry?: string | null;
}

export function CarePlanPdf({ ctx, sections, milestones, professionalRegistry }: CarePlanPdfProps) {
  const emitted = isoDateBRText(ctx.emittedIso);
  const rows = milestoneRows(milestones, ctx.emittedIso);
  const next = rows.find((r) => r.what === "Consulta de retorno") ?? rows[0];
  const goal = sections.find((s) => s.key === "capa")?.lines ?? [];
  const body = sections.filter((s) => s.key !== "capa");
  // cronograma com marcos e sem texto ainda é uma seção
  if (rows.length && !body.some((s) => s.key === "cronograma")) {
    const at = body.findIndex((s) => s.key === "rotina");
    body.splice(at < 0 ? body.length : at, 0, { key: "cronograma", title: "Cronograma e pendências", lines: [] });
  }
  const signer = [ctx.professionalName, professionalRegistry].filter(Boolean).join(" · ");

  return (
    <Document title={`Plano de consulta e retorno · ${ctx.patientName}`} author={ctx.clinicName} subject="Plano de consulta e retorno" creator="VERTEXA">
      <ReportShell
        brand={ctx.brand}
        eyebrow="Plano de consulta e retorno"
        patientName={ctx.patientName}
        identity={[
          { label: "Profissional", value: ctx.professionalName ?? "" },
          { label: "Paciente", value: ctx.patientName },
          { label: "Retorno", value: next?.date ?? "" },
          { label: "Aprovado em", value: emitted },
        ]}
        clinicName={ctx.clinicName}
        emittedAt={emitted}
        professional={ctx.professionalName}
        registry={professionalRegistry}
        footerLabel="Plano de consulta e retorno"
        heroNode={
          <Hero
            variant="brand"
            chip={`Plano de consulta e retorno · ${emitted}`}
            title={`${firstName(ctx.patientName)}, seu plano até o retorno.`}
            subtitle={goal.join(" ") || "O que vamos fazer até a próxima revisão."}
            card={next ? (
              <View style={{ backgroundColor: TOKENS.white, borderRadius: RADIUS.md, padding: 11, width: 150 }}>
                <MonoLabel>{next.what}</MonoLabel>
                <Text style={L({ fontFamily: FONT.body, fontWeight: 300, fontSize: 24, marginTop: 2 })}>{next.date.slice(0, 5)}</Text>
                <Text style={L({ fontSize: 7.8, color: TOKENS.muted })}>{`${next.date.slice(6)} · ${next.when}`}</Text>
              </View>
            ) : undefined}
          />
        }
      >
        {body.length > 1 ? (
          <Text style={L({ fontSize: 8, color: TOKENS.muted, marginTop: SP.md })}>{`Neste plano: ${body.map((s, i) => `${i + 1} ${s.title}`).join("   ")}`}</Text>
        ) : null}
        {body.map((s, i) => (
          // seção curta não parte entre páginas; a longa corre normalmente
          <View key={s.key} wrap={s.lines.length > 14}>
            <Section index={String(i + 1).padStart(2, "0")} title={s.title} />
            {s.key === "cronograma" && rows.length ? <Timeline rows={rows} emitted={emitted} /> : null}
            {s.lines.length ? <Body section={s} /> : null}
          </View>
        ))}
        <View style={{ marginTop: SP.md }} wrap={false}>
          <Note>
            {`Revisado por ${signer || "profissional responsável"}, em ${emitted}. Textos organizados pela VertexAI e revisados pela equipe. Este plano não substitui pedidos e receitas emitidos à parte: siga a receita se ela indicar outra dose ou horário.`}
          </Note>
        </View>
      </ReportShell>
    </Document>
  );
}
