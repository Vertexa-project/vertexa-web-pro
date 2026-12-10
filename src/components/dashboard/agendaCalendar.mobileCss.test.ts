import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// jsdom não calcula layout: este teste trava as regras de CSS do celular (medidas em navegador a 390 px: barra 47–294 px, evento dentro da célula 275–328 px, sem rolagem lateral).
const css = readFileSync("src/index.css", "utf8");
const block = css.slice(css.lastIndexOf("@media (max-width: 639px)"));

describe("Agenda no celular (CSS)", () => {
  it("a barra Mês/Semana/Dia/Lista quebra de linha e usa botões menores", () => {
    expect(block).toMatch(/\.fc-header-toolbar\s*\{[^}]*flex-wrap:\s*wrap/);
    expect(block).toMatch(/\.fc-button\s*\{[^}]*padding:\s*0\.3rem 0\.5rem/);
  });
  it("no Mês o horário, o ponto e as marcas somem, e o bloco do evento corta o excesso", () => {
    expect(block).toMatch(/\.fc-dayGridMonth-view \.fc-event-time[^{]*\{\s*display:\s*none/);
    expect(block).toMatch(/\.fc-dayGridMonth-view \.fc-daygrid-event\s*\{[^}]*overflow:\s*hidden/);
    expect(block).toMatch(/\.fc-dayGridMonth-view \.fc-event-title\s*\{[^}]*text-overflow:\s*ellipsis/);
  });
  it("o ícone de teleconsulta continua visível", () => {
    expect(block).not.toMatch(/vtx-evt-tele[^{]*\{[^}]*display:\s*none/);
  });
});
