// Biblioteca de teste do editor de treino (Quadro #2694): itens no formato do banco (o que o editor lê), sem rede.
import { UNCLASSIFIED } from "@/lib/domain/exerciseLibrary";
import type { EditorItem, EquipmentPt, MuscleGroupPt, SetEntry } from "@/lib/domain/workoutEditor";

let n = 0;
export function makeItem(name: string, group: MuscleGroupPt | null, equipmentPt: EquipmentPt | null, extra: Partial<EditorItem> = {}): EditorItem {
  n += 1;
  return {
    ...UNCLASSIFIED, id: extra.id ?? `lib_${n}`, name, groupKey: (group ?? "x").toLowerCase(), groupLabel: group ?? "Outro", groupOrder: 0, sortOrder: n, aliases: [], muscleGroups: [],
    mediaUrl: "", gifUrl: "", modality: "forca", group, equipmentPt, defaultSets: null, defaultRestS: null, defaultRir: null, isCompound: false, clinicId: null, swapPattern: null, suggestRank: null, ...extra,
  };
}
const W: SetEntry[] = [{ type: "working", count: 3, reps: "10-15", technique: null }];

/** ~20 itens que cobrem os casos do cartão (quadriceps/leg, filtros, padrões, mobilidade e cardio). */
export function sampleLibrary(): EditorItem[] {
  return [
    makeItem("Supino reto com barra", "Peito", "Barra", { id: "peito_supino-barra", aliases: ["bench press"], isCompound: true, muscleGroups: ["chest", "triceps"] }),
    makeItem("Supino inclinado com halteres", "Peito", "Halter", { id: "peito_inc-halter", isCompound: true, muscleGroups: ["chest"] }),
    makeItem("Crucifixo máquina", "Peito", "Máquina", { id: "peito_fly", aliases: ["peck deck"], muscleGroups: ["chest"] }),
    makeItem("Puxada frontal aberta na polia", "Costas", "Polia", { id: "costas_puxada", aliases: ["pulldown", "lat pulldown"], isCompound: true, muscleGroups: ["lats"] }),
    makeItem("Remada baixa na polia", "Costas", "Polia", { id: "costas_remada", isCompound: true, muscleGroups: ["lats"] }),
    makeItem("Rosca direta com barra", "Bíceps", "Barra", { id: "biceps_rosca", defaultSets: W, defaultRestS: 60, defaultRir: "0-1", muscleGroups: ["biceps"] }),
    makeItem("Tríceps corda na polia", "Tríceps", "Polia", { id: "triceps_corda", muscleGroups: ["triceps"] }),
    makeItem("Agachamento livre com barra", "Quadríceps", "Barra", { id: "quad_agach", aliases: ["squat"], isCompound: true, muscleGroups: ["quadriceps", "glutes"] }),
    makeItem("Leg press 45°", "Quadríceps", "Máquina", { id: "quad_legpress", aliases: ["leg press", "leg"], isCompound: true, muscleGroups: ["quadriceps", "glutes"] }),
    makeItem("Cadeira extensora", "Quadríceps", "Máquina", { id: "quad_ext", aliases: ["leg extension", "extensora"], muscleGroups: ["quadriceps"] }),
    makeItem("Mesa flexora", "Posterior", "Máquina", { id: "post_mesa", aliases: ["leg curl"], muscleGroups: ["hamstrings"] }),
    makeItem("Stiff com barra", "Posterior", "Barra", { id: "post_stiff", isCompound: true, muscleGroups: ["hamstrings"] }),
    makeItem("Elevação pélvica no banco", "Glúteo", "Peso corporal", { id: "glut_pelv", aliases: ["hip thrust"], isCompound: true, muscleGroups: ["glutes"] }),
    makeItem("Panturrilha em pé na máquina", "Panturrilha", "Máquina", { id: "pant_pe", muscleGroups: ["calves"] }),
    makeItem("Prancha frontal", "Core", "Peso corporal", { id: "core_prancha", aliases: ["plank"], muscleGroups: ["abs"] }),
    makeItem("Rosca com elástico", "Bíceps", "Elástico", { id: "biceps_elastico", muscleGroups: ["biceps"] }),
    makeItem("Gato-camelo", "Mobilidade", "Peso corporal", { id: "mob_gato", modality: "mobilidade", mobilityRegions: ["coluna_toracica"] }),
    makeItem("Bicicleta ergométrica", null, null, { id: "cardio_bike", modality: "cardio", groupKey: "cardio", groupLabel: "Cardio" }),
  ];
}

/** ~150 itens para medir o filtro. */
export function bigLibrary(count = 154): EditorItem[] {
  const groups = ["Peito", "Costas", "Ombro", "Bíceps", "Tríceps", "Quadríceps", "Posterior", "Glúteo", "Panturrilha", "Core", "Mobilidade"] as const;
  const eq = ["Máquina", "Halter", "Barra", "Polia", "Peso corporal", "Elástico"] as const;
  return Array.from({ length: count }, (_, i) => makeItem(`Exercício número ${i} de ${groups[i % 11]} com ${eq[i % 6]}`, groups[i % 11], eq[i % 6], { id: `big_${i}`, aliases: [`alias ${i}`, `sinonimo ${i} em ingles`], isCompound: i % 3 === 0 }));
}

// ───────── Sugestão (Quadro #2695)
/** Costas, Bíceps, Quadríceps, Posterior e Glúteo com padrão de movimento e ordem do padrão Vertexa, como a migração grava. */
export function suggestLibrary(): EditorItem[] {
  const s = (name: string, group: MuscleGroupPt, eq: EquipmentPt, pattern: string, rank: number, compound: boolean, id: string) =>
    makeItem(name, group, eq, { id, swapPattern: pattern, suggestRank: rank, isCompound: compound, muscleGroups: [] });
  return [
    s("Rosca direta com barra", "Bíceps", "Barra", "flexao_cotovelo", 1, false, "b1"),
    s("Rosca martelo com halteres", "Bíceps", "Halter", "flexao_cotovelo", 2, false, "b2"),
    s("Rosca inclinada com halteres", "Bíceps", "Halter", "flexao_cotovelo", 3, false, "b3"),
    s("Rosca na máquina", "Bíceps", "Máquina", "flexao_cotovelo", 4, false, "b4"),
    s("Rosca Scott", "Bíceps", "Barra", "flexao_cotovelo", 5, false, "b5"),
    s("Rosca na polia", "Bíceps", "Polia", "flexao_cotovelo", 6, false, "b6"),
    s("Pulldown com corda", "Costas", "Polia", "puxar_vertical", 6, false, "c6"),
    s("Puxada frontal aberta na polia", "Costas", "Polia", "puxar_vertical", 1, true, "c1"),
    s("Puxada com triângulo na polia", "Costas", "Polia", "puxar_vertical", 2, true, "c2"),
    s("Remada baixa na polia", "Costas", "Polia", "puxar_horizontal", 3, true, "c3"),
    s("Remada curvada com barra", "Costas", "Barra", "puxar_horizontal", 4, true, "c4"),
    s("Remada unilateral com halter", "Costas", "Halter", "puxar_horizontal", 5, true, "c5"),
    s("Barra fixa pronada", "Costas", "Peso corporal", "puxar_vertical", 7, true, "c7"),
    s("Agachamento livre com barra", "Quadríceps", "Barra", "agachar", 1, true, "q1"),
    s("Leg press 45°", "Quadríceps", "Máquina", "agachar", 2, true, "q2"),
    s("Afundo com halteres", "Quadríceps", "Halter", "agachar", 3, true, "q3"),
    s("Cadeira extensora", "Quadríceps", "Máquina", "extensao_joelho", 4, false, "q4"),
    s("Stiff com barra", "Posterior", "Barra", "dobrar_quadril", 1, true, "p1"),
    s("Stiff com halteres", "Posterior", "Halter", "dobrar_quadril", 2, true, "p2"),
    s("Cadeira flexora", "Posterior", "Máquina", "flexao_joelho", 3, false, "p3"),
    s("Mesa flexora", "Posterior", "Máquina", "flexao_joelho", 4, false, "p4"),
    s("Elevação pélvica no banco", "Glúteo", "Peso corporal", "extensao_quadril", 1, true, "g1"),
    s("Glúteo na polia (coice)", "Glúteo", "Polia", "extensao_quadril", 2, false, "g2"),
    s("Abdução na máquina", "Glúteo", "Máquina", "abducao_quadril", 3, false, "g3"),
    s("Supino reto com barra", "Peito", "Barra", "empurrar_horizontal", 1, true, "h1"),
    s("Supino inclinado com halteres", "Peito", "Halter", "empurrar_inclinado", 2, true, "h2"),
    s("Crucifixo máquina", "Peito", "Máquina", "aducao_ombro", 3, false, "h3"),
    s("Desenvolvimento com halteres", "Ombro", "Halter", "empurrar_vertical", 1, true, "o1"),
    s("Elevação lateral com halteres", "Ombro", "Halter", "abducao_ombro", 2, false, "o2"),
    s("Tríceps corda na polia", "Tríceps", "Polia", "extensao_cotovelo", 1, false, "t1"),
  ];
}
