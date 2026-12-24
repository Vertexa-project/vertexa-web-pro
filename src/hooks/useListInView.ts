import { useLayoutEffect, useRef } from "react";

const GAP = 8;

function scrollerOf(el: HTMLElement): HTMLElement | null {
  for (let p = el.parentElement; p; p = p.parentElement) {
    if (/(auto|scroll)/.test(getComputedStyle(p).overflowY)) return p;
  }
  return null;
}

/** Quanto rolar para a lista caber na área visível, sem esconder o campo que fica em cima dela. */
export function listScrollDelta(list: { bottom: number }, field: { top: number }, area: { top: number; bottom: number }): number {
  const below = list.bottom + GAP - area.bottom;
  if (below <= 0) return 0;
  return Math.max(0, Math.min(below, field.top - GAP - area.top));
}

/**
 * Lista de sugestões aberta embaixo do campo, dentro de formulário que rola: rola o formulário até a lista
 * aparecer, senão ela fica atrás do rodapé no celular (Quadro #3428, D312). Vale também quando o teclado do
 * celular abre depois. A lista precisa ser filha direta da caixa do campo; `size` muda com o tamanho da lista.
 */
export function useListInView<T extends HTMLElement>(open: boolean, size: number) {
  const ref = useRef<T | null>(null);
  useLayoutEffect(() => {
    if (!open) return;
    const show = () => {
      const list = ref.current;
      const field = list?.parentElement;
      if (!list || !field) return;
      const scroller = scrollerOf(field);
      const box = scroller?.getBoundingClientRect();
      const vv = window.visualViewport;
      const screenTop = vv?.offsetTop ?? 0;
      const screenBottom = screenTop + (vv?.height ?? window.innerHeight);
      const area = { top: Math.max(box?.top ?? 0, screenTop), bottom: Math.min(box?.bottom ?? screenBottom, screenBottom) };
      const delta = listScrollDelta(list.getBoundingClientRect(), field.getBoundingClientRect(), area);
      if (delta > 0) (scroller ?? document.scrollingElement ?? document.documentElement).scrollTop += delta;
    };
    show();
    window.visualViewport?.addEventListener("resize", show);
    return () => window.visualViewport?.removeEventListener("resize", show);
  }, [open, size]);
  return ref;
}
