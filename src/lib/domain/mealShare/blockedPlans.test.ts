import { describe, expect, it } from "vitest";

import { planMigration, type MigMeal } from "./blockedPlans";

const meal = (over: Partial<MigMeal>): MigMeal => ({ id: "m", name: "Café", items: [], calories: null, ...over });

describe("migração das dietas bloqueadas", () => {
  it("dieta sem aviso: nada muda", () => {
    const r = planMigration([meal({ items: ["2 ovos", "1 fruta"] })]);
    expect(r).toMatchObject({ status: "ok", changes: [], issuesBefore: [] });
  });

  it("'Opção 2' colada como alimento vira alternativa de verdade e o bloqueio some", () => {
    const r = planMigration([meal({ id: "m1", calories: 365, items: ["Opção 1", "2 ovos", "1 fruta", "Opção 2", "Iogurte 170 g", "Granola 30 g"] })]);
    expect(r.status).toBe("convertivel");
    expect(r.issuesBefore[0]).toContain("misturando as opções");
    expect(r.issuesAfter).toEqual([]);
    expect(r.changes).toHaveLength(1);
    expect(r.changes[0].after).toEqual({ items: ["2 ovos", "1 fruta"], options: [{ items: ["Iogurte 170 g", "Granola 30 g"], calories: null }] });
    expect(r.changes[0].before.items).toHaveLength(6);
  });

  it("opção com alimento na mesma linha e mais de duas opções; mantém as alternativas que já existiam", () => {
    const r = planMigration([meal({ items: ["Pão", "Opção 2: Whey protein - 30 g", "Opção 3", "Tapioca"], options: [{ items: ["Mingau"], calories: 200 }] })]);
    expect(r.status).toBe("convertivel");
    expect(r.changes[0].after.options).toEqual([{ items: ["Mingau"], calories: 200 }, { items: ["Whey protein - 30 g"], calories: null }, { items: ["Tapioca"], calories: null }]);
  });

  it("passa de 5 alternativas: não converte, pede revisão; 'Opção 2' sem nada antes vira só a lista de itens", () => {
    const muitas = planMigration([meal({ items: ["A", "Opção 2", "B", "Opção 3", "C", "Opção 4", "D", "Opção 5", "E", "Opção 6", "F", "Opção 7", "G"] })]);
    expect(muitas.status).toBe("revisar");
    expect(muitas.skipped[0].reason).toContain("passaria de 5");
    const sem = planMigration([meal({ items: ["Opção 2", "B"] })]);
    expect(sem.status).toBe("convertivel");
    expect(sem.changes[0].after).toEqual({ items: ["B"], options: [] });
  });

  it("refeição sem alimentos continua pedindo revisão (não inventamos item)", () => {
    const r = planMigration([meal({ id: "a", items: ["Opção 1", "2 ovos", "Opção 2", "Iogurte"] }), meal({ id: "b", name: "Ceia", items: [] })]);
    expect(r.status).toBe("revisar");
    expect(r.changes).toHaveLength(1);
    expect(r.issuesAfter).toEqual(["Ceia: sem alimentos."]);
  });
});
