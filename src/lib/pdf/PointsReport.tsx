/**
 * CARD DE PONTOS em PDF (Quadro #3428, C16): uma página, para quem pedir. Mesmo conteúdo do card do app e do painel,
 * pronto de public.patient_week_points. Sem dado, diz que falta registro; recado só o publicado por profissional.
 */
import { View } from "@react-pdf/renderer";
import { Text } from "./pdfText";

import { BigNumber, Document, Mosaic, Panel, ReportShell, type IdentityField, type ReportBrand } from "./primitives";
import { Hero, MonoLabel, WhitePanel } from "./blocks";
import { SP, TOKENS } from "./theme";
import { goalText, noteSignature, periodText, type WeekPoints } from "@/lib/domain/weekPoints";

export interface PointsReportData {
  patientName: string;
  goal: string | null;
  clinicName: string;
  emittedAt: string; // ex.: "02 de jul. de 2026"
  /** Identidade da clínica (logo e cor); null = marca Vertexa. */
  brand?: ReportBrand | null;
  points: WeekPoints;
}

const small = { fontSize: 8.8, lineHeight: 1.4 } as const;

function Value({ title, value, unit }: { title: string; value: number | string | null; unit?: string }) {
  return (
    <Panel tone="gray" title={title}>
      <View style={{ marginTop: SP.sm }}>
        {value === null ? <Text style={{ ...small, color: TOKENS.muted }}>Ainda não há registro suficiente.</Text> : <BigNumber value={String(value)} unit={unit} size={28} />}
      </View>
    </Panel>
  );
}

export function PointsReportDoc({ data }: { data: PointsReportData }) {
  const p = data.points;
  const identity: IdentityField[] = [
    { label: "Clínica", value: data.clinicName },
    { label: "Período", value: periodText(p) },
    { label: "Objetivo", value: data.goal ?? "" },
  ];
  return (
    <Document title={`Card de pontos · ${data.patientName}`} author={data.clinicName} subject="Card de pontos da semana" creator="VERTEXA">
      <ReportShell
        eyebrow="Card de pontos"
        patientName={data.patientName}
        identity={identity}
        clinicName={data.clinicName}
        emittedAt={data.emittedAt}
        footerLabel="Card de pontos"
        brand={data.brand ?? null}
        heroNode={<Hero variant="black" chip="Últimos 7 dias" title="Sua semana em pontos." subtitle={`Registros de ${periodText(p)}.`} />}
      >
        <View style={{ marginTop: SP.lg }}>
          <Mosaic cols={3}>
            <Value title="VRI" value={p.vri} unit="de 100" />
            <Value title="Sequência ativa" value={p.streak} unit={p.streak === 1 ? "dia" : "dias"} />
            <Value title="Metas cumpridas" value={p.goals_total ? p.goals_met : null} unit={`de ${p.goals_total}`} />
          </Mosaic>
          {p.goals.length ? (
            <View style={{ marginTop: 3 }}>
              <WhitePanel title="Metas da semana">
                {p.goals.map((g) => (
                  <View key={g.area} style={{ flexDirection: "row", justifyContent: "space-between", marginTop: 4 }}>
                    <Text style={{ ...small, fontWeight: 500 }}>{g.label}</Text>
                    <Text style={{ ...small, color: TOKENS.muted }}>{goalText(g)}</Text>
                  </View>
                ))}
                <Text style={{ fontSize: 7.8, lineHeight: 1.3, color: TOKENS.muted, marginTop: SP.md }}>Meta cumprida = 80% do previsto.</Text>
              </WhitePanel>
            </View>
          ) : null}
          <View style={{ flexDirection: "row", marginTop: 3 }} wrap={false}>
            <View style={{ flex: 1 }}>
              <Panel tone="gray">
                <MonoLabel color={TOKENS.muted}>Ponto forte</MonoLabel>
                <Text style={{ ...small, marginTop: SP.sm }}>{p.strong?.text ?? p.strong_empty ?? ""}</Text>
              </Panel>
            </View>
            <View style={{ flex: 1, marginLeft: 3 }}>
              <Panel tone="gray">
                <MonoLabel color={TOKENS.muted}>Para melhorar</MonoLabel>
                <Text style={{ ...small, marginTop: SP.sm }}>{p.improve?.text ?? p.improve_empty ?? ""}</Text>
              </Panel>
            </View>
          </View>
          {p.note ? (
            <View style={{ marginTop: 3 }}>
              <Panel tone="black">
                <Text style={{ fontSize: 10, fontWeight: 600, lineHeight: 1.3, color: TOKENS.white }}>Recado da sua equipe</Text>
                <Text style={{ fontSize: 7.8, lineHeight: 1.3, color: TOKENS.white }}>{noteSignature(p.note)}</Text>
                <Text style={{ fontSize: 10, lineHeight: 1.5, color: TOKENS.white, marginTop: SP.md }}>{p.note.body}</Text>
              </Panel>
            </View>
          ) : null}
        </View>
      </ReportShell>
    </Document>
  );
}
