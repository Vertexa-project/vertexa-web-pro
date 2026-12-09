import { tidyDayName } from "../../../supabase/functions/_shared/docread/dayName";

export { tidyDayName };
/** "A · Dia 1 · Segunda": letra e nome do treino numa etiqueta só, sem "· ·" (aba do editor, visão do plano). */
export const workoutDayLabel = (letter: string | null | undefined, name: string | null | undefined): string =>
  tidyDayName([(letter ?? "").trim(), tidyDayName(name)].filter(Boolean).join(" · "));
