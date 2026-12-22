import { Suspense } from "react";
import { Outlet } from "react-router-dom";

import { CommercialObserveBanner } from "@/components/billing/CommercialObserveBanner";
import { LoadingState } from "@/components/feedback/LoadingState";
import { OnboardingTutorialProvider } from "@/components/onboarding/OnboardingTutorial";
import { VertexaAiProvider } from "@/components/vertexa-ai/VertexaAiProvider";
import { Sidebar } from "./Sidebar";
import { Topbar } from "./Topbar";

export function AppShell() {
  return (
    <VertexaAiProvider>
      <OnboardingTutorialProvider audience="clinic">
        <div className="flex h-screen overflow-hidden bg-background">
          <Sidebar />
          <div className="flex min-w-0 flex-1 flex-col">
            <Topbar />
            <CommercialObserveBanner />
            {/* relative: campo oculto (sr-only) e outros absolutos ficam presos à área que rola; sem isso esticam a página e sobra um vão em branco. */}
            <main className="relative flex-1 overflow-y-auto">
              <div className="mx-auto w-full max-w-7xl px-4 py-5 md:px-[22px] md:py-[22px]">
                <Suspense fallback={<LoadingState />}>
                  <Outlet />
                </Suspense>
              </div>
            </main>
          </div>
        </div>
      </OnboardingTutorialProvider>
    </VertexaAiProvider>
  );
}
