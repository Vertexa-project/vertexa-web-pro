import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import {
  getMyTourSeenVersion,
  getMyTutorialVideo,
  listPlatformOnboardingTutorials,
  markTourSeen,
  savePlatformOnboardingTutorial,
  type SaveOnboardingTutorialInput,
  type TutorialAudience,
} from "@/lib/api/onboardingTutorials";

const keys = {
  seen: (audience: TutorialAudience) =>
    ["onboardingTour", audience, "seen"] as const,
  video: (audience: TutorialAudience) =>
    ["onboardingTutorial", audience, "video"] as const,
  platform: ["platform", "onboardingTutorials"] as const,
};

export function useTourSeenVersion(audience: TutorialAudience) {
  return useQuery({
    queryKey: keys.seen(audience),
    queryFn: () => getMyTourSeenVersion(audience),
    staleTime: 10 * 60_000,
    retry: false,
  });
}

export function useTutorialVideo(audience: TutorialAudience) {
  return useQuery({
    queryKey: keys.video(audience),
    queryFn: () => getMyTutorialVideo(audience),
    staleTime: 10 * 60_000,
    retry: false,
  });
}

export function useMarkTourSeen(audience: TutorialAudience) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (version: number) => markTourSeen(audience, version),
    onSuccess: (_d, version) => {
      qc.setQueryData(keys.seen(audience), (old: unknown) =>
        Math.max(typeof old === "number" ? old : 0, version),
      );
    },
  });
}

export function usePlatformOnboardingTutorials(enabled: boolean) {
  return useQuery({
    queryKey: keys.platform,
    queryFn: listPlatformOnboardingTutorials,
    enabled,
    staleTime: 15_000,
    retry: false,
  });
}

export function useSavePlatformOnboardingTutorial() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: SaveOnboardingTutorialInput) =>
      savePlatformOnboardingTutorial(input),
    onSuccess: (_d, input) => {
      void qc.invalidateQueries({ queryKey: keys.platform });
      void qc.invalidateQueries({ queryKey: keys.video(input.audience) });
    },
  });
}
