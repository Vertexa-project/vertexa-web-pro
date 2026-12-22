// Exame aparece sempre pelo nome informado, nunca pelo nome do arquivo (Quadro #3428, C04).
export const UNNAMED_EXAM = "Exame sem nome";
export const examName = (d: { exam_name?: string | null }): string => d.exam_name?.trim() || UNNAMED_EXAM;
/** Título de um documento na tela: exame pelo nome; os demais pelo título. */
export const documentTitle = (d: { kind: string; title: string | null; exam_name?: string | null }, fallback: string): string =>
  d.kind === "exam" ? examName(d) : d.title?.trim() || fallback;
