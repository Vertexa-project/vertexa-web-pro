// @vitest-environment node
/**
 * Regras dos PDFs conferidas no arquivo gerado (Quadro #3180, D228): leem o PDF com o pdfjs, como um leitor de verdade, e não o modelo.
 * Cobrem cor da clínica em todos os documentos, palavra partida, travessão, fonte padrão (Helvetica), faixa de demonstração, assinatura
 * do pedido de exames, VRI com cobertura, pesagem inconsistente e série vazia do treino.
 */
import { describe, expect, it, vi } from "vitest";
import { Document, Page } from "@react-pdf/renderer";

vi.hoisted(() => {
  process.env.PDF_PREVIEW_BRAND = "#0E7490"; // cor da clínica de teste (azul-petróleo); lida pelas fixtures
});

import type { DocFull } from "@/lib/api/clinicalDocs";
import type { IssuedExamBlock } from "@/lib/domain/examRequest";
import { PatientDocumentPdf } from "./PatientDocumentPdf";
import { ClinicalDocumentPdf } from "./ClinicalDocumentPdf";
import { ClosingPdf } from "./ClosingPdf";
import { EvolutionReportDoc } from "./EvolutionReport";
import { ExamRequestPdf } from "./ExamRequestPdf";
import { PointsReportDoc } from "./PointsReport";
import { NutritionPlanPdf, WorkoutPlanPdf } from "./PlanPdfs";
import { fontSafe, Text } from "./pdfText";
import { brandTokens, contrastRatio, TOKENS } from "./theme";
import { PREVIEW_DOCS } from "./preview/documents";
import { registerDiskFonts } from "./preview/diskFonts";
import { inspectPdf, renderBytes } from "./preview/pdfInspect";
import * as F from "./preview/fixtures";

registerDiskFonts();

const CLINIC = "#0E7490";
const ORANGE = "#FF4D1F";
const allLines = (pages: Awaited<ReturnType<typeof inspectPdf>>) => pages.flatMap((p) => p.lines);
/** Texto da página como lido em sequência: os itens do pdfjs vêm em pedaços, então junta e normaliza espaços. */
const flat = (pages: Awaited<ReturnType<typeof inspectPdf>>) => allLines(pages).join(" ").replace(/\s+/g, " ");
const render = async (el: unknown) => inspectPdf(await renderBytes(el));
const words = (text: string) => text.split(/\s+/).map((w) => w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "")).filter(Boolean);

describe("cor da clínica em todos os PDFs", () => {
  it("cada documento do painel usa a cor cadastrada e nenhum sai com o laranja fixo", async () => {
    for (const d of PREVIEW_DOCS) {
      const pages = await render(d.element());
      const fills = new Set(pages.flatMap((p) => [...p.fills]));
      expect(fills.has(CLINIC), `${d.name} sem a cor da clínica`).toBe(true);
      expect(fills.has(ORANGE), `${d.name} com laranja fixo`).toBe(false);
    }
  }, 240000);

  it("sem cor cadastrada, o laranja Vertexa (#FF4D1F) vale em receita, pedido de exames, pontos e fechamento", async () => {
    const docs = [
      <ClinicalDocumentPdf key="r" doc={F.DOC_RECEITA} />,
      <ExamRequestPdf key="e" doc={F.DOC_EXAMES} blocks={F.EXAM_BLOCKS} />,
      <PointsReportDoc key="p" data={{ ...F.pointsData(), brand: null }} />,
      <ClosingPdf key="c" period="2026-11" rows={F.CLOSING_ROWS} totals={F.CLOSING_TOTALS} />,
    ];
    for (const el of docs) {
      const fills = new Set((await render(el)).flatMap((p) => [...p.fills]));
      expect(fills.has(ORANGE), String(el.key)).toBe(true);
      expect(fills.has(CLINIC), String(el.key)).toBe(false);
    }
  }, 120000);

  it("cor clara demais para texto branco: só o fundo do bloco escurece (4,5:1); sem cor, #FF4D1F exato", async () => {
    const yellow = "#FFE600";
    const t = brandTokens(yellow);
    expect(t.brand).toBe(yellow);
    expect(contrastRatio(t.brandBg, TOKENS.white)).toBeGreaterThanOrEqual(4.5);
    expect(t.brandBg).not.toBe(yellow);
    expect(brandTokens(null).brandBg).toBe(ORANGE);
    expect(brandTokens("#0E7490").brandBg).toBe(CLINIC); // já passa: não escurece
    const fills = new Set((await render(<ClinicalDocumentPdf doc={F.DOC_RECEITA} brand={{ logoUri: null, color: yellow }} />)).flatMap((p) => [...p.fills]));
    expect(fills.has(t.brandBg)).toBe(true);
    expect(fills.has(yellow)).toBe(false);
  }, 60000);
});

describe("texto corrido", () => {
  const SOURCE = [
    "Bioimpedanciometria elétrica para análise da composição corporal, preferencialmente multifrequencial e segmentar",
    "Paciente em acompanhamento para tratamento de redução de gordura corporal com objetivo de emagrecimento. Exame indicado para avaliação inicial e acompanhamento da composição corporal, monitorização da preservação de massa magra durante o emagrecimento e orientação dos ajustes nutricionais e do treinamento físico. Peso registrado no atendimento recente.",
    "Realizar preferencialmente no mesmo aparelho e em horário semelhante nas avaliações subsequentes",
    "Aguardar pelo menos 3 horas após a última refeição, conforme protocolo do serviço",
    "Manter hidratação habitual, evitando desidratação ou ingestão excessiva de líquidos imediatamente antes",
    "Realizar antes do treino e após recuperação do exercício anterior; evitar treino intenso nas 24-48 horas anteriores, respeitando eventual intervalo maior recomendado pelo serviço",
    "Esvaziar a bexiga antes da avaliação",
    "Usar roupas leves e seguir as orientações para contato adequado das mãos e dos pés com os eletrodos",
    "Não suspender medicamentos por conta própria. Levar resultados anteriores para comparação",
  ];
  const BLOCK: IssuedExamBlock = {
    position: 1, title: "Bioimpedância (composição corporal)", requests: SOURCE[0]!, justification: SOURCE[1]!,
    cids: [{ code: "E66.9", label: "Obesidade não especificada" }], orientations: SOURCE.slice(2),
  };
  const vocab = new Set(words([...SOURCE, "Bioimpedância (composição corporal)", "Obesidade não especificada"].join(" ")));

  it("nenhuma palavra sai partida no pedido de exames ('E xame', 'm assa', 'r itmo')", async () => {
    const pages = await render(<ExamRequestPdf doc={F.DOC_EXAMES} blocks={[BLOCK]} brand={{ logoUri: null, color: CLINIC }} />);
    const body = allLines(pages).join("\n");
    expect(body).not.toMatch(/\bE xame|\bm assa|\br itmo/);
    // toda palavra do texto do pedido, lida do arquivo, existe inteira no texto de origem
    const wanted = new Set(words(SOURCE.join(" ")));
    const found = words(allLines(pages).filter((l) => SOURCE.some((s) => s.includes(l.trim().slice(0, 12)) || s.includes(l.trim().slice(-12)))).join(" "));
    for (const w of found) expect(vocab.has(w) || wanted.has(w), `palavra partida: "${w}"`).toBe(true);
  }, 60000);

  it("o Text da casca nunca parte palavra em larguras variadas, inclusive com o recado do Relatório de Pontos", async () => {
    const msg = "Parabéns! Sua adesão está excelente e a consistência aparece nos seus números. Continue nesse ritmo até o retorno, você está no caminho certo. Exame de massa corporal.";
    const { Document, Page, View } = await import("@react-pdf/renderer");
    const els = [];
    for (let w = 180; w < 330; w += 6) els.push(<View key={w} style={{ width: w, marginBottom: 4 }}><Text style={{ fontSize: 8.4 }}>{msg}</Text></View>);
    const pages = await render(<Document><Page size="A4" style={{ fontFamily: "Geist", padding: 20 }}>{els}</Page></Document>);
    const v = new Set(words(msg));
    for (const l of allLines(pages)) for (const w of words(l)) expect(v.has(w), `palavra partida: "${w}" em "${l}"`).toBe(true);
  }, 60000);

  it("fontSafe troca o que o Geist não tem e tira o travessão do texto vindo do banco", () => {
    expect(fontSafe("≈ 1.610 kcal/dia")).toBe("~ 1.610 kcal/dia");
    expect(fontSafe("E66.9 — Obesidade")).toBe("E66.9 · Obesidade");
    expect(fontSafe("Ótimo 👍 resultado")).toBe("Ótimo resultado");
    expect(fontSafe("24–48 horas × 3")).toBe("24–48 horas × 3");
  });

  it("fontSafe: NBSP e outros espaços viram espaço comum; invisíveis e controles saem; CR/LS viram \\n (causa da palavra partida na borda, D230)", () => {
    expect(fontSafe("Exame\u00a0indicado para\u202favaliação\u2009inicial\u3000final")).toBe("Exame indicado para avaliação inicial final");
    expect(fontSafe("ma\u200bgra\u00ad du\u2060rante\ufeff o\u200e treino")).toBe("magra durante o treino");
    expect(fontSafe("linha 1\r\nlinha 2\u2028linha 3\tcol")).toBe("linha 1\nlinha 2\nlinha 3 col");
    expect(fontSafe("fim\u2024 e\uff0e")).toBe("fim. e.");
    expect(fontSafe("a   b \n c")).toBe("a b\nc");
  });
  it("todo caractere que o fontSafe deixa passar existe no Geist e no Geist Mono (cmap das fontes embutidas)", async () => {
    const { readFileSync } = await import("node:fs");
    const cmapOf = (file: string): Set<number> => {
      // TTF: tabela de tabelas (12 bytes de cabeçalho + 16 por tabela). Lê o cmap formato 4 (3,1) e 12.
      const b = readFileSync(`src/assets/fonts/${file}`);
      const n = b.readUInt16BE(4);
      for (let i = 0; i < n; i++) {
        const o = 12 + 16 * i;
        if (b.toString("latin1", o, o + 4) !== "cmap") continue;
        const off = b.readUInt32BE(o + 8);
        const raw = b.subarray(off, off + b.readUInt32BE(o + 12));
        const set = new Set<number>();
        const nt = raw.readUInt16BE(2);
        for (let t = 0; t < nt; t++) {
          const so = raw.readUInt32BE(4 + 8 * t + 4);
          if (raw.readUInt16BE(so) !== 4) continue;
          const segX2 = raw.readUInt16BE(so + 6), seg = segX2 / 2;
          const endO = so + 14, startO = endO + segX2 + 2;
          for (let k = 0; k < seg; k++) {
            const e = raw.readUInt16BE(endO + 2 * k), st = raw.readUInt16BE(startO + 2 * k);
            if (e !== 0xffff) for (let c = st; c <= e; c++) set.add(c);
          }
        }
        return set;
      }
      return new Set();
    };
    const sets = ["geist-latin-400-normal.ttf", "geist-latin-600-normal.ttf", "geist-mono-latin-400-normal.ttf"].map(cmapOf);
    let probe = "";
    for (let c = 0; c < 0x3000; c++) probe += String.fromCodePoint(c);
    probe += "😀✓≈→—€™ﬁ½²Ａ";
    for (const ch of fontSafe(probe)) {
      if (ch === "\n") continue; // o \n existe no cmap (aponta ao espaço), mas não pelo formato 4 lido acima
      for (const set of sets) expect(set.has(ch.codePointAt(0)!), `U+${ch.codePointAt(0)!.toString(16)} fora do cmap`).toBe(true);
    }
  });
});

describe("todos os PDFs: sem travessão, sem null, sem Helvetica", () => {
  it("texto e fontes de cada documento do painel", async () => {
    for (const d of PREVIEW_DOCS) {
      const bytes = await renderBytes(d.element());
      const pages = await inspectPdf(bytes);
      const text = allLines(pages).join("\n");
      expect(text, `${d.name}: travessão`).not.toContain("—");
      expect(text, `${d.name}: null/undefined`).not.toMatch(/\b(null|undefined)\b/);
      for (const f of new Set(pages.flatMap((p) => [...p.fonts]))) expect(f, `${d.name}: fonte`).toMatch(/^Geist/);
      expect(Buffer.from(bytes).toString("latin1"), `${d.name}: Helvetica embutida`).not.toContain("Helvetica");
    }
  }, 240000);
});

describe("receita e documentos clínicos", () => {
  const demo: DocFull = { ...F.DOC_RECEITA, is_demo: true };
  it("a faixa de demonstração fica em fluxo, acima do título, sem cobrir nada", async () => {
    const pages = await render(<ClinicalDocumentPdf doc={demo} brand={{ logoUri: null, color: CLINIC }} />);
    const items = pages[0]!.items;
    const band = items.find((i) => i.str.startsWith("DEMONSTRAÇÃO,")); // faixa (o rodapé e a marca d'água não começam assim)
    const title = items.find((i) => i.str.trim() === demo.title);
    expect(band, "faixa").toBeTruthy();
    expect(title, "título").toBeTruthy();
    expect(band!.y).toBeGreaterThan(title!.y + title!.h); // faixa acima do título, sem sobrepor
    expect(band!.y - title!.y).toBeGreaterThan(14);
  }, 60000);

  it("item da receita: o número fica numa coluna só dele e o nome nunca começa com ponto solto", async () => {
    const text = flat(await render(<ClinicalDocumentPdf doc={F.DOC_RECEITA} />));
    expect(text).toMatch(/(^| )01 Medicamento fictício A/);
    expect(text).toMatch(/(^| )02 Medicamento fictício B/);
    expect(text).not.toMatch(/(^| )\. Medicamento/);
    expect(text).not.toMatch(/·\s+(1\.\s+)?Medicamento/);
  }, 60000);

  it("etiqueta do tipo no topo: chip claro no papel branco (receita e pedido) e data na cor da clínica", async () => {
    const PANEL = TOKENS.panel.toUpperCase();
    for (const el of [<ClinicalDocumentPdf key="r" doc={F.DOC_RECEITA} brand={{ logoUri: null, color: CLINIC }} />, <ExamRequestPdf key="e" doc={F.DOC_EXAMES} blocks={F.EXAM_BLOCKS} brand={{ logoUri: null, color: CLINIC }} />]) {
      const fills = (await render(el))[0]!.fills;
      expect(fills.has(PANEL), `chip claro (${String(el.key)})`).toBe(true);
      expect(fills.has(CLINIC), `data na cor da clínica (${String(el.key)})`).toBe(true);
    }
  }, 60000);
});

describe("pedido de exames: assinatura", () => {
  const block = (n: number, extra = ""): IssuedExamBlock => ({
    position: 1, title: "Perfil lipídico", requests: "Colesterol total e frações, triglicerídeos.", justification: `Acompanhamento cardiometabólico.${extra}`,
    cids: [{ code: "E78.5", label: "Hiperlipidemia não especificada" }], orientations: Array.from({ length: n }, (_, i) => `Orientação número ${i + 1} para a realização do exame com preparo adequado do paciente.`),
  });
  const sign = (pages: Awaited<ReturnType<typeof inspectPdf>>, i: number) => pages[i]!.lines.some((l) => /^VTX-/.test(l.trim()));

  it("conteúdo curto ou médio cabe com a assinatura na 1ª página (sem página quase vazia)", async () => {
    for (const n of [2, 8]) {
      const pages = await render(<ExamRequestPdf doc={F.DOC_EXAMES} blocks={[block(n)]} />);
      expect(pages, `${n} orientações`).toHaveLength(1);
      expect(sign(pages, 0)).toBe(true);
    }
  }, 120000);

  it("conteúdo que não cabe quebra levando as últimas orientações junto da assinatura", async () => {
    const pages = await render(<ExamRequestPdf doc={F.DOC_EXAMES} blocks={[block(26)]} />);
    expect(pages.length).toBeGreaterThanOrEqual(2);
    const last = pages[pages.length - 1]!;
    expect(sign(pages, pages.length - 1)).toBe(true);
    expect(last.lines.filter((l) => /Orientação número/.test(l)).length).toBeGreaterThanOrEqual(2);
  }, 120000);
});

describe("VRI com cobertura nos PDFs", () => {
  it("Evolução: o VRI também traz a cobertura", async () => {
    const d = { ...F.evolutionData(), adherence: { score: 87, level: "alta", streak: 3, weeklyRate: 40, coverage: { daysWith: 5, days: 40 } } };
    const text = flat(await render(<EvolutionReportDoc data={d} />));
    expect(text).toContain("5 de 40 dias com registro");
    expect(text).not.toMatch(/\bAlta\b/);
  }, 60000);
});

describe("peso inconsistente no Relatório de Evolução", () => {
  it("regra do guia: 78,4 (08/07) e 68,9 (27/08) com × fora do traço, legenda, nota com data, peso e motivo; variação só com as validadas", async () => {
    const pts = [
      { date: "2026-05-29T10:00:00Z", weight: 70.8, source: "app" as const, method: null },
      { date: "2026-07-08T10:00:00Z", weight: 78.4, source: "app" as const, method: null },
      { date: "2026-08-17T10:00:00Z", weight: 78.4, source: "app" as const, method: null },
      { date: "2026-08-27T10:00:00Z", weight: 68.9, source: "app" as const, method: null },
    ];
    const d = { ...F.evolutionData(), weightPoints: pts, assessments: [], startWeight: 70.8, currentWeight: 68.9 };
    const text = flat(await render(<EvolutionReportDoc data={d} />));
    // Modelo do cliente: legenda "× Inconsistente" na curva e, na tabela de pesagens, linha com data, peso, status e motivo curto.
    expect(text).toMatch(/× Inconsistente/i);
    expect(text).toMatch(/08\/07\/2026\s+78,4 kg\s+App\s+INCONSISTENTE\s+\+7,6 kg · 40 d/);
    expect(text).toMatch(/27\/08\/2026\s+68,9 kg\s+App\s+INCONSISTENTE\s+−9,5 kg · 10 d/);
    expect(text).not.toMatch(/17\/08\/2026\s+78,4 kg\s+App\s+INCONSISTENTE/); // 80 dias depois de 70,8: 0,095 kg/dia, abaixo de 0,15, vale
    expect(text).not.toMatch(/volta à faixa/);
    expect(text).toMatch(/2 inconsistentes/); // painel Qualidade dos dados
    expect(text).toMatch(/\+7,6 kg/); // variação 70,8 -> 78,4 (17/08) só com as validadas
  }, 60000);
});

describe("treino", () => {
  it("séries e repetições sempre '4 × 8' e exercício sem séries não gera '1 × — — —'", async () => {
    const pages = await render(<WorkoutPlanPdf ctx={F.planCtx()} title="Ficha" goal="Teste" days={F.WORKOUT_DAYS} />);
    const lines = allLines(pages);
    expect(lines).toContain("4 × 8");
    expect(lines.some((l) => /\d×\d/.test(l))).toBe(false);
    expect(lines.some((l) => /×\s*[—–-]|[—–-]\s*×|^\s*1 ×\s*$/.test(l))).toBe(false);
    const flat = lines.join("\n");
    expect(flat).toContain("Alongamento final");
  }, 60000);
});

describe("segundo PDF da mesma sessão (cache de glifo do fontkit, Quadro #3180 D232)", () => {
  it("o ponto final continua no texto e a quebra não parte palavra depois de outro PDF já gerado", async () => {
    const T =
      "Paciente em acompanhamento para tratamento de redução de gordura corporal, com objetivo de emagrecimento. Exame indicado para avaliação inicial e acompanhamento da composição corporal, monitorização da preservação de massa magra durante o emagrecimento e orientação dos ajustes nutricionais e do treinamento físico. Medida recente de peso registrada em 16/10/2026 foi 70,3 kg.";
    // 1º PDF da sessão, sem ponto e com reticências: o "…" (composto de 3 pontos) é embutido e o subset pede o glifo do ponto sem caractere.
    for (const w of [300, 400, 500, 600]) {
      await render(<Document><Page size="A4" style={{ fontFamily: "Geist", fontWeight: w }}><Text>Primeiro documento inicial…</Text></Page></Document>);
    }
    await render(<Document><Page size="A4" style={{ fontFamily: "GeistMono" }}><Text>Primeiro inicial…</Text></Page></Document>);
    const blocks = [{ ...F.EXAM_BLOCKS[0], justification: T }];
    const text = flat(await render(<ExamRequestPdf doc={F.DOC_EXAMES} blocks={blocks} />));
    expect(text).toContain("emagrecimento. Exame indicado");
    expect(text).toContain("físico. Medida recente");
    expect(text).toContain("E78.5");
    const ok = new Set(words(T));
    const justif = words(text.slice(text.indexOf("Paciente em"), text.indexOf("70,3 kg")));
    expect(justif.filter((w) => !ok.has(w))).toEqual([]);
  }, 120000);
});

// ============================================================================ partes 2 a 4 do Quadro #3180: o que o modelo do cliente pede
import { EncounterReportDoc } from "./EncounterReport";
import { HistoryPrintDoc } from "./HistoryPrint";
import { PatientReportDoc } from "./PatientReport";
import { CarePlanPdf } from "./CarePlanPdf";
import { editedSections, emptySections, fullSections, previewSections } from "./preview/carePlan";
import { buildPatientReportModel } from "./patientReportModel";
import { DEFAULT_MILESTONES } from "@/lib/domain/returnReport";

describe("parte 2: relatórios do paciente no modelo do cliente", () => {
  it("evolução: herói com a variação validada e o peso atual, mosaico VRI/gordura/qualidade, tabela de pesagens e fotos em página própria", async () => {
    const pages = await render(<EvolutionReportDoc data={F.evolutionData()} />);
    const t = flat(pages);
    expect(pages.length).toBe(3);
    expect(t).toMatch(/PESO ATUAL/i);
    expect(t).toMatch(/−3,1/);
    expect(t).toMatch(/No período, desde 21\/09\/2026 · variação validada/);
    expect(t).toMatch(/VRI\s*0 a 100/i);
    expect(t).toContain("Gordura corporal");
    expect(t).toContain("Qualidade dos dados");
    expect(t).toContain("Curva de peso");
    expect(flat([pages[1]!])).toContain("Peso e composição");
    expect(flat([pages[1]!])).toContain("Composição corporal");
    expect(flat([pages[2]!])).toContain("Fotos comparativas");
    expect(allLines(pages).some((l) => l.trim() === "INCONSISTENTE")).toBe(true);
  }, 120000);

  it("evolução: meta de peso 'atingida' que não faz sentido para o objetivo vira 'conferir', sem a palavra 'atingida' (problemas.csv)", async () => {
    const d = { ...F.evolutionData(), goal: "Melhora de composição corporal", targetWeight: 80 };
    const t = flat(await render(<EvolutionReportDoc data={d} />));
    expect(t).toMatch(/conferir meta/i);
    expect(t).toContain('Confira se a meta de peso faz sentido para o objetivo "Melhora de composição corporal" antes de enviar ao paciente.');
    expect(t).not.toMatch(/atingida/i);
    const loss = flat(await render(<EvolutionReportDoc data={{ ...F.evolutionData(), goal: "Emagrecimento", targetWeight: 80 }} />));
    expect(loss).toMatch(/atingida/i);
  }, 120000);

  it("evolução: método da avaliação ausente avisa que o % de gordura não é comparável e não mostra a variação em p.p.", async () => {
    const d = F.evolutionData();
    d.assessments = d.assessments.map((a, i) => (i === 0 ? { ...a, method: null as never } : a));
    const t = flat(await render(<EvolutionReportDoc data={d} />));
    expect(t).toContain("Método da avaliação não informado");
    expect(t).not.toMatch(/p\.p\. desde/);
    const ok = flat(await render(<EvolutionReportDoc data={F.evolutionData()} />));
    expect(ok).toMatch(/−2,5 p\.p\. desde 21\/09/);
  }, 120000);

  it("evolução: foto com data que não carregou avisa no PDF", async () => {
    const d = F.evolutionData();
    d.photos = d.photos!.map((p) => (p.afterUri === null ? { ...p, afterCaption: "07/12/2026" } : p));
    const t = flat(await render(<EvolutionReportDoc data={d} />));
    expect(t).toContain("Imagem indisponível");
    expect(t).toMatch(/1 foto com data não carregou/);
  }, 120000);

  it("relatório completo: seções em página própria, índice na ordem e sem seção sem dado", async () => {
    const model = buildPatientReportModel(F.patientRpc(), new Date("2026-12-16T12:00:00Z"));
    const pages = await render(<PatientReportDoc model={model} brand={{ logoUri: null, color: F.BRAND_COLOR }} photos={[{ label: "Frente", before: { uri: F.syntheticPhoto(205), caption: "21/09/2026" }, after: { uri: F.syntheticPhoto(190), caption: "07/12/2026" } }]} />);
    const t = flat(pages);
    for (const s of ["02 · PESO", "03 · HÁBITOS", "04 · TREINO E ADESÃO", "05 · ALIMENTAÇÃO", "06 · LINHA DO TEMPO", "07 · FOTOS"]) expect(t, s).toContain(s);
    expect(t).toContain("Hábitos e cobertura de dados");
    expect(t).toContain("Dias com registro por semana");
    expect(t).toContain("Origem dos dados deste relatório");
    expect(t).toContain("Cobertura geral");
    expect(pages.length).toBe(7);
    expect(t).not.toMatch(/Sem registros de/);
  }, 120000);

  it("card de pontos: uma página, com VRI, sequência, metas, ponto forte, a melhorar e o recado assinado", async () => {
    const pages = await render(<PointsReportDoc data={{ ...F.pointsData(), brand: { logoUri: null, color: F.BRAND_COLOR } }} />);
    const t = flat(pages);
    expect(pages.length).toBe(1);
    for (const s of ["Metas cumpridas", "Treinos consistentes: 14 de 16", "0 de 7 doses", "Recado da sua equipe", "15/12/2026"]) expect(t.toLowerCase(), s).toContain((s === "0 de 7 doses" ? "sem registro" : s).toLowerCase());
  }, 120000);

  it("card de pontos sem dado: diz que falta registro, sem 0%, sem elogio e sem recado", async () => {
    const d = F.pointsData();
    d.points = { ...d.points, vri: null, streak: null, goals: [], goals_met: 0, goals_total: 0, strong: null, strong_empty: "Ainda não há registro suficiente para apontar um ponto forte.", improve: null, improve_empty: "Ainda não há registro suficiente.", note: null };
    const pages = await render(<PointsReportDoc data={d} />);
    const t = flat(pages);
    expect(pages.length).toBe(1);
    expect(t).toContain("Ainda não há registro suficiente");
    expect(t).not.toMatch(/(^|[^0-9])0%|consistente|excelente|parabéns|Recado da sua equipe/i);
  }, 120000);

  const plan = (sections: ReturnType<typeof previewSections>) => render(<CarePlanPdf ctx={F.planCtx()} sections={sections} milestones={DEFAULT_MILESTONES} professionalRegistry={F.REGISTRY} />);

  it("plano de consulta e retorno: capa com sumário, seções, semanas e assinatura; hipótese oculta fora e nenhuma página vazia", async () => {
    const pages = await plan(previewSections());
    const t = flat(pages);
    expect(t).toContain("Mariana, seu plano até o retorno.");
    expect(flat([pages[0]!])).toMatch(/sumário/i);
    for (const s of ["Onde você está e prioridades", "Seu treino", "Sua alimentação", "Suplementos e medicamentos", "Semana a semana até o retorno", "Seu dia em uma página"]) expect(flat([pages[0]!]), s).toContain(s);
    expect(flat([pages[0]!])).toContain("13/01/2027");
    expect(t).toContain("Partimos de 78,9 kg, com 2 prioridades até o retorno");
    expect(t).toContain("bio de 07/12/2026");
    expect(t).toContain("Retorno em 13/01/2027, em 4 semanas");
    expect(t).toContain("Sem horário definido");
    expect(t).toContain("Quando falar com a equipe");
    expect(t).toContain("Revisado por Dra. Juliana Teste · CRM-SP 000000 · 16/12/2026");
    expect(t).toContain("Textos gerados pela VertexAI e revisados pela profissional.");
    expect(t).toContain("Obesidade grau I");
    expect(t).not.toMatch(/fictícia oculta/);
    expect(pages.every((p) => p.lines.length > 5)).toBe(true);
  }, 120000);

  it("plano cheio: treinos sem registro no título, sem página em branco", async () => {
    const pages = await plan(fullSections());
    const t = flat(pages);
    expect(t).toContain("Os treinos A e F não têm registro desde 18/11");
    expect(t).toContain("8 refeições, 2.320 kcal por dia");
    expect(pages.every((p) => p.lines.length > 20)).toBe(true);
    expect(pages.length).toBeLessThanOrEqual(7);
  }, 120000);

  it("plano quase vazio: diz 'não registrado' e não sobra página em branco", async () => {
    const pages = await plan(emptySections());
    expect(flat(pages)).toContain("Plano alimentar não registrado");
    expect(flat(pages)).toContain("Ponto de partida ainda não registrado");
    expect(pages.length).toBeLessThanOrEqual(3);
    expect(pages.every((p) => p.lines.length > 10)).toBe(true);
  }, 120000);

  it("plano editado: cada linha escrita à mão sai como foi escrita, sem número do sistema no lugar", async () => {
    const sections = editedSections();
    const pages = await plan(sections);
    const squash = (x: string) => x.replace(/\s+/g, "");
    // o rodapé e o cabeçalho cortam o texto entre páginas: compara só o miolo
    const body = squash(pages.map((p) => p.items.filter((i) => i.y > 50 && i.y < 790).map((i) => i.str).join("")).join(""));
    for (const s of sections.filter((x) => x.edited)) for (const l of s.lines) expect(body, `${s.key}: ${l.slice(0, 20)}`).toContain(squash(l));
    expect(flat(pages)).not.toContain("Partimos de");
    expect(pages.every((p) => p.lines.length > 5)).toBe(true);
  }, 120000);

  it("prontuário e histórico: papel branco com número do documento, duração e assinatura com o código", async () => {
    const t = flat(await render(<EncounterReportDoc data={F.encounterData()} brand={{ logoUri: null, color: F.BRAND_COLOR }} />));
    expect(t).toMatch(/PRONTUÁRIO DO ATENDIMENTO/i);
    expect(t).toMatch(/45 min/);
    expect(t).toContain("Queixa e história");
    expect(t).toMatch(/VTX-[0-9A-Z]{8}/);
    const h = flat(await render(<HistoryPrintDoc data={F.historyData()} brand={{ logoUri: null, color: F.BRAND_COLOR }} />));
    expect(h).toMatch(/ATENDIMENTO 02/i);
    expect(h).toMatch(/Do mais antigo ao mais recente/i);
  }, 120000);
});

describe("parte 3: planos no modelo do cliente", () => {
  it("treino: herói na cor da marca com sessões, exercícios e séries por semana (como o modelo), divisão semanal, séries por grupo, sessões em tabela e carga em branco para anotar", async () => {
    const pages = await render(<WorkoutPlanPdf ctx={F.planCtx()} title="Ficha ABC de teste" goal="Reduzir gordura" days={F.WORKOUT_DAYS} />);
    const t = flat(pages);
    expect(t).toMatch(/Plano de treino · emitido em/i);
    expect(t).toMatch(/2\s*sessões/);
    expect(t).toMatch(/séries por semana/i);
    expect(t).toContain("Divisão semanal");
    expect(t).toMatch(/Séries semanais por grupo muscular/i);
    expect(t).toContain("Treinos A e B");
    expect(t).toContain("Animações no app");
    expect(t).toMatch(/Tríceps na polia[\s\S]*_____/); // sem carga cadastrada: linha para o paciente anotar
    expect(t).toMatch(/30 kg/);
    expect(t).not.toMatch(/[—–]/);
  }, 120000);

  it("treino: a nota interna de revisão não sai no PDF do paciente; faixa de repetições inteira (D301)", async () => {
    const days = [{ letter: "A", name: "Pernas", minutes: 50, exercises: [
      { name: "gachamento até banco alto, c…", sets: 3, reps: 10, load_kg: null, rest_seconds: 60, notes: null },
      { name: "Cardio", sets: null, reps: null, load_kg: null, rest_seconds: null, notes: null },
      { name: "Cadeira abdutora", sets: 3, reps: 10, setsText: "3 × 10-12", load_kg: null, rest_seconds: 12, notes: null },
    ] }];
    const t = flat(await render(<WorkoutPlanPdf ctx={F.planCtx()} title="Ficha" goal={null} days={days} />));
    expect(t).not.toContain("Para revisar antes de enviar");
    expect(t).not.toContain("séries e repetições vazias");
    expect(t).toContain("3 × 10-12");
  }, 120000);

  it("alimentar: faixa diária pelas opções, rotina com códigos das opções, opções por refeição com kcal e total parcial quando falta caloria", async () => {
    const t = flat(await render(<NutritionPlanPdf ctx={F.planCtx()} title="Plano de 1.800 kcal" meals={F.MEALS} />));
    expect(t).toMatch(/Faixa diária/i);
    expect(t).toContain("Seu dia alimentar");
    expect(t).toMatch(/Opções C1, C2, C3/);
    expect(t).toContain("Opções por refeição");
    expect(t).toMatch(/Uma opção por refeição/);
    expect(t).toMatch(/Total parcial: 1\.610 kcal \(3 de 4 refeições com calorias\)/);
    expect(t).not.toMatch(/Calorias não calculadas/);
  }, 120000);
});

describe("parte 4: documentos clínicos no modelo do cliente", () => {
  it("receita: painéis do paciente com idade, cartões numerados com quantidade e orientações em nota; código em grupos de 4 na assinatura", async () => {
    const t = flat(await render(<ClinicalDocumentPdf doc={F.DOC_RECEITA} />));
    expect(t).toMatch(/PACIENTE Mariana Teste NASCIMENTO 17\/05\/1990 IDADE 36 anos EMISSÃO 16\/12\/2026/);
    expect(t).toMatch(/01 Medicamento fictício A 500 mg[\s\S]*30 comprimidos/);
    expect(t).toMatch(/Orientações\. Tomar em jejum/);
    expect(t).toMatch(/CÓDIGO DO DOCUMENTO VTX-CCCCCCCC cccc cccc cccc cccc/);
    expect(t).not.toMatch(/[—–]/);
  }, 60000);
  it("nascimento fora do esperado (1970-01-01) não vira idade: o documento avisa para conferir o cadastro", async () => {
    const doc = { ...F.DOC_RECEITA, patient: { ...F.DOC_RECEITA.patient, birth_date: "1970-01-01" } };
    const t = flat(await render(<ClinicalDocumentPdf doc={doc} />));
    expect(t).toContain("Data de nascimento fora do esperado no cadastro");
    expect(t).not.toMatch(/IDADE 56 anos/);
    expect(t).not.toMatch(/NASCIMENTO 01\/01\/1970/);
  }, 60000);
  it("relatório clínico: 'Evolução:' e 'Conduta:' viram linhas rotuladas", async () => {
    const doc = { ...F.DOC_RECEITA, doc_type: "relatorio" as const, items: [], title: "Relatório", content: "Paciente em acompanhamento.\n\nEvolução: redução de 3 kg.\n\nConduta: manter o plano." };
    const t = flat(await render(<ClinicalDocumentPdf doc={doc} />));
    expect(t).toMatch(/EVOLUÇÃO redução de 3 kg\. CONDUTA manter o plano\./i);
  }, 60000);
  it("declaração: data, horário e local em painéis e a assinatura com o código", async () => {
    const t = flat(await render(<PatientDocumentPdf doc={F.DOC_RECEITA} header={{ professional_address: null, professional_phone: null, place: "Clínica Teste", event_start: "2026-12-16T12:15:00Z", event_end: "2026-12-16T13:00:00Z", template_title: null }} brand={null} />));
    expect(t).toMatch(/DATA 16\/12\/2026 HORÁRIO 09:15 às 10:00 LOCAL Clínica Teste/i);
    expect(t).toContain("CÓDIGO DO DOCUMENTO");
  }, 60000);
});
