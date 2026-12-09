// Suplementos e manipulados (Quadro #2660, E2): leitura por regras (PDF com texto e texto colado), caminho com IA validado e permissão.
// Os textos das fixtures vieram de PDFs gerados em HTML (paciente "Mariana Teste") e lidos com a MESMA biblioteca da função (unpdf 1.9.1).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { canReadSupplementsFor, hasClinicalAccess } from "./access.ts";
import { readSupplementsDemo, parseEntry, parseSupplements, formatDose, type SuppItem } from "./supplements.ts";
import { normalizeSupplementsOutput, SUPP_JSON_SCHEMA } from "./supplementsModel.ts";
import { NOTICE_NO_TEXT, NOTICE_PHOTO_NEEDS_AI } from "./types.ts";

const fx = (n: string): string[] => JSON.parse(readFileSync(`${__dirname}/fixtures/${n}.json`, "utf8"));
const by = (items: SuppItem[], name: string) => items.find((i) => i.name?.startsWith(name))!;

describe("suplementos · tabela do plano (PDF)", () => {
  const { items, skipped } = parseSupplements(fx("suplementos-plano-guiado-mariana"), { patientName: "Mariana Teste" });

  it("separa as cinco linhas da tabela, sem juntar nem perder nenhuma", () => {
    expect(items.map((i) => i.name)).toEqual(["Whey protein", "Creatina monohidratada", "Vitalift", "Omegafor Plus", "Dila Pump sem cafeína"]);
    expect(items.every((i) => !i.uncertain)).toBe(true);
  });
  it("Whey: 30 g, conforme o plano alimentar vira observação", () => {
    const w = by(items, "Whey");
    expect(w).toMatchObject({ dose: "30 g", form: "g", moment: null, frequency: null });
    expect(w.note).toBe("conforme as opções do plano alimentar; contabilizar na ingestão diária.");
  });
  it("Creatina: 6 g diariamente inclusive sem treino, junto a uma refeição, e o aviso de dividir 3 g + 3 g", () => {
    const c = by(items, "Creatina");
    expect(c).toMatchObject({ dose: "6 g", frequency: "Diariamente, inclusive sem treino", moment: "Junto ou próximo a uma refeição" });
    expect(c.note).toBe("Se desconforto, dividir em 3 g + 3 g. Confirmar função renal.");
  });
  it("marca depois da barra e 'opcional' ficam nos campos certos", () => {
    expect(by(items, "Vitalift")).toMatchObject({ brand: "Essential Nutrition", dose: "1 cápsula", form: "cápsula", frequency: "Diariamente", moment: "Junto ao almoço" });
    const o = by(items, "Omegafor");
    expect(o).toMatchObject({ brand: "Vitafor", dose: "2 cápsulas", optional: true, moment: "Junto ao almoço" });
    expect(o.note).toBe("se introduzido; conferir EPA e DHA no rótulo.");
  });
  it("Dila Pump: 1 porção, 20–30 min antes do treino", () => {
    expect(by(items, "Dila")).toMatchObject({ dose: "1 porção", form: "porção", moment: "20–30 min antes do treino" });
  });
  it("o aviso depois da tabela não vira item nem some: aparece em 'skipped'", () => {
    expect(skipped).toHaveLength(1);
    expect(skipped[0]).toMatch(/^ATENÇÃO AO REFLUXO/);
  });
  it("não leva o nome do paciente nem o rodapé para os itens", () => {
    expect(JSON.stringify(items)).not.toMatch(/MARIANA|confidencial/i);
  });
});

describe("suplementos · manipulado", () => {
  const { items, skipped } = parseSupplements(fx("suplementos-manipulado-mariana"), { patientName: "Mariana Teste" });

  it("fórmula em várias linhas = UM item com ativos, mg e posologia", () => {
    const m = items[0];
    expect(m.isCompounded).toBe(true);
    expect(m.name).toBe("Manipulado – Sono e relaxamento");
    expect(m.actives).toEqual([
      { name: "Magnésio quelato", amount: "300 mg" }, { name: "L-teanina", amount: "200 mg" }, { name: "Taurina", amount: "500 mg" },
      { name: "Vitamina B6", amount: "25 mg" }, { name: "Melatonina", amount: "0,21 mg" },
    ]);
    expect(m).toMatchObject({ dose: "1 cápsula", frequency: "2x ao dia", durationDays: 60, dispense: "60 cápsulas" });
    expect(m.note).toBe("Excipiente q.s.p. 1 cápsula");
  });
  it("'tomar 1 cápsula 2x ao dia por 60 dias' + 'Aviar 60 cápsulas': a conta não fecha e o item pede conferência", () => {
    expect(items[0].uncertain).toBe(true);
    expect(items[0].reason).toMatch(/não cobre 60 dias: a posologia pede 120/);
  });
  it("segundo manipulado em uma linha: ativos com UI e mcg, momento e duração", () => {
    const m = items[1];
    expect(m.actives?.map((a) => `${a.name} ${a.amount}`)).toEqual(["Cafeína anidra 100 mg", "Vitamina D3 2.000 UI", "Cromo quelato 200 mcg"]);
    expect(m).toMatchObject({ dose: "1 cápsula", moment: "Pela manhã, em jejum", durationDays: 30, dispense: "30 cápsulas", uncertain: false });
  });
  it("cabeçalho e rodapé da receita ficam em 'skipped', sem virar item", () => {
    expect(items).toHaveLength(2);
    expect(skipped).toEqual(["FARMÁCIA DE MANIPULAÇÃO EXEMPLO", "Paciente: Mariana Teste", "Responsável técnico: Farmacêutico Exemplo – CRF 00000"]);
  });
});

describe("suplementos · texto colado estilo ChatGPT", () => {
  const { items, skipped } = parseSupplements(fx("suplementos-texto-chatgpt-mariana"));

  it("lista numerada com travessão e dois-pontos", () => {
    expect(items.slice(0, 4).map((i) => [i.name, i.dose, i.moment, i.frequency, i.durationDays, i.optional])).toEqual([
      ["Creatina monohidratada", "5 g", "De manhã", "Diariamente, inclusive sem treino", null, false],
      ["Whey protein", "30 g", "Após o treino", null, null, false],
      ["Ômega 3 (EPA/DHA)", "2 cápsulas", "No almoço", null, 90, false],
      ["Vitamina D3", "2.000 UI", "No café da manhã", "Diariamente", null, true],
    ]);
  });
  it("manipulado em uma frase que quebra de linha", () => {
    const m = items[4];
    expect(m).toMatchObject({ isCompounded: true, dose: "1 cápsula", frequency: "2x ao dia", durationDays: 60, dispense: "60 cápsulas" });
    expect(m.actives).toHaveLength(3);
  });
  it("frase solta vira 'a conferir' com o texto original; títulos vão para 'skipped'", () => {
    const loose = items[5];
    expect(loose).toMatchObject({ name: null, uncertain: true, source: "Observação: ajuste conforme a tolerância." });
    expect(skipped).toEqual(["Claro! Aqui vai uma sugestão de suplementação para a Mariana Teste:", "Suplementação sugerida:"]);
  });
  it("nada some: toda linha do texto está em algum item ou em 'skipped'", () => {
    const text = fx("suplementos-texto-chatgpt-mariana").join(" ");
    const seen = items.map((i) => i.source).concat(skipped).join(" ");
    for (const w of ["Creatina", "Whey", "Ômega", "Vitamina D3", "Magnésio", "tolerância", "Claro", "Suplementação sugerida"]) {
      expect(text).toContain(w);
      expect(seen).toContain(w);
    }
  });
});

describe("suplementos · casos de borda", () => {
  it("dose antes do nome: '2 cápsulas de Ômega 3 no almoço'", () => {
    expect(parseEntry("2 cápsulas de Ômega 3 no almoço")).toMatchObject({ name: "Ômega 3", dose: "2 cápsulas", moment: "No almoço" });
  });
  it("frequência por semana e horário exato", () => {
    const i = parseEntry("Colágeno 10 g 3x por semana às 8h");
    expect(i).toMatchObject({ name: "Colágeno", dose: "10 g", frequency: "3x por semana", moment: "Às 8h" });
  });
  it("dois suplementos em linhas seguidas são dois itens; com a posologia logo depois, é uma fórmula", () => {
    const two = parseSupplements(["Creatina 5 g\nWhey 30 g"]).items;
    expect(two.map((i) => [i.name, i.dose, i.isCompounded])).toEqual([["Creatina", "5 g", false], ["Whey", "30 g", false]]);
    const f = parseSupplements(["Magnésio 300 mg\nTaurina 500 mg\nTomar 1 cápsula ao dia"]).items;
    expect(f).toHaveLength(1);
    expect(f[0]).toMatchObject({ isCompounded: true, dose: "1 cápsula", frequency: "Diariamente" });
  });
  it("sem dose: nome com a frequência vira 'a conferir' pedindo a dose", () => {
    const i = parseEntry("Probiótico diariamente");
    expect(i).toMatchObject({ name: "Probiótico", dose: null, uncertain: true });
    expect(i.reason).toMatch(/dose/);
  });
  it("sem nome: 'Tomar 1 cápsula 2x ao dia' fica a conferir com os campos que deu para ler", () => {
    const i = parseEntry("Tomar 1 cápsula 2x ao dia por 60 dias");
    expect(i).toMatchObject({ name: null, dose: "1 cápsula", frequency: "2x ao dia", durationDays: 60, uncertain: true });
  });
  it("duração em semanas e meses vira dias", () => {
    expect(parseEntry("Vitamina C 500 mg por 8 semanas").durationDays).toBe(56);
    expect(parseEntry("Vitamina C 500 mg por 2 meses").durationDays).toBe(60);
  });
  it("formatDose: singular, plural e unidades", () => {
    expect(formatDose("1", "cápsulas").text).toBe("1 cápsula");
    expect(formatDose("2", "caps").text).toBe("2 cápsulas");
    expect(formatDose("5", "gramas")).toEqual({ text: "5 g", form: "g" });
    expect(formatDose("10", "ml")).toEqual({ text: "10 mL", form: "mL" });
  });
  it("modo demonstração: foto e PDF sem texto avisam e não leem nada", () => {
    expect(readSupplementsDemo({ pages: null, isImage: true }, NOTICE_PHOTO_NEEDS_AI, NOTICE_NO_TEXT)).toMatchObject({ items: [], legible: false, notice: NOTICE_PHOTO_NEEDS_AI });
    expect(readSupplementsDemo({ pages: ["  "], isImage: false }, NOTICE_PHOTO_NEEDS_AI, NOTICE_NO_TEXT)).toMatchObject({ items: [], notice: NOTICE_NO_TEXT });
    expect(readSupplementsDemo({ pages: ["Texto qualquer sem nada de suplemento aqui"], isImage: false }, "", "").items[0]).toMatchObject({ name: null, uncertain: true });
  });
});

describe("suplementos · caminho com IA (mesmo formato, sem inventar)", () => {
  const SRC = "Creatina monohidratada 6 g diariamente, inclusive sem treino. Vitalift 1 cápsula ao dia junto ao almoço por 60 dias.";
  const row = (o: Record<string, unknown>) => ({
    name: null, brand: null, dose_amount: null, dose_unit: null, moment: null, frequency: null, duration_days: null, optional: false, note: null,
    actives: null, dispense: null, source: null, page: 1, confidence: 0.95, ...o,
  });

  it("aceita o que está escrito e entrega o mesmo formato", () => {
    const r = normalizeSupplementsOutput({
      items: [row({ name: "Creatina monohidratada", dose_amount: "6", dose_unit: "g", frequency: "diariamente, inclusive sem treino", source: "Creatina monohidratada 6 g" }),
        row({ name: "Vitalift", dose_amount: "1", dose_unit: "cápsula", moment: "junto ao almoço", duration_days: 60 })],
      unrecognized: [],
    }, { sourceText: SRC })!;
    expect(r.mode).toBe("openai");
    expect(r.items[0]).toMatchObject({ name: "Creatina monohidratada", dose: "6 g", frequency: "Diariamente, inclusive sem treino", uncertain: false });
    expect(r.items[1]).toMatchObject({ dose: "1 cápsula", moment: "Junto ao almoço", durationDays: 60, uncertain: false });
  });
  it("dose que NÃO está no texto é descartada e o item pede conferência", () => {
    const r = normalizeSupplementsOutput({ items: [row({ name: "Creatina monohidratada", dose_amount: "10", dose_unit: "g" })], unrecognized: [] }, { sourceText: SRC })!;
    expect(r.items[0].dose).toBeNull();
    expect(r.items[0].uncertain).toBe(true);
    expect(r.items[0].reason).toMatch(/dose não está escrita/);
  });
  it("duração, momento e ativo inventados também não passam", () => {
    const r = normalizeSupplementsOutput({
      items: [row({ name: "Vitalift", dose_amount: "1", dose_unit: "cápsula", duration_days: 90, moment: "antes de dormir", actives: [{ name: "Magnésio", amount: "300 mg" }] })], unrecognized: [],
    }, { sourceText: SRC })!;
    expect(r.items[0]).toMatchObject({ durationDays: null, moment: null, actives: null, uncertain: true });
  });
  it("nome que não aparece no texto fica a conferir; confiança baixa também", () => {
    const r = normalizeSupplementsOutput({ items: [row({ name: "Ashwagandha", dose_amount: "6", dose_unit: "g", confidence: 0.5 })], unrecognized: [] }, { sourceText: SRC })!;
    expect(r.items[0].uncertain).toBe(true);
    expect(r.items[0].reason).toMatch(/nome não aparece|pouca certeza/);
  });
  it("linhas não entendidas pelo modelo viram itens 'a conferir' com o texto", () => {
    const r = normalizeSupplementsOutput({ items: [], unrecognized: ["Tomar com bastante água"] }, { sourceText: SRC })!;
    expect(r.items[0]).toMatchObject({ name: null, uncertain: true, source: "Tomar com bastante água" });
  });
  it("formato errado devolve null (a função tenta de novo) e a foto, sem texto, só aceita com certeza alta", () => {
    expect(normalizeSupplementsOutput({ foo: 1 }, { sourceText: null })).toBeNull();
    expect(normalizeSupplementsOutput({ items: "x", unrecognized: [] }, { sourceText: null })).toBeNull();
    const r = normalizeSupplementsOutput({ items: [row({ name: "Creatina", dose_amount: "5", dose_unit: "g", confidence: 0.9 })], unrecognized: [] }, { sourceText: null })!;
    expect(r.items[0]).toMatchObject({ dose: "5 g", uncertain: false });
  });
  it("o esquema do provedor não deixa campo solto (strict)", () => {
    const s = SUPP_JSON_SCHEMA.properties.items.items;
    expect(s.additionalProperties).toBe(false);
    expect([...s.required].sort()).toEqual(Object.keys(s.properties).sort());
  });
});

describe("suplementos · permissão (espelho da regra da aba Suplementos)", () => {
  it("só nutricionista (quem edita suplemento) lê; médico sozinho, fisio e educador não", () => {
    expect(canReadSupplementsFor(["nutricionista"])).toBe(true);
    expect(canReadSupplementsFor(["medico", "nutricionista"])).toBe(true);
    expect(canReadSupplementsFor(["medico"])).toBe(false);
    expect(canReadSupplementsFor(["educador_fisico", "fisioterapeuta"])).toBe(false);
    expect(canReadSupplementsFor([])).toBe(false);
  });
  it("Recepção, Financeiro e Estoquista não têm acesso clínico", () => {
    expect(hasClinicalAccess(false, ["recepcao"])).toBe(false);
    expect(hasClinicalAccess(false, ["financeiro", "estoquista"])).toBe(false);
    expect(hasClinicalAccess(true, ["recepcao"])).toBe(true);
  });
});
