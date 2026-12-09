// Quadro #2660 · Entrega 1 — o parser de treino reconhece aquecimento, cardio e mobilidade (do dia e da semana toda).
// As 3 fichas vêm de PDFs reais (HTML → google-chrome --print-to-pdf → texto pelo mesmo unpdf@1.9.1 da função) com "Mariana Teste".
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { parseBlock, sectionHead } from "./blocks";
import { readDemo } from "./demo";
import { normalizeModelOutput } from "./model";
import type { DocReadResult } from "./types";
import { validateValue } from "./validate";

const fx = (n: string): string[] => JSON.parse(readFileSync(`${__dirname}/fixtures/${n}.json`, "utf8"));
const read = (pages: string[]): DocReadResult => readDemo({ kind: "treino", pages, isImage: false, patientName: "Mariana Teste", today: "2026-12-09" });
const val = (r: DocReadResult, key: string) => r.fields.find((f) => f.key === key);
const v = (r: DocReadResult, key: string) => val(r, key)?.value;
/** "d0.e4" → { tipo, min, … } com os valores lidos. */
const item = (r: DocReadResult, ek: string) =>
  Object.fromEntries(r.fields.filter((f) => f.key.startsWith(`${ek}.`)).map((f) => [f.key.split(".")[2], f.value]));

describe("ficha ABCD com aquecimento + cardio + mobilidade em cada dia", () => {
  const r = read(fx("treino-c2660-abcd-aquec-cardio-mobil"));
  it("acha os 4 dias e nenhum bloco da semana", () => {
    expect(r.groups.map((g) => g.title)).toEqual(["Treino A", "Treino B", "Treino C", "Treino D"]);
    expect(r.warnings).toEqual([]);
  });
  it("a musculação continua como antes (séries, repetições, carga, descanso)", () => {
    expect(item(r, "d0.e1")).toMatchObject({ sets: "4", reps: "10", load: "20", rest: "60" });
    expect(val(r, "d0.e1.tipo")).toBeUndefined();
    expect(val(r, "d1.e1.reps")).toMatchObject({ value: null, uncertain: true, options: ["8", "10", "12"] });
  });
  it("aquecimento: Treino A = 5 min de esteira leve", () => {
    expect(item(r, "d0.e0")).toEqual({ tipo: "aquecimento", min: "5", intensity: "Leve" });
    expect(val(r, "d0.e0.tipo")!.label).toBe("Esteira · tipo"); // o nome do aquecimento vem da modalidade citada
    expect(val(r, "d0.e0.sets")).toBeUndefined();
  });
  it("cardio por tempo, zona, faixa de frequência cardíaca, distância e intervalado", () => {
    expect(item(r, "d0.e4")).toEqual({ tipo: "cardio", min: "20", intensity: "Zona 2" });
    expect(item(r, "d1.e3")).toEqual({ tipo: "cardio", min: "15", hr: "120-140" });
    expect(item(r, "d2.e3")).toEqual({ tipo: "cardio", km: "5" });
    expect(item(r, "d3.e3")).toMatchObject({ tipo: "cardio", sets: "10", sec: "30", intensity: "Intervalado", note: "forte / 30s leve" });
  });
  it("mobilidade: tempo por série ou repetições, e a região do corpo", () => {
    expect(item(r, "d0.e5")).toEqual({ tipo: "mobilidade", sets: "2", sec: "30", region: "quadril" });
    expect(item(r, "d1.e4")).toEqual({ tipo: "mobilidade", reps: "10", region: "coluna_toracica" });
    expect(item(r, "d2.e4")).toEqual({ tipo: "mobilidade", sets: "2", sec: "30", region: "quadril" });
    expect(item(r, "d3.e4")).toEqual({ tipo: "mobilidade", reps: "10", region: "coluna_toracica" });
  });
  it("aquecimento com séries e repetições; nome fica como no documento", () => {
    expect(item(r, "d3.e0")).toEqual({ tipo: "aquecimento", sets: "2", reps: "10" });
    expect(val(r, "d3.e0.tipo")!.label).toBe("Círculos de ombro · tipo");
    expect(val(r, "d1.e0.tipo")!.label).toBe("Remo ergômetro · tipo");
  });
  it("nada fica incerto sem motivo: tudo lido tem fonte e nada vira 'a conferir'", () => {
    expect(r.fields.filter((f) => f.key.endsWith(".tipo") && f.uncertain)).toEqual([]);
    expect(r.fields.every((f) => f.source)).toBe(true);
    expect(r.unrecognized).toEqual([]);
  });
});

describe("ficha com tabela e cardio/mobilidade da semana à parte", () => {
  const r = read(fx("treino-c2660-cardio-semanal-tabela"));
  it("tabela (Exercício | Séries | Repetições | Carga | Descanso) vira musculação com tudo preenchido", () => {
    expect(r.groups.map((g) => g.id)).toEqual(["d0", "d1", "w0"]);
    expect(item(r, "d0.e0")).toEqual({ sets: "4", reps: "8", load: "40", rest: "90" });
    expect(item(r, "d0.e1")).toEqual({ sets: "3", reps: "12", load: "120", rest: "60" }); // "Leg press 45": o 45 é do nome
    expect(val(r, "d0.e1.sets")!.label).toBe("Leg press 45 · séries");
    expect(item(r, "d1.e2")).toEqual({ sets: "3", reps: "12", load: "10", rest: "45" });
  });
  it("'Cardio 3x por semana 30 min' vai para a semana toda, não para o dia", () => {
    expect(r.groups.find((g) => g.id === "w0")).toMatchObject({ title: "Na semana" });
    expect(item(r, "w0.e0")).toEqual({ tipo: "cardio", min: "30", intensity: "Moderada", freq: "3", note: "caminhada ou bike, intensidade moderada" });
    expect(item(r, "w0.e1")).toEqual({ tipo: "mobilidade", sets: "2", sec: "30", region: "tornozelo", freq: "7" });
  });
  it("alongamento 'ao final do treino' é da semana; sem região lida pede conferência", () => {
    expect(item(r, "w0.e2")).toEqual({ tipo: "mobilidade", min: "10", region: null, note: "Ao final de cada treino" });
    expect(val(r, "w0.e2.region")).toMatchObject({ uncertain: true, reason: expect.stringContaining("região") });
    expect(val(r, "w0.e2.freq")).toBeUndefined();
  });
  it("linha solta que não é exercício vira item 'a conferir' com o texto original (sugestão: não importar)", () => {
    expect(val(r, "d1.e3.tipo")).toMatchObject({ value: "ignorar", uncertain: true, required: true });
    expect(v(r, "d1.e3.name")).toBe("Evitar treinar em jejum.");
  });
});

describe("ficha bagunçada, em texto corrido (estilo ChatGPT)", () => {
  const r = read(fx("treino-c2660-bagunciada-chatgpt"));
  it("dias 'Dia 1/2' com musculação em frase, cardio e mobilidade no meio das frases", () => {
    expect(r.groups.map((g) => g.title)).toEqual(["Dia 1", "Dia 2"]);
    expect(item(r, "d0.e1")).toEqual({ sets: "4", reps: "10", load: "30" });
    expect(item(r, "d0.e2")).toEqual({ sets: "3", reps: "12", load: "40", rest: "60" });
    expect(item(r, "d1.e1")).toEqual({ sets: "3", reps: "10", load: "14" });
  });
  it("'Comece com 5 minutos de aquecimento na bike, bem leve' → aquecimento de bike", () => {
    expect(item(r, "d0.e0")).toEqual({ tipo: "aquecimento", min: "5", intensity: "Leve" });
    expect(val(r, "d0.e0.tipo")!.label).toBe("Bike · tipo");
  });
  it("cardio e alongamento escritos como frase", () => {
    expect(item(r, "d0.e3")).toEqual({ tipo: "cardio", min: "15", intensity: "Moderado" });
    expect(item(r, "d0.e4")).toEqual({ tipo: "mobilidade", min: "5", region: "quadril" });
    expect(item(r, "d1.e0")).toEqual({ tipo: "aquecimento", sets: "2", reps: "15" });
    expect(item(r, "d1.e3")).toEqual({ tipo: "mobilidade", reps: "10", region: "coluna_toracica", note: "De cada lado" });
    expect(item(r, "d1.e4")).toEqual({ tipo: "cardio", km: "3", intensity: "Leve" });
  });
  it("conversa solta ('Dica extra', 'Qualquer dúvida…') não some: vira item a conferir com o texto", () => {
    const unk = r.fields.filter((f) => f.key.endsWith(".name"));
    expect(unk.map((f) => f.value)).toEqual(["Dica extra: beba bastante água e durma bem 😴", "Qualquer dúvida é só chamar!"]);
    expect(r.fields.filter((f) => f.key.endsWith(".tipo") && f.uncertain).map((f) => f.value)).toEqual(["ignorar", "ignorar"]);
  });
  it("linha de título e saudação antes do 1º dia: só a que tem número entra na lista de não entendidas", () => {
    expect(r.unrecognized).toEqual(["Claro! Aqui está o seu plano de 4 semanas 💪"]);
  });
});

describe("linhas soltas do dia", () => {
  const pages = (lines: string[]) => [["Paciente: Mariana Teste", "Treino A", ...lines].join("\n")];
  it("linha com número que não dá para entender vem sem tipo, obrigatória e com o texto original", () => {
    const r = read(pages(["Supino reto 4x10 20 kg", "Fazer o treino 5 dias seguidos sem pausa longa"]));
    expect(val(r, "d0.e1.tipo")).toMatchObject({ value: null, uncertain: true, required: true });
    expect(v(r, "d0.e1.name")).toBe("Fazer o treino 5 dias seguidos sem pausa longa");
    expect(val(r, "d0.e1.tipo")!.reason).toMatch(/Não entendi/);
  });
  it("cabeçalho 'Mobilidade' sozinho vale para as linhas com número seguintes; 'Musculação' encerra", () => {
    const r = read(pages(["Mobilidade", "Cat-cow 10 rep", "Musculação", "Supino reto 4x10 20 kg"]));
    expect(item(r, "d0.e0")).toMatchObject({ tipo: "mobilidade", reps: "10", region: "coluna_toracica" });
    expect(item(r, "d0.e1")).toMatchObject({ sets: "4", reps: "10", load: "20" });
  });
  it("remada com 'remo' no nome continua musculação (só 'remo ergômetro' é cardio)", () => {
    const r = read(pages(["Remo curvado 4x10 20 kg", "Remo ergômetro 10 min"]));
    expect(val(r, "d0.e0.tipo")).toBeUndefined();
    expect(item(r, "d0.e1")).toMatchObject({ tipo: "cardio", min: "10" });
  });
  it("documento só com cardio da semana (sem dia) vira bloco da semana", () => {
    const r = read(["Cardio 2x por semana 40 min na esteira, zona 2\nMobilidade todos os dias 10 min"]);
    expect(r.groups.map((g) => g.id)).toEqual(["w0"]);
    expect(item(r, "w0.e0")).toMatchObject({ tipo: "cardio", min: "40", freq: "2", intensity: "Zona 2" });
    expect(item(r, "w0.e1")).toMatchObject({ tipo: "mobilidade", min: "10", freq: "7" });
  });
});

describe("leitura de uma linha de bloco", () => {
  it("tempo em horas, distância em metros e faixa de FC", () => {
    expect(parseBlock("cardio", "Caminhada 1h", false)).toMatchObject({ name: "Caminhada", seconds: 3600, unit: "min" });
    expect(parseBlock("cardio", "Natação 800 m", false)).toMatchObject({ km: 0.8 });
    expect(parseBlock("cardio", "Bike 30 min 130 a 150 bpm", false).hr).toBe("130-150");
  });
  it("seção: título sozinho, com tempo e com conteúdo", () => {
    expect(sectionHead("Aquecimento")).toMatchObject({ kind: "aquecimento", only: true });
    expect(sectionHead("Aquecimento (5 min)")).toMatchObject({ kind: "aquecimento", only: false, rest: "5 min" });
    expect(sectionHead("Cardio: Esteira 20 min")).toMatchObject({ kind: "cardio", colon: true, rest: "Esteira 20 min" });
    expect(sectionHead("Supino reto 4x10")).toBeNull();
  });
});

describe("regras de validação dos campos novos (também na tela de Conferência)", () => {
  it("tipo, região, tempo, distância e frequência cardíaca", () => {
    expect(validateValue("treino", "d0.e0.tipo", "cardio", false)).toBeNull();
    expect(validateValue("treino", "d0.e0.tipo", "natacao", false)).toMatch(/Escolha/);
    expect(validateValue("treino", "d0.e0.region", "quadril", false)).toBeNull();
    expect(validateValue("treino", "d0.e0.region", "joelho", false)).toMatch(/Escolha/);
    expect(validateValue("treino", "d0.e0.min", "7,5", false)).toBeNull();
    expect(validateValue("treino", "d0.e0.min", "900", false)).toMatch(/faixa/);
    expect(validateValue("treino", "d0.e0.sec", "30", false)).toBeNull();
    expect(validateValue("treino", "d0.e0.km", "5", false)).toBeNull();
    expect(validateValue("treino", "d0.e0.hr", "120-140", false)).toBeNull();
    expect(validateValue("treino", "d0.e0.hr", "140-120", false)).toMatch(/faixa/);
    expect(validateValue("treino", "d0.e0.hr", "abc", false)).toMatch(/número/);
    expect(validateValue("treino", "w0.e0.freq", "8", false)).toMatch(/faixa/);
    expect(validateValue("treino", "d0.e0.freq", "3", false)).toBe("Campo desconhecido.");
    expect(validateValue("treino", "d0.e0.name", "", true)).toMatch(/Preencha/);
  });
});

describe("caminho com IA (openai.ts) devolve o mesmo formato, com os tipos novos", () => {
  const pages = fx("treino-c2660-cardio-semanal-tabela");
  const f = (key: string, label: string, value: string | null, source: string, confidence = 0.95) => ({ key, group: null, label, value, source, page: 1, confidence, options: null });
  const raw = {
    groups: [{ id: "d0", title: "Treino A", subtitle: "Inferiores" }, { id: "w0", title: "Na semana", subtitle: null }],
    fields: [
      f("d0.e0.sets", "Agachamento livre · séries", "4", "Agachamento livre 4 8 40 kg 90s"),
      f("d0.e1.tipo", "Cardio · tipo", "cardio", "Cardio 3x por semana 30 min"),
      f("w0.e0.tipo", "Cardio · tipo", "cardio", "Cardio 3x por semana 30 min"),
      f("w0.e0.min", "Cardio · tempo", "30", "Cardio 3x por semana 30 min"),
      f("w0.e0.freq", "Cardio · vezes por semana", "3", "Cardio 3x por semana 30 min"),
      f("w0.e1.tipo", "Mobilidade de tornozelo · tipo", "mobilidade", "Mobilidade de tornozelo 2x30s"),
      f("w0.e1.region", "Mobilidade de tornozelo · região", "tornozelo", "Mobilidade de tornozelo 2x30s"),
      f("w0.e1.sec", "Mobilidade de tornozelo · tempo", "77", "Mobilidade de tornozelo 2x30s"), // 77 não está no documento
      f("w0.e2.tipo", "Linha a conferir · tipo", null, "Evitar treinar em jejum."),
      f("w0.e2.name", "Linha a conferir · texto", "Evitar treinar em jejum.", "Evitar treinar em jejum."),
      f("w0.e3.hr", "Bike · frequência cardíaca", "100-120", "Bike", 0.5),
      f("w0.e4.region", "x", "joelho", "x"),
      f("w0.e5.inventado", "x", "1", "x"),
    ],
    unrecognized: [],
  };
  const r = normalizeModelOutput("treino", raw, { pages, patientName: "Mariana Teste" })!;
  it("grupo da semana (w0), tipos, unidades e semana aceitos", () => {
    expect(r.groups.map((g) => g.id)).toEqual(["d0", "w0"]);
    expect(val(r, "w0.e0.min")).toMatchObject({ value: "30", unit: "min", uncertain: false });
    expect(val(r, "w0.e0.freq")).toMatchObject({ value: "3", uncertain: false });
    expect(val(r, "w0.e1.sec")).toMatchObject({ unit: "s" });
  });
  it("número que não está no documento, tipo nulo e confiança baixa viram 'a conferir'", () => {
    expect(val(r, "w0.e1.sec")).toMatchObject({ uncertain: true, reason: expect.stringContaining("não aparece") });
    expect(val(r, "w0.e2.tipo")).toMatchObject({ value: null, uncertain: true });
  });
  it("chave inventada, região fora da lista e item de dia sem grupo de dia são descartados", () => {
    expect(r.fields.some((x) => x.key === "w0.e5.inventado")).toBe(false);
    expect(val(r, "w0.e4.region")).toMatchObject({ value: "joelho", uncertain: true }); // vem, mas trava no Confirmar (valor recusado pelas regras)
    expect(validateValue("treino", "w0.e4.region", "joelho", false)).not.toBeNull();
    expect(r.fields.every((x) => ["d0", "w0"].includes(x.group!))).toBe(true);
  });
});
