// Biblioteca de teste do editor de treino (Quadro #2694): itens no formato do banco (o que o editor lê), sem rede.
import { UNCLASSIFIED } from "@/lib/domain/exerciseLibrary";
import type { EditorItem, EquipmentPt, MuscleGroupPt, SetEntry } from "@/lib/domain/workoutEditor";

let n = 0;
export function makeItem(name: string, group: MuscleGroupPt | null, equipmentPt: EquipmentPt | null, extra: Partial<EditorItem> = {}): EditorItem {
  n += 1;
  return {
    ...UNCLASSIFIED, id: extra.id ?? `lib_${n}`, name, groupKey: (group ?? "x").toLowerCase(), groupLabel: group ?? "Outro", groupOrder: 0, sortOrder: n, aliases: [], muscleGroups: [],
    mediaUrl: "", gifUrl: "", modality: "forca", group, equipmentPt, defaultSets: null, defaultRestS: null, defaultRir: null, isCompound: false, clinicId: null, ...extra,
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
