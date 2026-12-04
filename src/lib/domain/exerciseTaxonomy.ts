/** Classificação estruturada do exercício (cartão 2055, Entrega 1). As listas são fechadas e iguais às do banco (private.exercise_*_keys / mobility_region_keys). */
export const MODALITIES = ["forca", "cardio", "mobilidade", "equilibrio", "estabilidade"] as const;
export type Modality = (typeof MODALITIES)[number];
export const MODALITY_LABEL: Record<Modality, string> = { forca: "Força", cardio: "Cardio", mobilidade: "Mobilidade", equilibrio: "Equilíbrio", estabilidade: "Estabilidade" };

export const EQUIPMENT = ["peso_corporal", "halteres", "barra", "polia", "maquina", "smith", "elastico", "kettlebell", "ergometro", "barra_fixa", "paralelas", "banco", "step", "parede", "colchonete"] as const;
export type Equipment = (typeof EQUIPMENT)[number];
export const EQUIPMENT_LABEL: Record<Equipment, string> = {
  peso_corporal: "Peso do corpo", halteres: "Halteres", barra: "Barra", polia: "Polia", maquina: "Máquina", smith: "Smith", elastico: "Elástico", kettlebell: "Kettlebell",
  ergometro: "Ergômetro (esteira, bike, remo)", barra_fixa: "Barra fixa", paralelas: "Paralelas", banco: "Banco", step: "Step", parede: "Parede", colchonete: "Colchonete",
};

export const MOVEMENT_PATTERNS = [
  "empurrar_horizontal", "empurrar_vertical", "puxar_horizontal", "puxar_vertical", "agachar", "dobradica_quadril", "avanco_unilateral", "isolador",
  "core_flexao", "core_anti_movimento", "cardio_ciclico", "mobilidade", "equilibrio",
] as const;
export type MovementPattern = (typeof MOVEMENT_PATTERNS)[number];
export const PATTERN_LABEL: Record<MovementPattern, string> = {
  empurrar_horizontal: "Empurrar (horizontal)", empurrar_vertical: "Empurrar (vertical)", puxar_horizontal: "Puxar (horizontal)", puxar_vertical: "Puxar (vertical)",
  agachar: "Agachar", dobradica_quadril: "Dobradiça de quadril", avanco_unilateral: "Avanço / unilateral", isolador: "Isolador (uma articulação)",
  core_flexao: "Core: flexão de tronco", core_anti_movimento: "Core: anti-movimento", cardio_ciclico: "Cardio cíclico", mobilidade: "Mobilidade", equilibrio: "Equilíbrio",
};

export const MOBILITY_REGIONS = ["quadril", "tornozelo", "coluna_toracica", "ombros", "core", "equilibrio"] as const;
export type MobilityRegion = (typeof MOBILITY_REGIONS)[number];
export const REGION_LABEL: Record<MobilityRegion, string> = {
  quadril: "Quadril", tornozelo: "Tornozelo", coluna_toracica: "Coluna torácica", ombros: "Ombros", core: "Estabilidade de core", equilibrio: "Equilíbrio",
};

function label<T extends string>(map: Record<T, string>, key: string | null | undefined): string {
  if (!key) return "—";
  return (map as Record<string, string>)[key] ?? key;
}
export const modalityLabel = (k: string | null | undefined) => label(MODALITY_LABEL, k);
export const equipmentLabel = (k: string | null | undefined) => label(EQUIPMENT_LABEL, k);
export const patternLabel = (k: string | null | undefined) => label(PATTERN_LABEL, k);
export const regionLabel = (k: string | null | undefined) => label(REGION_LABEL, k);

export type ClassificationStatus = "classificado" | "pendente";
