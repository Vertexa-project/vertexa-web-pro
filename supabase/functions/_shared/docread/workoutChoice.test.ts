import { describe, expect, it } from "vitest";

import { readDemo } from "./demo.ts";
import { normalizeModelOutput } from "./model.ts";
import { checkPatientName } from "./validate.ts";
import { betterWorkout, rulesReadIsComplete, workoutBlockCount } from "./workoutChoice.ts";

const BAGUNCADA = [
  "Plano de treino personalizado para Mariana Teste", "Claro! Aqui está o seu plano de 4 semanas", "Dia 1 – Pernas e glúteos",
  "• Comece com 5 minutos de aquecimento na bike, bem leve.", "• Agachamento livre – 4 séries de 10 repetições com 30 kg",
  "• Elevação pélvica: 3x12 (40 kg), descanso de 60 segundos", "• Para fechar, 15 minutos de esteira em ritmo moderado.",
  "• Alongamento de quadril e posterior por 5 minutos.", "Dia 2 – Superiores", "• Supino com halteres 3x10 (14 kg)", "• Corrida leve 3 km",
  "Dica extra: beba bastante água e durma bem",
].join("\n");
const read = (text: string, patientName = "Mariana Teste") => readDemo({ kind: "treino", pages: [text], isImage: false, patientName });
const field = (key: string, label: string, value: string | null) => ({ key, group: key.split(".")[0], label, value, source: null, page: 1, confidence: 0.95, options: null });
const model = (fields: unknown[]) => normalizeModelOutput("treino", { groups: [{ id: "d0", title: "Treino A", subtitle: null }], fields, unrecognized: [] }, { pages: null });

describe("treino: regras primeiro, IA só quando falta (Quadro #2660, D262)", () => {
  it("a ficha que falhou com a IA é lida inteira pelas regras", () => {
    const r = read(BAGUNCADA);
    expect(rulesReadIsComplete(r)).toBe(true);
    expect(workoutBlockCount(r)).toBe(7);
    expect(r.fields.find((f) => f.label === "Agachamento livre · séries")?.value).toBe("4");
    expect(r.fields.find((f) => f.label === "Esteira · tempo")?.value).toBe("15");
  });
  it("linha de exercício que as regras não entenderam chama a IA", () => {
    const r = read(BAGUNCADA);
    expect(rulesReadIsComplete({ ...r, unrecognized: ["pirâmide de 12 reps no leg"] })).toBe(false);
    expect(rulesReadIsComplete({ ...r, fields: [...r.fields, { ...r.fields[0], key: "d1.e9.tipo", value: null }] })).toBe(false);
  });
  it("resposta da IA com o texto do exemplo no lugar do nome é recusada", () => {
    expect(model([field("d0.e0.sets", "Nome do exercício · séries", "4")])).toBeNull();
    expect(model([field("d0.e0.sets", "Nome · séries", "4")])).toBeNull();
    expect(model([field("d0.e0.sets", "Agachamento livre · séries", "4")])).not.toBeNull();
  });
  it("IA que perde exercícios não vence as regras", () => {
    const rules = read(BAGUNCADA);
    const ai = model([field("d0.e0.sets", "Agachamento livre · séries", "4")]);
    expect(betterWorkout(ai, rules)).toBe(rules);
    expect(betterWorkout(ai, null)).toBe(ai);
    expect(betterWorkout(null, rules)).toBe(rules);
  });
  it("nome no título de outro paciente avisa; o mesmo nome e um objetivo não", () => {
    expect(checkPatientName([BAGUNCADA], "Renata Teste")).toContain("Mariana Teste");
    expect(checkPatientName([BAGUNCADA], "Mariana Teste")).toBeNull();
    expect(checkPatientName(["Plano de treino para Ganho De Massa"], "Renata Teste")).toBeNull();
  });
});
