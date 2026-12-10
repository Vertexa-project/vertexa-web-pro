import { describe, expect, it } from "vitest";
import { isTeleUrl, offerInProgress, teleAllowed } from "./teleconsulta";

const room = "vertexa-" + "a1b2c3d4".repeat(8);
describe("teleconsulta: regras de tela", () => {
  it("só aceita o Jitsi público com o nome de sala do servidor", () => {
    expect(isTeleUrl(`https://meet.jit.si/${room}`)).toBe(true);
    for (const u of [null, undefined, "", "https://meet.jit.si/sala-curta", `http://meet.jit.si/${room}`, `https://evil.example/${room}`, `https://meet.jit.si/${room}/x`, `javascript:alert(1)//meet.jit.si/${room}`]) expect(isTeleUrl(u as string)).toBe(false);
  });
  it("consulta cancelada não tem sala", () => {
    expect(teleAllowed("cancelada_paciente")).toBe(false);
    expect(teleAllowed("cancelada_profissional")).toBe(false);
    for (const s of ["agendada", "confirmada", "em_consulta", "realizada", "faltou"]) expect(teleAllowed(s)).toBe(true);
  });
  it("oferece Em consulta só para agendada/confirmada", () => {
    expect(offerInProgress("agendada")).toBe(true);
    expect(offerInProgress("confirmada")).toBe(true);
    for (const s of ["em_consulta", "realizada", "faltou", "cancelada_paciente"]) expect(offerInProgress(s)).toBe(false);
  });
});
