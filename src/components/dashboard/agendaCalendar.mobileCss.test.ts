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
  it("o \"+N\" do Mês e o popover do dia cabem na tela (D198)", () => {
    expect(block).toMatch(/\.fc-daygrid-more-link\s*\{[^}]*text-overflow:\s*ellipsis/);
    expect(css).toMatch(/\.fc-popover\s*\{[^}]*background:\s*hsl\(var\(--card\)\)/);
    expect(css).toMatch(/\.fc-popover\s*\{[^}]*max-width:\s*min\(360px, calc\(100vw - 16px\)\)/);
    expect(css).toMatch(/\.fc-popover \.fc-event-title\s*\{[^}]*text-overflow:\s*ellipsis/);
    const tsx = readFileSync("src/components/dashboard/AgendaCalendar.tsx", "utf8");
    expect(tsx).toMatch(/moreLinkContent=\{\(arg\) => arg\.shortText\}/);
  });
});

describe("Agenda na Semana em 390 (D262)", () => {
  it("dia e data quebram em duas linhas e não invadem a coluna vizinha", () => {
    expect(block).toMatch(/\.fc-timeGridWeek-view \.fc-col-header-cell-cushion\s*\{[^}]*white-space:\s*normal/);
    expect(block).toMatch(/\.fc-timeGridWeek-view \.fc-col-header-cell\s*\{[^}]*overflow:\s*hidden/);
  });
});
