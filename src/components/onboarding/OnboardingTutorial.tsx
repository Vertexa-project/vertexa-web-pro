import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { ListChecks, PlayCircle } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useClinicTourContext } from "@/hooks/useClinicTourContext";
import {
  useMarkTourSeen,
  useTourSeenVersion,
  useTutorialVideo,
} from "@/hooks/useOnboardingTutorial";
import type { TutorialAudience } from "@/lib/api/onboardingTutorials";
import { isTourPending, TOUR_VERSION } from "@/lib/onboarding/tourEngine";
import { buildClinicTourSteps } from "./clinicTourSteps";
import { TourPopover } from "./TourPopover";
import { TutorialContext, type TutorialControls } from "./tutorialContext";

type Mode = "none" | "choose" | "tour" | "video";

/**
 * Tutorial da web (cartões 1087 e 2578). Abre sozinho o passo a passo uma vez para todo usuário que
 * ainda não o viu (inclusive cadastros antigos); Pular/Esc/Concluir fecham e marcam como visto no
 * servidor. O botão Tutorial do topo abre a escolha entre passo a passo e vídeo (se houver).
 */
export function OnboardingTutorialProvider({
  audience,
  children,
}: {
  audience: TutorialAudience;
  children: ReactNode;
}) {
  const seen = useTourSeenVersion(audience);
  const video = useTutorialVideo(audience);
  const markSeen = useMarkTourSeen(audience);
  const { ready, context } = useClinicTourContext();
  const [mode, setMode] = useState<Mode>("none");
  const autoOpened = useRef(false);
  const pending = isTourPending(seen.data);
  const videoData = video.data ?? null;
  const steps = useMemo(() => buildClinicTourSteps(context), [context]);

  useEffect(() => {
    if (pending && ready && !autoOpened.current) {
      autoOpened.current = true;
      setMode("tour");
    }
  }, [pending, ready]);

  const closeTour = useCallback(() => {
    setMode("none");
    if (pending && !markSeen.isPending) markSeen.mutate(TOUR_VERSION);
  }, [pending, markSeen]);

  const controls = useMemo<TutorialControls>(
    () => ({
      available: true,
      hasVideo: Boolean(videoData),
      open: () => setMode("choose"),
    }),
    [videoData],
  );

  return (
    <TutorialContext.Provider value={controls}>
      {children}
      {mode === "tour" ? (
        <TourPopover steps={steps} onClose={closeTour} />
      ) : null}
      <Dialog
        open={mode === "choose"}
        onOpenChange={(next) => !next && setMode("none")}
      >
        <DialogContent className="max-w-sm" data-testid="tutorial-chooser">
          <DialogHeader>
            <DialogTitle>Tutorial</DialogTitle>
            <DialogDescription>
              Como você quer aprender a usar o sistema?
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-2">
            <Button
              className="w-full justify-start"
              onClick={() => setMode("tour")}
            >
              <ListChecks aria-hidden /> Ver passo a passo
            </Button>
            {videoData ? (
              <Button
                variant="outline"
                className="w-full justify-start"
                onClick={() => setMode("video")}
              >
                <PlayCircle aria-hidden /> Ver vídeo
              </Button>
            ) : null}
          </DialogBody>
        </DialogContent>
      </Dialog>
      {videoData ? (
        <Dialog
          open={mode === "video"}
          onOpenChange={(next) => !next && setMode("none")}
        >
          <DialogContent
            className="max-w-3xl"
            data-testid="onboarding-tutorial"
          >
            <DialogHeader>
              <DialogTitle>{videoData.title || "Bem-vindo à Vertexa"}</DialogTitle>
              <DialogDescription>
                Um vídeo curto para você começar a usar sozinho.
              </DialogDescription>
            </DialogHeader>
            <DialogBody className="px-0 py-0 sm:px-6 sm:py-4">
              {videoData.kind === "youtube" ? (
                <iframe
                  key={videoData.src}
                  src={videoData.src}
                  title="Vídeo do tutorial"
                  allow="accelerometer; encrypted-media; picture-in-picture"
                  allowFullScreen
                  referrerPolicy="strict-origin-when-cross-origin"
                  className="aspect-video w-full bg-black sm:rounded-md"
                />
              ) : (
                <video
                  key={videoData.src}
                  src={videoData.src}
                  controls
                  playsInline
                  preload="metadata"
                  className="aspect-video max-h-[60vh] w-full bg-black sm:rounded-md"
                  aria-label="Vídeo do tutorial"
                />
              )}
            </DialogBody>
          </DialogContent>
        </Dialog>
      ) : null}
    </TutorialContext.Provider>
  );
}
