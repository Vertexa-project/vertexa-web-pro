// @vitest-environment node
/**
 * PDF do guia educativo de IC (Quadro #3183), lido do arquivo gerado com o pdfjs (como um leitor de verdade): 17 páginas A4, cada uma com a marca da clínica
 * (nome, cor, profissional, "via VERTEXA", paginação), os textos fixos IGUAIS aos da biblioteca aprovada, "Meu plano individual" com os campos do documento e
 * sem campo vazio indevido (null, undefined, travessão) nem fonte fora do Geist.
 */
import { describe, expect, it } from "vitest";

import { medLinha } from "../../../../supabase/functions/_shared/guiaIc/plano";
import type { BookletProfile } from "@/lib/api/clinicLibrary";
import { registerDiskFonts } from "../preview/diskFonts";
import { inspectPdf, renderBytes } from "../preview/pdfInspect";
import { GuiaIcPdf } from "./GuiaIcPdf";
import { diskIllustration, guiaDocFicticio, LIB } from "./preview";

registerDiskFonts();

const CLINIC = "#0E7490";
const ORANGE = "#FF4D1F";
const NOME = "Clínica Coração Teste";
const norm = (s: string): string => s.replace(/\*\*/g, "").replace(/\s+/g, " ").trim();
const render = async (doc = guiaDocFicticio(), color: string | null = CLINIC, profile: BookletProfile | null = null) =>
  inspectPdf(await renderBytes(<GuiaIcPdf doc={doc} lib={LIB} clinicName={NOME} profile={profile} logoUri={null} color={color} illustrationSrc={diskIllustration} emittedAt="16/12/2026" codeSeed="guia-ic|teste|1" />));
const pageText = (p: { lines: string[] }): string => norm(p.lines.join(" "));
const leaves = (v: unknown, out: string[] = []): string[] => {
  if (typeof v === "string") out.push(v);
  else if (Array.isArray(v)) v.forEach((x) => leaves(x, out));
  else if (v && typeof v === "object") Object.entries(v as object).forEach(([k, x]) => { if (!["icone", "icones", "ilustracao", "campo_plano", "tipo", "n", "linhas"].includes(k)) leaves(x, out); });
  return out;
};

describe("guia de IC: PDF A4 fiel ao original", () => {
  it("17 páginas, uma por seção, na ordem da biblioteca, com cabeçalho e rodapé da clínica em todas", async () => {
    const pages = await render();
    expect(pages).toHaveLength(17);
    pages.forEach((p, i) => {
      const t = pageText(p);
      expect(t, `p${i + 1} nome da clínica`).toContain(NOME);
      expect(t, `p${i + 1} tipo`).toMatch(/GUIA · INSUFICIÊNCIA CARDÍACA/i);
      expect(t, `p${i + 1} profissional`).toContain("Dra. Juliana Teste");
      expect(t, `p${i + 1} registro`).toContain("CRM-SP 000.000");
      expect(t, `p${i + 1} via`).toContain("via");
      expect(t, `p${i + 1} paginação`).toMatch(new RegExp(`${String(i + 1).padStart(2, "0")} / 17`));
      expect(t, `p${i + 1} sem o cabeçalho fixo do instituto`).not.toMatch(/INSTITUTO JULIANA SANTIAGO/);
    });
    // o "Instituto Juliana Santiago" aparece só no texto da contracapa (biblioteca da Dra.), não no cabeçalho das páginas
    expect(pageText(pages[0]!)).toContain("Coração em Equilíbrio");
    expect(pageText(pages[0]!)).toContain("Guia prático para quem vive com insuficiência cardíaca");
  }, 120000);

  it("os textos fixos de cada página são exatamente os da biblioteca aprovada", async () => {
    const pages = await render();
    const secoes = LIB.secoes;
    secoes.forEach((s, i) => {
      const t = pageText(pages[i]!);
      // o contato fixo da autora não sai mais: a última página usa os dados da própria clínica
      const { assinatura: _a, instagram: _i, site: _s, especialidades: _e, legenda_qr: _l, ...fixos } = s.dados as Record<string, unknown>;
      for (const leaf of leaves(fixos)) {
        const frase = norm(leaf);
        if (frase.length < 4) continue;
        // cabeçalhos de tabela saem em caixa alta (mono) e o leitor parte endereços em itens: compara sem diferenciar caixa e sem espaços
        const sem = (x: string) => x.toLowerCase().replace(/\s+/g, "");
        expect(sem(t), `p${i + 1} ${s.id}: "${frase.slice(0, 60)}"`).toContain(sem(frase));
      }
    });
  }, 120000);

  it("outra clínica: a cartilha não mostra nenhum dado da Dra. Juliana; QR e contatos são os dela", async () => {
    const doc = { ...guiaDocFicticio(), profissional_nome: "Dr. Outro Teste", profissional_registro: "CRM-AM 1" };
    const semDados = (await render(doc, CLINIC, null)).map(pageText).join(" ");
    expect(semDados).not.toMatch(/juliana|santiago|272\.?043|10\.?664|6\.?211/i);
    const profile = { professional: "Dr. Outro Teste", registry: "CRM-AM 1 · RQE 2", specialties: "Clínica médica", contact: "Rua de Teste, 10", site: "outra.test", instagram: "@outra", qr_link: "https://outra.test/q", qr_caption: "Fale com a gente" };
    const fim = pageText((await render(doc, CLINIC, profile))[16]!);
    for (const t of ["CRM-AM 1 · RQE 2", "Rua de Teste, 10", "outra.test", "@outra", "Fale com a gente"]) expect(fim.replace(/\s+/g, ""), t).toContain(t.replace(/\s+/g, "")); // o leitor separa o "@" da palavra
    expect(fim).toContain("Referências:");
    expect(fim).not.toMatch(/juliana|santiago/i);
  }, 120000);

  it("Meu plano individual traz cada campo do documento e os medicamentos da prescrição; a página da causa e as de preencher levam o valor", async () => {
    const doc = guiaDocFicticio();
    const pages = await render(doc);
    const plano = pageText(pages[15]!);
    expect(plano).toContain("Meu plano individual");
    for (const l of doc.medicamentos_lista.map(medLinha)) expect(plano, l).toContain(l);
    expect(plano).toContain("82,4");
    expect(plano).toContain("14/01/2027");
    expect(plano).toContain("(98) 3000-1234");
    expect(plano).toMatch(/Cardiopatia isquêmica/);
    expect(plano).toMatch(/1500 ml/);
    expect(pageText(pages[3]!)).toMatch(/Cardiopatia isquêmica/); // "A causa da minha IC é:"
    expect(pageText(pages[7]!)).toMatch(/1500 ml/); // "Minha orientação de líquidos:"
    expect(pageText(pages[10]!)).toMatch(/Caminhada leve/); // "Minha atividade e duração combinadas:"
    expect(pageText(pages[12]!)).toMatch(/vacina da gripe/i); // "Minha próxima vacina e data:"
  }, 120000);

  it("campo sem dado sai em branco (para escrever à mão), sem null, undefined, [object, NaN, travessão nem placeholder", async () => {
    const doc = guiaDocFicticio({ texto_clinico: [{ data: "2026-12-10", tipo: "Consulta", texto: "Cansaço aos esforços." }], peso: null, retorno: null, contato: { telefone: null }, medicamentos: [] }, false);
    const pages = await render(doc);
    const all = pages.map(pageText).join(" ");
    expect(all).not.toMatch(/\b(null|undefined|NaN)\b|\[object|—|\{\{|\}\}/);
    const plano = pageText(pages[15]!);
    for (const rot of ["Minha causa de IC", "Meu peso de referência", "Meu limite de alerta", "Minha orientação de líquidos", "Meus medicamentos", "Meu próximo retorno", "Contato da equipe"]) expect(plano).toContain(rot);
    expect(plano).not.toMatch(/confirmar|a confirmar|falta/i); // o aviso de "a confirmar" é do editor, não do PDF
    expect(pages).toHaveLength(17);
  }, 120000);

  it("cor da clínica em todo o documento e nenhum laranja fixo; sem cor, o laranja Vertexa", async () => {
    const withBrand = await render();
    const fills = new Set(withBrand.flatMap((p) => [...p.fills]));
    expect(fills.has(CLINIC)).toBe(true);
    expect(fills.has(ORANGE)).toBe(false);
    for (const p of withBrand) expect(p.fills.has(CLINIC), "cor em cada página").toBe(true);
    const sem = new Set((await render(guiaDocFicticio(), null)).flatMap((p) => [...p.fills]));
    expect(sem.has(ORANGE)).toBe(true);
  }, 120000);

  it("só Geist, sem Helvetica, e seção desmarcada some do PDF (páginas e paginação acompanham)", async () => {
    const pages = await render();
    for (const f of new Set(pages.flatMap((p) => [...p.fonts]))) expect(f).toMatch(/^Geist/);
    const doc = guiaDocFicticio();
    const menos = { ...doc, secoes: doc.secoes.map((s) => (["agua", "vacinas", "causas"].includes(s.id_biblioteca) ? { ...s, incluir: false } : s)) };
    const p14 = await render(menos);
    expect(p14).toHaveLength(14);
    expect(pageText(p14[13]!)).toMatch(/14 \/ 14/);
    expect(p14.map(pageText).join(" ")).not.toContain("Água: qual é a quantidade certa para mim?");
  }, 120000);

  it("lista longa de medicamentos continua legível e cada medicamento aparece", async () => {
    const meds = Array.from({ length: 9 }, (_, i) => ({ nome: `Medicamento ${i + 1}`, dose: `${i + 1} mg`, via: "oral", frequencia: "1 vez ao dia" }));
    const doc = { ...guiaDocFicticio({ medicamentos: meds }) };
    const pages = await render(doc);
    const text = pages.map(pageText).join(" ");
    for (let i = 1; i <= 9; i++) expect(text).toContain(`Medicamento ${i} · ${i} mg · oral · 1 vez ao dia`);
  }, 120000);
});
