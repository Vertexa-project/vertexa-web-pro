// Alinhamento das fotos pela altura do corpo: o profissional marca topo da cabeça e pés (fração da altura da foto). Puro.
export interface BodyMarks { top: number; bottom: number }
export const DEFAULT_MARKS: BodyMarks = { top: 0.08, bottom: 0.94 };
/** Onde a cabeça e os pés caem no quadro final, igual para todas as fotos. */
export const FRAME = { width: 600, height: 800, top: 0.06, bottom: 0.95 } as const;
export const MIN_BODY = 0.3;

export function validMarks(m: BodyMarks): boolean {
  return m.top >= 0 && m.bottom <= 1 && m.bottom - m.top >= MIN_BODY;
}

/** Retângulo onde desenhar a foto inteira no quadro: cabeça e pés nas mesmas linhas, centrada na horizontal. */
export function alignRect(marks: BodyMarks, width: number, height: number): { x: number; y: number; w: number; h: number } {
  const m = validMarks(marks) ? marks : DEFAULT_MARKS;
  const h = ((FRAME.bottom - FRAME.top) * FRAME.height) / (m.bottom - m.top);
  const w = (width / height) * h;
  return { x: (FRAME.width - w) / 2, y: FRAME.top * FRAME.height - m.top * h, w, h };
}
