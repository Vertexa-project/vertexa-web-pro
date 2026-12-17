/**
 * Blocos dos documentos clínicos no modelo do cliente (Quadro #3180, parte 4): painéis do paciente (nome, nascimento, idade, emissão),
 * caixa de texto, cartões de item da receita e linhas rotuladas do relatório. Papel branco; tudo na cor da clínica pelo contexto da marca.
 */
import type { ReactNode } from "react";
import { View } from "@react-pdf/renderer";

import { Text } from "./pdfText";
import { ageLabel, ageYears, birthDateIssue, fmtDateBR, labeledParagraphs, present } from "./dataRules";
import { MonoLabel } from "./blocks";
import { Mosaic, Note, Panel, useBrand } from "./primitives";
import { FONT, RADIUS, SP, TOKENS } from "./theme";

const L = (x: object): never => ({ lineHeight: 1.35, ...x }) as never;

/** Paciente | Nascimento | Idade | Emissão (4 painéis cinza); campo sem dado some. Aviso de nascimento fora do esperado, quando houver. */
export function PatientPanels({ name, birthIso, refIso, emission, extra }: { name: string; birthIso: string | null | undefined; refIso: string; emission: string; extra?: { label: string; value: string } | null }) {
  const age = ageLabel(ageYears(birthIso, refIso));
  const issue = birthDateIssue(birthIso, refIso);
  const cells: Array<{ label: string; value: string | null }> = [
    { label: "Paciente", value: name },
    { label: "Nascimento", value: issue ? null : fmtDateBR(birthIso) },
    { label: "Idade", value: issue ? null : age },
    extra ? { label: extra.label, value: extra.value } : { label: "Emissão", value: emission },
  ];
  const shown = cells.filter((c) => present(c.value));
  return (
    <View style={{ marginTop: SP.md }}>
      <Mosaic cols={shown.length}>
        {shown.map((c) => (
          <Panel key={c.label} tone="gray">
            <MonoLabel>{c.label}</MonoLabel>
            <Text style={L({ fontFamily: c.label === "Paciente" ? FONT.body : FONT.mono, fontWeight: c.label === "Paciente" ? 500 : 400, fontSize: c.label === "Paciente" ? 9.6 : 8.8, marginTop: 3 })}>{c.value ?? ""}</Text>
          </Panel>
        ))}
      </Mosaic>
      {issue ? (
        <View style={{ marginTop: 3 }}>
          <Note>{issue}</Note>
        </View>
      ) : null}
    </View>
  );
}

/** Caixa branca com filete: texto do documento (atestado, declaração). `label` mono no topo, quando houver. */
export function TextBox({ label, children }: { label?: string | null; children: ReactNode }) {
  const brand = useBrand();
  return (
    <View style={{ borderWidth: 1, borderColor: TOKENS.line, borderRadius: RADIUS.md, padding: 14, marginTop: SP.lg }}>
      {present(label) ? <View style={{ marginBottom: SP.sm }}><MonoLabel color={brand.brandInk}>{label}</MonoLabel></View> : null}
      {children}
    </View>
  );
}

/** Corpo em parágrafos (um Text por parágrafo, sem linha vazia na fonte padrão). */
export function BodyText({ text, size = 10, justify = false }: { text: string; size?: number; justify?: boolean }) {
  const parts = text.split(/\n[ \t]*\n+/).map((t) => t.replace(/\s*\n\s*/g, " ").trim()).filter(Boolean);
  return (
    <View>
      {parts.map((p, i) => (
        <Text key={i} style={L({ fontSize: size, lineHeight: 1.55, marginBottom: i < parts.length - 1 ? 7 : 0, ...(justify ? { textAlign: "justify" } : {}) })}>{p}</Text>
      ))}
    </View>
  );
}

/** Relatório clínico: "Rótulo: texto" vira linha com rótulo mono à esquerda; sem rótulo, parágrafo comum. */
export function LabeledText({ text }: { text: string }) {
  const brand = useBrand();
  const rows = labeledParagraphs(text);
  return (
    <View>
      {rows.map((r, i) => (
        <View key={i} style={{ flexDirection: "row", paddingVertical: 5, borderTopWidth: i === 0 ? 0 : 1, borderTopColor: TOKENS.line }} wrap={false}>
          {r.label ? <View style={{ width: 62 }}><MonoLabel color={brand.brandInk}>{r.label}</MonoLabel></View> : null}
          <Text style={L({ flex: 1, fontSize: 9.4, lineHeight: 1.5 })}>{r.text}</Text>
        </View>
      ))}
    </View>
  );
}

/** Cartão de item da receita: número na cor da clínica, nome, dose e posologia; quantidade num chip preto à direita. */
export function PrescriptionCard({ n, name, detail, quantity }: { n: number; name: string; detail: string | null; quantity: string | null }) {
  const brand = useBrand();
  return (
    <View style={{ flexDirection: "row", alignItems: "center", backgroundColor: TOKENS.panel, borderRadius: RADIUS.md, padding: 11, marginTop: 3 }} wrap={false}>
      <View style={{ width: 20, height: 20, borderRadius: RADIUS.sm, backgroundColor: brand.brandBg, alignItems: "center", justifyContent: "center", marginRight: SP.md }}>
        <Text style={L({ fontFamily: FONT.mono, fontWeight: 500, fontSize: 7.6, color: TOKENS.white })}>{String(n).padStart(2, "0")}</Text>
      </View>
      <View style={{ flex: 1, paddingRight: SP.md }}>
        <Text style={L({ fontSize: 10.5, fontWeight: 500 })}>{name}</Text>
        {present(detail) ? <Text style={L({ fontSize: 8.4, color: TOKENS.muted })}>{detail}</Text> : null}
      </View>
      {present(quantity) ? (
        <View style={{ backgroundColor: TOKENS.inverse, borderRadius: RADIUS.sm, paddingVertical: 3, paddingHorizontal: 8 }}>
          <Text style={L({ fontFamily: FONT.mono, fontSize: 7.8, color: TOKENS.white })}>{quantity}</Text>
        </View>
      ) : null}
    </View>
  );
}
