import { describe, expect, it } from "vitest";

import { buildClinicTourSteps } from "./clinicTourSteps";

const ids = (c: Parameters<typeof buildClinicTourSteps>[0]) => buildClinicTourSteps(c).map((s) => s.id);

describe("buildClinicTourSteps", () => {
  it("admin da clínica: todos os passos, com as abas de Gestão que ele vê", () => {
    const steps = buildClinicTourSteps({
      hasClinical: true,
      gestaoLabels: ["Visão geral", "Financeiro", "Estoque", "Documentos"],
    });
    expect(steps.map((s) => s.id)).toEqual(["pacientes", "ficha", "agenda", "atendimento", "biblioteca", "gestao", "tutorial"]);
    expect(steps.find((s) => s.id === "gestao")?.body).toContain("Visão geral, Financeiro, Estoque e Documentos");
    expect(steps.find((s) => s.id === "ficha")?.body).toContain("Prontuário");
  });

  it("recepção (sem acesso clínico e só com Documentos): sem atendimento e sem prontuário", () => {
    const steps = buildClinicTourSteps({ hasClinical: false, gestaoLabels: ["Documentos"] });
    expect(steps.map((s) => s.id)).not.toContain("atendimento");
    expect(steps.find((s) => s.id === "ficha")?.body).not.toContain("Prontuário");
    expect(steps.find((s) => s.id === "gestao")?.body).toBe("Áreas de gestão que o seu perfil acessa: Documentos.");
  });

  it("profissional sem área de gestão: sem o passo Gestão", () => {
    expect(ids({ hasClinical: true, gestaoLabels: [] })).toEqual(["pacientes", "ficha", "agenda", "atendimento", "biblioteca", "tutorial"]);
  });

  it("sempre entre 4 e 7 passos, ids únicos, e o último aponta para o botão Tutorial", () => {
    for (const hasClinical of [true, false]) {
      for (const gestaoLabels of [[], ["Financeiro"], ["Visão geral", "Financeiro", "Estoque", "Documentos"]]) {
        const steps = buildClinicTourSteps({ hasClinical, gestaoLabels });
        expect(steps.length).toBeGreaterThanOrEqual(4);
        expect(steps.length).toBeLessThanOrEqual(7);
        expect(new Set(steps.map((s) => s.id)).size).toBe(steps.length);
        expect(steps[steps.length - 1].targets).toEqual(['[data-tour="tutorial-button"]']);
      }
    }
  });

  it("passos de menu caem no botão ☰ no celular e avisam no texto", () => {
    const steps = buildClinicTourSteps({ hasClinical: true, gestaoLabels: ["Financeiro"] });
    for (const id of ["pacientes", "agenda", "biblioteca", "gestao"]) {
      const s = steps.find((x) => x.id === id)!;
      expect(s.targets?.[0]).toMatch(/^\[data-tour="nav-/);
      expect(s.targets).toContain('[data-tour="menu-button"]');
      expect(s.fallbackBody).toContain("☰");
    }
  });
});
