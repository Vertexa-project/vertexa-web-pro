import { describe, expect, it } from "vitest";
import { parseExams, parseMeals, parsePartida, parseSupplements, parseTraining, wayToGoal } from "./returnReportParse";

describe("leitura das linhas do relatório de retorno", () => {
  it("ponto de partida vira fatos e o caminho até a meta (46% e faltam 6,5 kg no exemplo do cliente)", () => {
    const f = parsePartida(["Peso registrado: 106,5 kg", "Meta de peso: 100 kg", "Peso no período: 112 kg em 31/07/2026 e 106,5 kg em 24/11/2026 (perda de 5,5 kg)", "Linha editada à mão"]);
    expect(f.weightNow).toBe("106,5 kg");
    expect(f.period).toMatchObject({ from: "112", to: "106,5", delta: "5,5 kg", kind: "perda" });
    expect(f.rest).toEqual(["Linha editada à mão"]);
    expect(wayToGoal(f)).toEqual({ pct: 46, remaining: 6.5 });
  });
  it("exames: entregue, pendente e anexo; texto fora do formato fica como está", () => {
    const r = parseExams(["Hemograma — resultado já entregue (pedido de 20/11/2026)", "Perfil — ainda pendente", "Exame — arquivo anexado em 27/11/2026", "Qualquer coisa"]);
    expect(r.map((x) => x.status)).toEqual(["recebido", "pendente", "recebido", null]);
    expect(r[2]!.note).toBe("Arquivo anexado em 27/11/2026");
  });
  it("treino, refeição e suplemento", () => {
    expect(parseTraining(["Treino A \u2014 Peito · 7 exercícios", "Cardio: Caminhada"])).toMatchObject([{ letter: "A", name: "Peito", exercises: "7 exercícios" }, { letter: null }]);
    expect(parseMeals(["Café da manhã · 07:30: 2 ovos, Pão (420 kcal)"])).toEqual([{ name: "Café da manhã", time: "07:30", body: "2 ovos, Pão", kcal: "420 kcal" }]);
    expect(parseSupplements(["Whey protein \u2014 30 g · Pós-treino (após o treino)"])).toEqual([{ name: "Whey protein", dose: "30 g", when: "Pós-treino", note: "após o treino" }]);
  });
});
