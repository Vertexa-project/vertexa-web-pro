import { describe, expect, it } from "vitest";

import { decorateAgendaEvent } from "./agendaEventTags";

const build = (cls = "fc-daygrid-event") => {
  const el = document.createElement("a");
  el.className = cls;
  const title = document.createElement("div");
  title.className = "fc-event-title";
  title.textContent = "Maria · Consulta";
  el.appendChild(title);
  return el;
};
const props = (o: Record<string, unknown> = {}) => ({ tele: true, place: "Telemedicina (online)", ...o });

describe("Marcas do evento da Agenda: Teleconsulta", () => {
  it("visão Mês: ícone de vídeo com nome acessível, sem o texto \"Teleconsulta\" no bloco", () => {
    const el = build();
    decorateAgendaEvent(el, "Maria · Consulta", props(), "dayGridMonth");
    const icon = el.querySelector("[data-testid='tele-icon']");
    expect(icon).not.toBeNull();
    expect(icon?.getAttribute("aria-label")).toBe("Teleconsulta");
    expect(icon?.getAttribute("title")).toBe("Teleconsulta");
    expect(el.querySelector(".fc-event-title")?.textContent ?? "").not.toContain("Teleconsulta"); // texto do bloco (o ícone só tem aria-label)
    expect(el.getAttribute("aria-label")).toContain("Teleconsulta");
    expect(el.getAttribute("title")).toContain("Teleconsulta");
  });
  it("visão Mês: o ícone vem antes do título, para não ser cortado pelo bloco estreito", () => {
    const el = build();
    decorateAgendaEvent(el, "Maria · Consulta", props(), "dayGridMonth");
    expect(el.querySelector(".fc-event-title")?.firstElementChild?.getAttribute("data-testid")).toBe("tele-icon");
  });
  it.each(["timeGridWeek", "timeGridDay", "listWeek"])("visão %s: segue com o texto \"Teleconsulta\" como antes", (view) => {
    const el = build(view === "listWeek" ? "fc-list-event" : "fc-timegrid-event");
    if (view === "listWeek") el.firstElementChild?.setAttribute("class", "fc-list-event-title");
    decorateAgendaEvent(el, "Maria · Consulta", props(), view);
    expect(el.querySelector("[data-testid='tele-icon']")).toBeNull();
    expect(el.querySelector(".vtx-evt-tag")?.textContent).toBe(" · Teleconsulta");
  });
  it("sem teleconsulta, o Mês não tem ícone; as outras marcas continuam em texto", () => {
    const el = build();
    decorateAgendaEvent(el, "Maria · Consulta", props({ tele: false, place: "Consultório", origin: "pagina_publica" }), "dayGridMonth");
    expect(el.querySelector("[data-testid='tele-icon']")).toBeNull();
    expect(el.querySelector(".vtx-evt-tag")?.textContent).toBe(" · Consultório · Agendado pela página");
  });
});
