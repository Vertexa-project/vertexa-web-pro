// Planos sintéticos para a prévia e para as regras de PDF: o de sempre, um cheio, um quase vazio e um com textos longos à mão.
import * as F from "./fixtures";
import { buildBlocks, editModule, emptyContent, printedSections, toggleModule } from "@/lib/domain/carePlan/model";
import { MODULES, type ModuleKey, type PlanContent, type PlanSource, type Prescription } from "@/lib/domain/carePlan/types";

const allOn = (): PlanContent => MODULES.filter((m) => m.mode !== "core").reduce((c, m) => toggleModule(c, m.key, true), emptyContent(null));
const withSkin = (c: PlanContent): PlanContent =>
  ({ ...c, visibleDx: ["dx1"], modules: { ...c.modules, pele: { on: true, text: "Protetor solar todas as manhãs (texto de teste).", base: "x" } } });

export const previewSections = () => printedSections(buildBlocks(F.PLAN_SOURCE, withSkin(allOn())));

const rx = (name: string, how: string, when: string | null, time: string | null = when, kind: Prescription["kind"] = "supplement"): Prescription =>
  ({ name, kind, text: `${name}: ${how}`, time, when });
const LETTERS = ["A", "B", "C", "D", "E", "F"];
const GROUPS = ["Peito, ombro e tríceps", "Costas e bíceps", "Quadríceps e panturrilha", "Posterior de coxa e glúteos", "Ombros e abdômen", "Peito, costas e braços"];

export const FULL_SOURCE: PlanSource = {
  ...F.PLAN_SOURCE,
  workout: {
    title: "ABCDEF",
    days: LETTERS.map((letter, i) => ({ id: `w${letter}`, letter, name: GROUPS[i]!, exercises: 5 + (i % 3) })),
    weekBlocks: [
      { name: "Caminhada", kind: "cardio", duration_seconds: 2400, intensity: "Zona 2", times_per_week: 3 },
      { name: "Bicicleta", kind: "cardio", duration_seconds: 1500, times_per_week: 2 },
      { name: "Mobilidade de quadril e ombro", kind: "mobilidade", duration_seconds: 600, times_per_week: 4 },
    ],
  },
  logged: { workoutIds: ["wB", "wC", "wD", "wE"], since: "2026-11-18" },
  nutrition: {
    title: "Plano de 2.100 kcal",
    meals: ["Ao acordar", "Café da manhã", "Lanche da manhã", "Almoço", "Lanche da tarde", "Pré-treino", "Jantar", "Ceia"].map((name, i) => ({
      name, time: `${String(6 + i * 2).padStart(2, "0")}:30`, calories: 150 + i * 40,
      items: ["2 ovos mexidos", "1 fatia de pão integral", "1 fruta da estação", "Iogurte natural 170 g"].slice(0, 2 + (i % 3)),
    })),
  },
  prescriptions: [
    rx("Creatina", "5 g · Manhã", "Manhã", "08:00"),
    rx("Vitamina D", "2.000 UI · Almoço", "Almoço"),
    rx("Ômega 3", "1 cápsula · Almoço e jantar", "Almoço e jantar"),
    rx("Cafeína fictícia", "100 mg · Pré-treino", "Pré-treino"),
    rx("Whey protein", "30 g · Pós-treino", "Pós-treino"),
    rx("Magnésio", "200 mg · Antes de dormir", "Antes de dormir"),
    rx("Probiótico", "1 cápsula", null),
    rx("Medicamento fictício A", "2,5 mg · subcutânea · 1x por semana", "1x por semana", null, "medication"),
    rx("Medicamento fictício B", "10 mg · oral · à noite", "à noite", null, "medication"),
  ],
  body: [...F.PLAN_SOURCE.body, "Massa livre de gordura: 49,8 kg (avaliação de 07/12/2026)", "Gasto em repouso: 1.450 kcal (avaliação de 07/12/2026)"],
  applications: ["2026-12-21", "2026-12-28", "2027-01-04", "2027-01-11"].map((on) => ({ name: "Medicamento fictício A", on, dose: "2,5 mg" })),
  pendingExams: ["Perfil lipídico", "Ferritina", "TSH"],
};

const long = (s: string, n: number) => Array.from({ length: n }, (_, i) => `${i + 1}. ${s}`).join("\n");
const manual = (s: PlanSource, c: PlanContent, key: ModuleKey, text: string) =>
  editModule(c, buildBlocks(s, c).find((b) => b.def.key === key)!, text, "Dra. Juliana Teste", "2026-12-16T12:00:00Z");

export function fullSections() {
  let c = withSkin(allOn());
  c = manual(FULL_SOURCE, c, "manipulados", "Fórmula descrita na receita à parte (texto de teste).");
  return printedSections(buildBlocks(FULL_SOURCE, c));
}

export const emptySections = () => printedSections(buildBlocks({
  ...F.PLAN_SOURCE, goal: null, weightKg: null, heightCm: null, targetKg: null, weights: [], exams: [], examDocs: [], facts: {}, workout: null, nutrition: null,
  supplements: [], closingConducts: [], visibleHypotheses: [], prescriptions: [], applications: [], diagnoses: [], hidden: [], readings: [], body: [], pendingExams: [],
}, toggleModule(emptyContent(null), "manipulados", true)));

export function editedSections() {
  const talk = "Texto longo escrito à mão pela profissional, com várias orientações de rotina para conferir que nada é cortado, resumido ou reordenado no documento entregue";
  let c = withSkin(allOn());
  for (const [key, n] of [["capa", 2], ["prioridades", 6], ["composicao", 5], ["treino", 14], ["alimentacao", 14], ["suplementos", 6], ["cronograma", 8], ["rotina", 30]] as Array<[ModuleKey, number]>) {
    c = manual(FULL_SOURCE, c, key, long(talk, n));
  }
  return printedSections(buildBlocks(FULL_SOURCE, c));
}
