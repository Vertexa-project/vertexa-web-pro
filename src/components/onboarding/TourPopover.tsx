import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { Button } from "@/components/ui/button";
import { findTarget, placeCard, stepBody, type Box, type TourStep } from "@/lib/onboarding/tourEngine";

const CARD_MAX_WIDTH = 340;
const MARGIN = 12;
const HALO = 6;

export type TourCloseReason = "done" | "skip";

interface Props {
  steps: TourStep[];
  onClose: (reason: TourCloseReason) => void;
}

/**
 * Balão passo a passo com destaque na área real da tela. Sempre dá para sair:
 * "Pular" (ou Esc) em todos os passos e "Concluir" no último — os dois chamam `onClose`.
 */
export function TourPopover({ steps, onClose }: Props) {
  const [index, setIndex] = useState(0);
  const [target, setTarget] = useState<{ box: Box; matched: number } | null>(null);
  const [viewport, setViewport] = useState({ w: window.innerWidth, h: window.innerHeight });
  const [cardHeight, setCardHeight] = useState(200);
  const cardRef = useRef<HTMLDivElement>(null);
  const nextRef = useRef<HTMLButtonElement>(null);

  const step = steps[index];
  const isFirst = index === 0;
  const isLast = index === steps.length - 1;

  const measure = useCallback(() => {
    setViewport({ w: window.innerWidth, h: window.innerHeight });
    const found = step ? findTarget(step) : null;
    if (!found) {
      setTarget(null);
      return;
    }
    const r = found.el.getBoundingClientRect();
    setTarget({ box: { top: r.top, left: r.left, width: r.width, height: r.height }, matched: found.index });
  }, [step]);

  // Leva o alvo para a tela e mede de novo enquanto o layout assenta (animações, carga tardia).
  useEffect(() => {
    const found = step ? findTarget(step) : null;
    if (found && typeof found.el.scrollIntoView === "function") {
      found.el.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
    measure();
    const timers = [100, 400, 900].map((ms) => window.setTimeout(measure, ms));
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, true);
    return () => {
      timers.forEach((t) => window.clearTimeout(t));
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", measure, true);
    };
  }, [step, measure]);

  useLayoutEffect(() => {
    const h = cardRef.current?.getBoundingClientRect().height;
    if (h && Math.abs(h - cardHeight) > 1) setCardHeight(h);
  }, [cardHeight, index, viewport.w]);

  useEffect(() => {
    nextRef.current?.focus();
  }, [index]);

  const goNext = useCallback(() => {
    if (index >= steps.length - 1) onClose("done");
    else setIndex(index + 1);
  }, [index, steps.length, onClose]);
  const goBack = useCallback(() => setIndex((i) => Math.max(0, i - 1)), []);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose("skip");
      } else if (e.key === "ArrowRight") goNext();
      else if (e.key === "ArrowLeft") goBack();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [goNext, goBack, onClose]);

  if (!step) return null;

  const cardWidth = Math.min(CARD_MAX_WIDTH, viewport.w - MARGIN * 2);
  const place = placeCard(target?.box ?? null, viewport, { w: cardWidth, h: cardHeight }, MARGIN);
  const body = stepBody(step, target?.matched ?? null);

  return createPortal(
    <div data-testid="tour-popover" className="fixed inset-0 z-[100]">
      {/* Bloqueia toques na tela por baixo; a saída está sempre no balão (Pular / Esc). */}
      <div className="absolute inset-0" aria-hidden onClick={(e) => e.stopPropagation()} />
      {target ? (
        <div
          data-testid="tour-spotlight"
          aria-hidden
          className="pointer-events-none absolute rounded-xl ring-2 ring-primary"
          style={{
            top: target.box.top - HALO,
            left: target.box.left - HALO,
            width: target.box.width + HALO * 2,
            height: target.box.height + HALO * 2,
            boxShadow: "0 0 0 9999px rgba(0,0,0,0.6)",
          }}
        />
      ) : (
        <div className="pointer-events-none absolute inset-0 bg-black/60" aria-hidden />
      )}
      <div
        ref={cardRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="tour-title"
        aria-describedby="tour-body"
        className="absolute rounded-xl border border-border bg-card p-4 text-foreground shadow-xl"
        style={{ top: place.top, left: place.left, width: cardWidth, maxHeight: viewport.h - MARGIN * 2, overflowY: "auto" }}
      >
        <p className="text-xs font-medium text-muted-foreground" data-testid="tour-counter">
          {index + 1} de {steps.length}
        </p>
        <h2 id="tour-title" className="mt-1 text-base font-semibold">
          {step.title}
        </h2>
        <p id="tour-body" className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
          {body}
        </p>
        <div className="mt-4 flex items-center gap-2">
          <Button type="button" variant="ghost" onClick={() => onClose("skip")} className="text-muted-foreground">
            Pular
          </Button>
          <div className="ml-auto flex gap-2">
            {!isFirst ? (
              <Button type="button" variant="outline" onClick={goBack}>
                Voltar
              </Button>
            ) : null}
            <Button ref={nextRef} type="button" onClick={goNext}>
              {isLast ? "Concluir" : "Próximo"}
            </Button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
