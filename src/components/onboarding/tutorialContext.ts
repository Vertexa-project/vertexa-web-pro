import { createContext, useContext } from "react";

export interface TutorialControls {
  /** O botão Tutorial está sempre disponível: o passo a passo não depende de vídeo. */
  available: boolean;
  /** true quando há vídeo publicado para este público. */
  hasVideo: boolean;
  /** Abre a escolha: ver passo a passo ou (se houver) ver vídeo. */
  open: () => void;
}

export const TutorialContext = createContext<TutorialControls>({
  available: false,
  hasVideo: false,
  open: () => {},
});

export function useOnboardingTutorialControls(): TutorialControls {
  return useContext(TutorialContext);
}
