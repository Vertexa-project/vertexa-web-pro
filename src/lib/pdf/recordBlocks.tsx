/**
 * Seções do prontuário e do histórico de atendimentos (modelo 07 do cliente, Quadro #3180): caixa branca por seção com índice na cor da
 * clínica, linhas rótulo/valor, avaliação em painel preto ao lado das hipóteses, exames solicitados em grade numerada e combinados ao lado
 * do próximo retorno. Os blocos especiais valem pelo TÍTULO da seção; sem casar, a seção sai como lista comum (nada some).
 */
import { View } from "@react-pdf/renderer";

import { Text } from "./pdfText";
import { present } from "./dataRules";
import { MonoLabel } from "./blocks";
import { Panel, useBrand } from "./primitives";
import { FONT, RADIUS, SP, TOKENS } from "./theme";
import type { PdfSection } from "@/lib/clinical/pdfModel";

const L = (x: object): never => ({ lineHeight: 1.35, ...x }) as never;
const isAvaliacao = (t: string) => /^avalia[cç][aã]o\b/i.test(t.trim());
const isHipoteses = (t: string) => /hip[óo]teses/i.test(t);
const isExames = (t: string) => /exames solicitados/i.test(t);
const isCombinados = (t: string) => /combinados/i.test(t);
const isRetorno = (t: string) => /pr[óo]ximo retorno|^retorno\b/i.test(t);

const linesOf = (s: PdfSection): string[] => s.rows.flatMap((r) => r.lines);

function Rows({ s }: { s: PdfSection }) {
  return (
    <View>
      {s.rows.map((r, i) => (
        <View key={`${r.label}${i}`} style={{ flexDirection: "row", paddingVertical: 4.5, borderTopWidth: i === 0 ? 0 : 1, borderTopColor: TOKENS.line }} wrap={false}>
          <Text style={L({ width: 118, paddingRight: SP.md, fontSize: 8.2, color: TOKENS.muted })}>{r.label}</Text>
          <View style={{ flex: 1 }}>
            {r.lines.map((l, j) => (
              <Text key={j} style={L({ fontSize: 8.8 })}>{r.lines.length > 1 ? `· ${l}` : l}</Text>
            ))}
          </View>
        </View>
      ))}
    </View>
  );
}

function Box({ index, s, compact }: { index: string; s: PdfSection; compact?: boolean }) {
  const brand = useBrand();
  return (
    <View style={{ borderWidth: 1, borderColor: TOKENS.line, borderRadius: RADIUS.md, paddingVertical: 8, paddingHorizontal: 12, marginTop: compact ? 3 : SP.sm, backgroundColor: TOKENS.white }}>
      <View style={{ flexDirection: "row", alignItems: "baseline", marginBottom: 5 }} wrap={false}>
        {present(index) ? <Text style={L({ fontFamily: FONT.mono, fontSize: 7, color: brand.brandInk, marginRight: 7 })}>{index}</Text> : null}
        <Text style={L({ fontSize: 10.5 })}>{s.title}</Text>
      </View>
      <Rows s={s} />
    </View>
  );
}

function ExamGrid({ index, s }: { index: string; s: PdfSection }) {
  const brand = useBrand();
  const items = linesOf(s);
  return (
    <View style={{ borderWidth: 1, borderColor: TOKENS.line, borderRadius: RADIUS.md, padding: 12, marginTop: SP.sm }} wrap={false}>
      <View style={{ flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", marginBottom: 6 }}>
        <View style={{ flexDirection: "row", alignItems: "baseline" }}>
          <Text style={L({ fontFamily: FONT.mono, fontSize: 7, color: brand.brandInk, marginRight: 7 })}>{index}</Text>
          <Text style={L({ fontSize: 10.5 })}>{s.title}</Text>
        </View>
        <MonoLabel>{`${items.length} ${items.length === 1 ? "item" : "itens"}`}</MonoLabel>
      </View>
      <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
        {items.map((it, i) => (
          <View key={i} style={{ width: "25%", paddingRight: 3, paddingBottom: 3 }}>
            <View style={{ backgroundColor: TOKENS.panel, borderRadius: RADIUS.sm, padding: 7, minHeight: 36 }}>
              <Text style={L({ fontFamily: FONT.mono, fontSize: 6.4, color: TOKENS.muted })}>{String(i + 1).padStart(2, "0")}</Text>
              <Text style={L({ fontSize: 8.4 })}>{it}</Text>
            </View>
          </View>
        ))}
      </View>
    </View>
  );
}

/** Painel preto (avaliação, combinados) ao lado de painel cinza (hipóteses, retorno). */
function Pair({ left, right, leftIndex, rightIndex }: { left: PdfSection; right: PdfSection; leftIndex: string; rightIndex: string }) {
  return (
    <View style={{ flexDirection: "row", marginTop: SP.sm }} wrap={false}>
      <View style={{ flex: 1.5 }}>
        <Panel tone="black">
          <MonoLabel color={TOKENS.white}>{`${leftIndex} · ${left.title}`}</MonoLabel>
          <View style={{ marginTop: SP.sm }}>
            {linesOf(left).map((l, i) => (
              <Text key={i} style={L({ fontSize: 9.4, color: TOKENS.white, marginTop: i ? 3 : 0 })}>{l}</Text>
            ))}
          </View>
        </Panel>
      </View>
      <View style={{ flex: 1, marginLeft: 3 }}>
        <Panel tone="gray">
          <MonoLabel>{`${rightIndex} · ${right.title}`}</MonoLabel>
          <View style={{ marginTop: SP.sm }}>
            {linesOf(right).map((l, i) => (
              <Text key={i} style={L({ fontSize: i === 0 ? 13 : 8, fontWeight: i === 0 ? 300 : 400, color: i === 0 ? TOKENS.inverse : TOKENS.muted, marginTop: i ? 3 : 0 })}>{l}</Text>
            ))}
          </View>
        </Panel>
      </View>
    </View>
  );
}

/** Todas as seções do atendimento, numeradas 01, 02..., com os blocos especiais pelo título. */
export function RecordSections({ sections, startAt = 1 }: { sections: PdfSection[]; startAt?: number }) {
  const out: JSX.Element[] = [];
  const ix = (n: number) => String(n).padStart(2, "0");
  let n = startAt;
  for (let i = 0; i < sections.length; i++) {
    const s = sections[i]!;
    const next = sections[i + 1];
    if (isAvaliacao(s.title) && next && isHipoteses(next.title)) {
      out.push(<Pair key={s.title} left={s} right={next} leftIndex={ix(n)} rightIndex={ix(n + 1)} />);
      n += 2;
      i += 1;
    } else if (isCombinados(s.title) && next && isRetorno(next.title)) {
      out.push(<Pair key={s.title} left={s} right={next} leftIndex={ix(n)} rightIndex={ix(n + 1)} />);
      n += 2;
      i += 1;
    } else if (isExames(s.title)) {
      out.push(<ExamGrid key={s.title} index={ix(n)} s={s} />);
      n += 1;
    } else {
      out.push(<Box key={s.title} index={ix(n)} s={s} />);
      n += 1;
    }
  }
  return <View>{out}</View>;
}

/** "16/12/2026 09:15" e "16/12/2026 10:00" -> 45 (minutos); null se algum não vier no formato. */
export function minutesBetween(startBR: string | null | undefined, endBR: string | null | undefined): number | null {
  const p = (s: string | null | undefined) => {
    const m = /^(\d{2})\/(\d{2})\/(\d{4})\D+(\d{2}):(\d{2})/.exec(s ?? "");
    return m ? Date.UTC(Number(m[3]), Number(m[2]) - 1, Number(m[1]), Number(m[4]), Number(m[5])) : null;
  };
  const a = p(startBR);
  const b = p(endBR);
  if (a == null || b == null || b < a) return null;
  return Math.round((b - a) / 60000);
}
