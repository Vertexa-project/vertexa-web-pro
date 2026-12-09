/**
 * Regras do passo a passo (cartão 2578): passos, achar o alvo na tela e posicionar o balão.
 * Sem React aqui: tudo é função pura, testável sem navegador.
 */
export interface TourStep {
  id: string;
  title: string;
  body: string;
  /** Seletores CSS do que destacar; vale o primeiro que estiver visível. Sem achar nenhum, o balão fica no centro. */
  targets?: string[];
  /** Texto usado quando só o 2º alvo em diante está visível (ex.: menu fechado no celular). */
  fallbackBody?: string;
}

export interface Box {
  top: number;
  left: number;
  width: number;
  height: number;
}

export interface Placement {
  top: number;
  left: number;
  side: "above" | "below" | "center";
}

/** Versão do passo a passo: subir este número faz o tour aparecer de novo para todos. */
export const TOUR_VERSION = 1;

/** O tour ainda precisa aparecer? `seen` = última versão vista (0 = nunca viu). */
export function isTourPending(seen: number | null | undefined, version: number = TOUR_VERSION): boolean {
  return typeof seen === "number" && seen < version;
}

export function isUsableBox(box: Box): boolean {
  return box.width > 0 && box.height > 0;
}

/** Primeiro alvo visível do passo (com o índice do seletor que valeu). */
export function findTarget(
  step: Pick<TourStep, "targets">,
  root: ParentNode = document,
): { el: HTMLElement; index: number } | null {
  const selectors = step.targets ?? [];
  for (let i = 0; i < selectors.length; i += 1) {
    let list: NodeListOf<Element>;
    try {
      list = root.querySelectorAll(selectors[i]);
    } catch {
      continue;
    }
    for (const el of Array.from(list)) {
      if (el instanceof HTMLElement && isUsableBox(el.getBoundingClientRect())) return { el, index: i };
    }
  }
  return null;
}

export function stepBody(step: TourStep, matchedIndex: number | null): string {
  return matchedIndex !== null && matchedIndex > 0 && step.fallbackBody ? step.fallbackBody : step.body;
}

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(v, Math.max(min, max)));

/** Onde pôr o balão: abaixo do alvo, senão acima, senão no centro; sempre dentro da tela. */
export function placeCard(
  target: Box | null,
  viewport: { w: number; h: number },
  card: { w: number; h: number },
  margin = 12,
  gap = 12,
): Placement {
  const centerLeft = clamp((viewport.w - card.w) / 2, margin, viewport.w - card.w - margin);
  if (!target) {
    return { top: clamp((viewport.h - card.h) / 2, margin, viewport.h - card.h - margin), left: centerLeft, side: "center" };
  }
  const left = clamp(target.left + target.width / 2 - card.w / 2, margin, viewport.w - card.w - margin);
  const spaceBelow = viewport.h - (target.top + target.height) - gap - margin;
  const spaceAbove = target.top - gap - margin;
  if (card.h <= spaceBelow) return { top: target.top + target.height + gap, left, side: "below" };
  if (card.h <= spaceAbove) return { top: target.top - gap - card.h, left, side: "above" };
  return { top: clamp((viewport.h - card.h) / 2, margin, viewport.h - card.h - margin), left: centerLeft, side: "center" };
}
