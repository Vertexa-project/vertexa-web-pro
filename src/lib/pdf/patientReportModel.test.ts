import { describe, expect, it } from "vitest";

import type { ReportExportResponse } from "@/lib/api/report";
import { buildPatientReportModel } from "./patientReportModel";

const NOW = new Date("2026-07-20T12:00:00Z");

function rpc(overrides: Partial<ReportExportResponse> = {}): ReportExportResponse {
  return {
    meta: {
      patient_id: "p1",
      from: "2026-04-21",
      to: "2026-07-20",
      sections: ["identity", "weight", "anthropometry", "adherence"],
      record_count: 8,
      truncated: false,
      generated_at: "2026-07-20T12:00:00Z",
      exported_by: { profile_id: "prof1", name: "Dra. Camila" },
      ...(overrides.meta ?? {}),
    },
    patient: { full_name: "João Silva", goal: "Emagrecer", clinic: { id: "c1", name: "Clínica Vértice" }, ...(overrides.patient ?? {}) },
    sections: overrides.sections ?? {
      weight: [
        { measured_at: "2026-05-01", weight_kg: 80, source: "app" },
        { measured_at: "2026-06-01", weight_kg: 78, source: "app" },
      ],
      anthropometry: [{ assessed_at: "2026-05-10", method: "bioimpedancia", weight: 79, body_fat_pct: 24 }],
      adherence: { score: 82, level: "alto", streak: 12, weekly_completion_rate: 90 },
    },
  };
}

describe("buildPatientReportModel — montagem do PDF a partir do JSON da RPC", () => {
  it("cabeçalho: paciente, clínica, período, profissional e objetivo", () => {
    const m = buildPatientReportModel(rpc(), NOW);
    expect(m.patientName).toBe("João Silva");
    expect(m.clinicName).toBe("Clínica Vértice");
    expect(m.periodLabel).toBe("21/04/2026 – 20/07/2026");
    expect(m.identity).toEqual([
      { label: "Profissional", value: "Dra. Camila" },
      { label: "Clínica", value: "Clínica Vértice" },
      { label: "Período", value: "21/04/2026 – 20/07/2026" },
      { label: "Objetivo", value: "Emagrecer" },
    ]);
    expect(m.recordCount).toBe(8);
  });

  it("peso vira tabela com data/peso/origem (na ordem recebida)", () => {
    const m = buildPatientReportModel(rpc(), NOW);
    const weight = m.sections.find((s) => s.key === "weight");
    expect(weight?.table?.rows).toEqual([
      { date: "01/05/2026", weight: "80 kg", source: "App do paciente" },
      { date: "01/06/2026", weight: "78 kg", source: "App do paciente" },
    ]);
  });

  it("adesão vira KPIs (score/nível/sequência/conclusão)", () => {
    const m = buildPatientReportModel(rpc(), NOW);
    const adh = m.sections.find((s) => s.key === "adherence");
    // 3 dias com registro em 91 (3%): sem nível, só o número com 'indicativo' e a cobertura em texto.
    expect(adh?.kpis).toEqual([
      { label: "VRI", value: "82 de 100", sub: "indicativo · 3 de 91 dias com registro" },
      { label: "Sequência", value: "12 dias" },
    ]);
  });

  it("adesão com boa cobertura (60 dias com registro em 91) mostra o nível e só o texto da cobertura", () => {
    const timeline = Array.from({ length: 60 }, (_, i) => ({ created_at: new Date(Date.UTC(2026, 3, 21 + i, 15)).toISOString(), type: "workout_checked" }));
    const m = buildPatientReportModel(rpc({ sections: { adherence: { score: 82, level: "alta", streak: 12, weekly_completion_rate: 90 }, timeline } }), NOW);
    const adh = m.sections.find((s) => s.key === "adherence");
    expect(adh?.kpis?.[0]).toEqual({ label: "VRI", value: "82 de 100", sub: "60 de 91 dias com registro" });
    expect(adh?.kpis?.[1]).toEqual({ label: "Nível", value: "Alta" });
  });

  it("adesão com cobertura de 30% a 50% mostra nível e 'indicativo' (40 de 91 dias)", () => {
    const timeline = Array.from({ length: 40 }, (_, i) => ({ created_at: new Date(Date.UTC(2026, 3, 21 + i, 15)).toISOString(), type: "workout_checked" }));
    const m = buildPatientReportModel(rpc({ sections: { adherence: { score: 82, level: "alta", streak: 12, weekly_completion_rate: 90 }, timeline } }), NOW);
    const adh = m.sections.find((s) => s.key === "adherence");
    expect(adh?.kpis?.[0]).toEqual({ label: "VRI", value: "82 de 100", sub: "indicativo · 40 de 91 dias com registro" });
    expect(adh?.kpis?.[1]).toEqual({ label: "Nível", value: "Alta" });
  });

  it("seção pedida porém VAZIA → emptyText (não some sem avisar)", () => {
    const m = buildPatientReportModel(rpc({ sections: { weight: [] } }), NOW);
    const weight = m.sections.find((s) => s.key === "weight");
    expect(weight?.emptyText).toMatch(/Sem registros de peso/);
    expect(weight?.table).toBeUndefined();
  });

  it("A4 — truncated=true ⇒ aviso legível com o período; false ⇒ null", () => {
    const t = buildPatientReportModel(rpc({ meta: { ...rpc().meta, truncated: true } }), NOW);
    expect(t.truncated).toBe(true);
    expect(t.truncationNotice).toMatch(/omitidos por limite de volume/);
    expect(t.truncationNotice).toContain("21/04/2026 – 20/07/2026");

    const f = buildPatientReportModel(rpc(), NOW);
    expect(f.truncated).toBe(false);
    expect(f.truncationNotice).toBeNull();
  });

  it("só inclui seções presentes no retorno (não inventa)", () => {
    const m = buildPatientReportModel(rpc({ sections: { weight: [{ measured_at: "2026-05-01", weight_kg: 80, source: "app" }] } }), NOW);
    // "evolution" é derivada do peso recebido (não inventa dado); nenhuma outra seção aparece.
    expect(m.sections.map((s) => s.key)).toEqual(["evolution", "weight"]);
  });

  it("fotos: metadado repassado (para o orquestrador assinar a URL)", () => {
    const m = buildPatientReportModel(
      rpc({ sections: { photos: [{ taken_at: "2026-06-01", storage_path: "c1/x.jpg", photo_url: null }] } }),
      NOW,
    );
    expect(m.photos).toEqual([{ pose: null, takenAt: "2026-06-01", storagePath: "c1/x.jpg", photoUrl: null }]);
  });

  it("fotos: a posição vinda da RPC é repassada (null quando não classificada)", () => {
    const m = buildPatientReportModel(
      rpc({ sections: { photos: [{ taken_at: "2026-06-01", storage_path: "c1/a.jpg", photo_url: null, pose: "front" }, { taken_at: "2026-06-02", storage_path: "c1/b.jpg", photo_url: null }] } }),
      NOW,
    );
    expect(m.photos.map((p) => p.pose)).toEqual(["front", null]);
  });

  it("planos: nutrition_plan vira tabela resumida e a ficha de treino (workout_plan) NÃO entra no relatório", () => {
    const m = buildPatientReportModel(
      rpc({
        sections: {
          workout_plan: { title: "Hipertrofia", workouts: [{ letter: "A", name: "Peito", primary_muscle_group: "chest", exercises: [{}, {}] }] },
          nutrition_plan: { title: "Cutting", meals: [{ time: "08:00", name: "Café", calories: 400 }] },
        },
      }),
      NOW,
    );
    expect(m.sections.find((s) => s.key === "workout_plan")).toBeUndefined();
    expect(JSON.stringify(m.sections)).not.toContain("Plano de treino");
    expect(m.sections.find((s) => s.key === "nutrition_plan")?.table?.rows).toEqual([
      { time: "08:00", name: "Café", cal: "400 kcal" },
    ]);
  });
});

describe("buildPatientReportModel — treino, água, suplementação e evolução no período (WP-REPORT C)", () => {
  // Período de 21 dias: 2026-06-01 .. 2026-06-21.
  const meta = { from: "2026-06-01", to: "2026-06-21" };
  const withSections = (sections: Record<string, unknown>) =>
    buildPatientReportModel(rpc({ meta: { ...rpc().meta, ...meta }, sections }), NOW);

  it("evolução: peso e % de gordura atuais, com a variação desde o início do período", () => {
    const m = withSections({
      weight: [
        { measured_at: "2026-06-01", weight_kg: 80, source: "app" },
        { measured_at: "2026-06-10", weight_kg: 77.5, source: "app" },
        { measured_at: "2026-06-20", weight_kg: 76, source: "app" },
      ],
      anthropometry: [
        { assessed_at: "2026-06-02", method: "bioimpedancia", weight: 80, body_fat_pct: 30 },
        { assessed_at: "2026-06-19", method: "bioimpedancia", weight: 76, body_fat_pct: 27.5 },
      ],
    });
    const ev = m.sections.find((s) => s.key === "evolution");
    expect(ev?.title).toBe("Evolução no período");
    expect(ev?.kpis).toEqual([
      { label: "Peso", value: "76 kg", sub: expect.stringContaining("−4 kg no período, desde 80 kg em ") },
      { label: "% Gordura", value: "27,5%", sub: "−2,5 p.p. desde 30%" },
      { label: "Medições", value: "3 pesagens", sub: "2 avaliações" },
    ]);
    // a evolução abre o relatório, antes das tabelas de dados
    expect(m.sections[0].key).toBe("evolution");
  });

  it("evolução: com um único peso não inventa variação", () => {
    const m = withSections({ weight: [{ measured_at: "2026-06-05", weight_kg: 79, source: "app" }] });
    const ev = m.sections.find((s) => s.key === "evolution");
    expect(ev?.kpis?.[0]).toEqual({ label: "Peso", value: "79 kg", sub: "1 registro" });
  });

  it("evolução: sem peso nem avaliação → seção não aparece", () => {
    const m = withSections({ weight: [], anthropometry: [] });
    expect(m.sections.find((s) => s.key === "evolution")).toBeUndefined();
  });

  it("treino: resumo (sessões, duração média, frequência/semana) + últimas sessões, mais recente primeiro", () => {
    const m = withSections({
      workout_execution: [
        { performed_on: "2026-06-02", workout_name: "Treino A", total_duration_min: 50 },
        { performed_on: "2026-06-09", workout_name: "Treino B", total_duration_min: 70 },
        { performed_on: "2026-06-16", workout_name: "Treino C", total_duration_min: null },
      ],
    });
    const w = m.sections.find((s) => s.key === "workout_execution");
    expect(w?.kpis).toEqual([
      { label: "Treinos concluídos", value: "3" },
      { label: "Duração média", value: "60 min" },
      { label: "Frequência", value: "1/semana", sub: "em 21 dias" },
    ]);
    expect(w?.table?.rows.map((r) => r.date)).toEqual(["16/06/2026", "09/06/2026", "02/06/2026"]);
  });

  it("treino: lista de sessões limitada às 8 mais recentes (cabe na página)", () => {
    const many = Array.from({ length: 12 }, (_, i) => ({
      performed_on: `2026-06-${String(i + 1).padStart(2, "0")}`,
      workout_name: "Treino A",
      total_duration_min: 45,
    }));
    const w = withSections({ workout_execution: many }).sections.find((s) => s.key === "workout_execution");
    expect(w?.table?.rows).toHaveLength(8);
    expect(w?.kpis?.[0]).toEqual({ label: "Treinos concluídos", value: "12" });
    expect(w?.table?.rows[0].date).toBe("12/06/2026");
  });

  it("treino: sem sessões → emptyText", () => {
    const w = withSections({ workout_execution: [] }).sections.find((s) => s.key === "workout_execution");
    expect(w?.emptyText).toMatch(/Sem execuções/);
  });

  it("água: média por dia registrado, dias com registro, melhor dia e semanas", () => {
    const m = withSections({
      hydration: [
        { day: "2026-06-01", liters: 2, entries: 2 }, // seg
        { day: "2026-06-02", liters: 3, entries: 1 },
        { day: "2026-06-09", liters: 1, entries: 1 }, // seg da semana seguinte
      ],
    });
    const h = m.sections.find((s) => s.key === "hydration");
    expect(h?.title).toBe("Hidratação");
    expect(h?.kpis).toEqual([
      { label: "Média por dia registrado", value: "2 L", sub: "Poucos registros (3 de 21 dias): a média pode não representar o período" },
      { label: "Dias com registro", value: "3 de 21" },
      { label: "Melhor dia", value: "3 L", sub: "02/06/2026" },
    ]);
    expect(h?.table?.rows).toEqual([
      { week: "01/06", avg: "2,5 L", days: "2" },
      { week: "08/06", avg: "1 L", days: "1" },
    ]);
  });

  it("água: ignora litros não numéricos e semanas além das 8 mais recentes", () => {
    const rows = Array.from({ length: 10 }, (_, i) => ({
      day: new Date(Date.UTC(2026, 3, 6 + i * 7)).toISOString().slice(0, 10), // segundas consecutivas
      liters: 2,
      entries: 1,
    }));
    const m = buildPatientReportModel(
      rpc({ meta: { ...rpc().meta, from: "2026-04-06", to: "2026-06-21" }, sections: { hydration: [...rows, { day: "2026-06-21", liters: "x", entries: 1 }] } }),
      NOW,
    );
    const h = m.sections.find((s) => s.key === "hydration");
    expect(h?.table?.rows).toHaveLength(8);
    expect(h?.kpis?.[0].value).toBe("2 L");
  });

  it("água: sem registros → emptyText", () => {
    const h = withSections({ hydration: [] }).sections.find((s) => s.key === "hydration");
    expect(h?.emptyText).toMatch(/Sem registros de água/);
  });

  it("suplementação: doses marcadas × possíveis (suplementos × dias do período) e dias", () => {
    const m = withSections({
      supplement_intakes: [
        { day: "2026-06-01", taken: 3, total: 3 },
        { day: "2026-06-02", taken: 2, total: 3 },
        { day: "2026-06-09", taken: 1, total: 3 },
      ],
    });
    const s = m.sections.find((x) => x.key === "supplement_intakes");
    expect(s?.title).toBe("Suplementação");
    // possíveis = 3 suplementos × 21 dias = 63; marcadas = 6 → 10%
    expect(s?.kpis).toEqual([
      { label: "Doses marcadas", value: "6", sub: "de 63 possíveis" },
      { label: "Dias com marcação", value: "3 de 21", sub: "Poucos registros (3 de 21 dias): a média pode não representar o período" },
    ]);
    expect(s?.table?.rows).toEqual([
      { week: "01/06", taken: "5", days: "2" },
      { week: "08/06", taken: "1", days: "1" },
    ]);
  });

  it("suplementação: denominador usa `possible` da RPC (vigência ∩ período), não suplementos × dias", () => {
    const m = withSections({
      supplement_intakes: [
        { day: "2026-06-01", taken: 1, total: 3, possible: 10 },
        { day: "2026-06-02", taken: 1, total: 3, possible: 10 },
      ],
    });
    const s = m.sections.find((x) => x.key === "supplement_intakes");
    expect(s?.kpis?.[0]).toEqual({ label: "Doses marcadas", value: "2", sub: "de 10 possíveis" });
    expect(s?.kpis?.map((k) => k.label)).not.toContain("Adesão"); // a adesão por área vem só de patient_adherence
  });

  it("cobertura: ≥ 50% dos dias não leva aviso; < 50% leva em água, sono e suplementos; sem registro nunca vira 0", () => {
    const days = Array.from({ length: 11 }, (_, i) => `2026-06-${String(i + 1).padStart(2, "0")}`); // 11 de 21 = 52%
    const ok = withSections({
      hydration: days.map((day) => ({ day, liters: 2, entries: 1 })),
      sleep: days.map((day) => ({ day, hours: 7, quality: 4 })),
      supplement_intakes: days.map((day) => ({ day, taken: 1, total: 1 })),
    });
    expect(JSON.stringify(ok.sections)).not.toContain("Poucos registros");
    const low = withSections({
      hydration: days.slice(0, 5).map((day) => ({ day, liters: 2, entries: 1 })),
      sleep: days.slice(0, 5).map((day) => ({ day, hours: 7, quality: 4 })),
      supplement_intakes: days.slice(0, 5).map((day) => ({ day, taken: 1, total: 1 })),
    });
    const notice = "Poucos registros (5 de 21 dias): a média pode não representar o período";
    for (const k of ["hydration", "sleep", "supplement_intakes"]) {
      expect(low.sections.find((x) => x.key === k)?.kpis?.some((kp) => kp.sub === notice)).toBe(true);
    }
    const none = withSections({ hydration: [], sleep: [], supplement_intakes: [] });
    for (const k of ["hydration", "sleep", "supplement_intakes"]) {
      const sec = none.sections.find((x) => x.key === k);
      expect(sec?.kpis).toBeUndefined();
      expect(sec?.emptyText).toMatch(/^Sem /);
    }
  });

  it("suplementação: sem marcações → emptyText", () => {
    const s = withSections({ supplement_intakes: [] }).sections.find((x) => x.key === "supplement_intakes");
    expect(s?.emptyText).toMatch(/Sem marcações de suplementos/);
  });

  it("sono: média, noites com registro, maior sono, qualidade média e semanas", () => {
    const m = withSections({
      sleep: [
        { day: "2026-06-01", hours: 7, quality: 4 }, // seg
        { day: "2026-06-02", hours: 8, quality: null },
        { day: "2026-06-09", hours: 6, quality: 2 }, // seg da semana seguinte
      ],
    });
    const x = m.sections.find((e) => e.key === "sleep");
    expect(x?.title).toBe("Sono");
    expect(x?.kpis).toEqual([
      { label: "Média por noite registrada", value: "7 h", sub: "Poucos registros (3 de 21 dias): a média pode não representar o período" },
      { label: "Noites com registro", value: "3 de 21" },
      { label: "Maior sono", value: "8 h", sub: "02/06/2026" },
      { label: "Qualidade média", value: "3", sub: "escala de 1 a 5" },
    ]);
    expect(x?.table?.rows).toEqual([
      { week: "01/06", avg: "7,5 h", days: "2" },
      { week: "08/06", avg: "6 h", days: "1" },
    ]);
  });

  it("sono: sem nenhuma qualidade informada, não inventa o KPI de qualidade", () => {
    const x = withSections({ sleep: [{ day: "2026-06-01", hours: 7, quality: null }] }).sections.find((e) => e.key === "sleep");
    expect(x?.kpis?.map((k) => k.label)).toEqual(["Média por noite registrada", "Noites com registro", "Maior sono"]);
  });

  it("sono: horas não numéricas são ignoradas, sem entrar na média", () => {
    const x = withSections({ sleep: [{ day: "2026-06-01", hours: 8, quality: null }, { day: "2026-06-02", hours: "x", quality: null }] }).sections.find((e) => e.key === "sleep");
    expect(x?.kpis?.[0].value).toBe("8 h");
    expect(x?.kpis?.[1].value).toBe("1 de 21");
  });

  it("suplementos e medicamentos: tipo, marca e lembrete no relatório", () => {
    const m = withSections({
      supplements: [
        { name: "Creatina", dose: "5 g", time_label: "Pós-treino", kind: "supplement", brand: "Marca X", reminder_time: "18:30:00" },
        { name: "Losartana", dose: "50 mg", time_label: null, kind: "medication", brand: null, reminder_time: null },
        { name: "Antigo", dose: null, time_label: null }, // linha sem os campos novos
      ],
    });
    const s = m.sections.find((x) => x.key === "supplements");
    expect(s?.title).toBe("Suplementos e medicamentos");
    expect(s?.table?.rows).toEqual([
      { name: "Creatina", kind: "Suplemento", dose: "5 g", time: "Pós-treino", brand: "Marca X", reminder: "18:30" },
      { name: "Losartana", kind: "Medicamento", dose: "50 mg", time: "", brand: "", reminder: "" },
      { name: "Antigo", kind: "Suplemento", dose: "", time: "", brand: "", reminder: "" },
    ]);
  });

  it("sono: sem registros → emptyText", () => {
    const x = withSections({ sleep: [] }).sections.find((e) => e.key === "sleep");
    expect(x?.emptyText).toMatch(/Sem registros de sono/);
  });

  it("ordem: evolução → treino → hidratação → suplementos/adesão (leitura do período)", () => {
    const m = withSections({
      recovery: [],
      supplement_intakes: [],
      hydration: [],
      sleep: [],
      workout_execution: [],
      weight: [{ measured_at: "2026-06-01", weight_kg: 80, source: "app" }],
    });
    expect(m.sections.map((s) => s.key)).toEqual([
      "evolution",
      "weight",
      "workout_execution",
      "hydration",
      "sleep",
      "supplement_intakes",
      "recovery",
    ]);
  });

  it("nenhum enum cru em inglês no PDF completo (achado D57)", () => {
    const m = withSections({
      weight: [{ measured_at: "2026-06-01", weight_kg: 80, source: "web" }, { measured_at: "2026-06-02", weight_kg: 80, source: "xyz" }],
      anthropometry: [{ assessed_at: "2026-06-01", method: "bioimpedance", weight: 80, body_fat_pct: 20 }, { assessed_at: "2026-06-02", method: "skinfold", weight: 80, body_fat_pct: 20 }],
      adherence: { score: 70, level: "moderada", streak: 1, weekly_completion_rate: 50 },
      recovery: [
        { muscle_group: "abs", status: "weakened", last_trained_at: null },
        { muscle_group: "lower_back", status: "fatigued", last_trained_at: null },
        { muscle_group: "biceps", status: "recovering", last_trained_at: null },
        { muscle_group: "chest", status: "recovered", last_trained_at: null },
        { muscle_group: "lats", status: "neutral", last_trained_at: null },
      ],
      documents: [{ uploaded_at: "2026-06-01", kind: "exam", title: "a" }],
      appointments: [{ starts_at: "2026-06-01", title: "a", type: "previsao_retorno", status: "desmarcado" }],
      timeline: [{ created_at: "2026-06-01", type: "workout_checked" }, { created_at: "2026-06-01", type: "novo_tipo_qualquer" }],
    });
    const cell = (k: string) => m.sections.find((x) => x.key === k)?.table?.rows ?? [];
    expect(cell("weight").map((r) => r.source)).toEqual(["Profissional", "—"]); // vazio do domínio; a tabela do PDF esconde o traço (isBlank)
    expect(cell("anthropometry").map((r) => r.method)).toEqual(["Bioimpedância", "Dobras cutâneas"]);
    expect(m.sections.find((x) => x.key === "adherence")?.kpis?.map((k) => k.label)).not.toContain("Nível"); // cobertura de 1 dia: sem nível, nada cru
    expect(cell("recovery").map((r) => [r.muscle, r.status])).toEqual([
      ["Abdômen", "Sem treino recente"], ["Lombar", "Fadigado"], ["Bíceps", "Em recuperação"], ["Peito", "Recuperado"], ["Dorsais", "Neutro"],
    ]);
    expect(cell("documents")[0]).toEqual({ date: "01/06/2026", title: "a" });
    expect(cell("appointments")[0]).toMatchObject({ type: "Previsão de retorno", status: "Desmarcado" });
    expect(cell("timeline").map((r) => r.type)).toEqual(["Treino concluído", "Atividade registrada"]);
    const all = JSON.stringify(m.sections);
    for (const raw of ["weakened", "fatigued", "recovering", "bioimpedance", "skinfold", "abs", "biceps", "lower_back", "workout_checked", "previsao_retorno", "desmarcado"]) {
      expect(all).not.toContain(`"${raw}"`);
    }
  });
});

describe("buildPatientReportModel — regras de dado do guia (Quadro #3180)", () => {
  const meta = { from: "2026-09-01", to: "2026-12-16" };
  const withSections = (sections: Record<string, unknown>) => buildPatientReportModel(rpc({ meta: { ...rpc().meta, ...meta }, sections }), NOW);

  it("117 kg e 108 kg no mesmo dia: o 108 vira inconsistente, sai da variação (-2,0 e não -2,5) e aparece marcado na tabela", () => {
    const m = withSections({
      weight: [
        { measured_at: "2026-09-21", weight_kg: 119, source: "assessment" },
        { measured_at: "2026-12-07", weight_kg: 117, source: "app" },
        { measured_at: "2026-12-07", weight_kg: 108, source: "app" },
      ],
    });
    const peso = m.sections.find((x) => x.key === "evolution")?.kpis?.[0];
    expect(peso?.value).toBe("117 kg");
    expect(peso?.sub).toContain("−2 kg no período, desde 119 kg");
    expect(peso?.sub).toContain("1 pesagem inconsistente fora do cálculo");
    const tabela = m.sections.find((x) => x.key === "weight")?.table;
    expect(tabela?.columns.map((c) => c.key)).toContain("status");
    expect(tabela?.rows.map((r) => r.status)).toEqual(["Avaliação clínica", "Validada", expect.stringMatching(/^Inconsistente: .*9,0 kg no mesmo dia/)]);
    expect(m.sections.find((x) => x.key === "evolution")?.kpis?.[1]?.value).toBe("2 de 3 pesagens validadas");
  });

  it("pesagens limpas não ganham coluna de situação", () => {
    const m = withSections({ weight: [{ measured_at: "2026-10-01", weight_kg: 80, source: "app" }, { measured_at: "2026-10-10", weight_kg: 79, source: "app" }] });
    expect(m.sections.find((x) => x.key === "weight")?.table?.columns.map((c) => c.key)).toEqual(["date", "weight", "source"]);
  });

  it("VRI 92 com 12% de conclusão: número com 'indicativo' e sem o nível 'Alta'", () => {
    const m = withSections({ adherence: { score: 92, level: "alta", streak: 1, weekly_completion_rate: 12 } });
    const kpis = m.sections.find((x) => x.key === "adherence")?.kpis ?? [];
    expect(kpis[0]).toEqual({ label: "VRI", value: "92 de 100", sub: "indicativo · 0 de 107 dias com registro" });
    expect(kpis.map((k) => k.label)).not.toContain("Nível");
    expect(JSON.stringify(kpis)).not.toMatch(/Alta/);
  });
});

describe("cobertura do VRI: Relatório completo e Relatório de Pontos contam igual (Quadro #3180, D230)", () => {
  it("mesma atividade, mesmas pesagens e avaliações, mesma janela => o mesmo \"N de M dias com registro\"", async () => {
    const { buildPointsReportData } = await import("./generatePointsReport");
    const now = new Date("2026-07-20T12:00:00Z");
    const activity = ["2026-05-02T13:00:00Z", "2026-05-02T20:00:00Z", "2026-05-05T13:00:00Z", "2026-06-10T13:00:00Z", "2026-03-01T13:00:00Z"]; // o último é antes da janela
    const full = rpc();
    full.meta.from = "2026-04-22"; // "Últimos 90 dias" conta hoje (D268): a mesma janela dos dois
    const model = buildPatientReportModel(full, now, activity);
    const adherence = model.sections.find((s) => s.key === "adherence")!;
    const text = adherence.kpis![0]!.sub!;
    const points = buildPointsReportData({
      patient: { id: "p1", profile: { full_name: "João Silva" }, goal: "Emagrecer", target_weight: null } as never,
      weightSeries: [
        { date: "2026-05-01", weight: 80, source: "app", method: null },
        { date: "2026-06-01", weight: 78, source: "app", method: null },
        { date: "2026-05-10", weight: 79, source: "assessment", method: "bioimpedancia" },
      ],
      adherence: { score: 82, level: "alta", status: "em_acompanhamento", streak: 12, weekly_completion_rate: 90, positive_factors: [], risk_factors: [] } as never,
      professional: null,
      clinicName: "Clínica Vértice",
      periodDays: 90,
      recordDates: activity,
      now,
    });
    const cov = points.vri!.coverage!;
    // 02/05, 05/05, 10/06 (atividade) + 01/05, 01/06, 10/05 (pesagens e avaliação) = 6 dias; janela 22/04 a 20/07 = 90 dias.
    expect(cov).toEqual({ daysWith: 6, days: 90 });
    expect(text).toContain("6 de 90 dias com registro");
  });
});
