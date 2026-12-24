import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";

const purgeAudio = vi.hoisted(() => vi.fn(async (_: unknown) => undefined));
vi.mock("@/lib/api/clinical", async (orig) => ({ ...(await orig<object>()), purgeAudio }));
vi.mock("@/hooks/useClinical", async (orig) => ({ ...(await orig<object>()), useAgreementSends: () => ({ data: [] }), useVersions: () => ({ data: [] }) }));
vi.mock("@/hooks/useClinicFeatures", () => ({ useClinicFeature: () => false }));

import { FinalizedActions } from "@/components/clinical/FinalizedActions";
import type { Encounter } from "@/lib/api/clinical";

it("apagar o áudio só depois de confirmar", async () => {
  const encounter = { id: "e1", clinic_id: "c1", patient_id: "p1", finalized_at: "2026-12-24T08:00:00Z", audio_deleted_at: null, audio_delete_after: null, template_snapshot: { sections: [] } } as unknown as Encounter;
  render(
    <QueryClientProvider client={new QueryClient()}>
      <FinalizedActions encounter={encounter} fields={{}} people={null} patientName="Teste" clinicName="Clínica" />
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Apagar o áudio agora" }));
  expect(purgeAudio).not.toHaveBeenCalled();
  fireEvent.click(await screen.findByRole("button", { name: "Voltar" }));
  expect(purgeAudio).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Apagar o áudio agora" }));
  fireEvent.click(await screen.findByRole("button", { name: "Apagar o áudio" }));
  await waitFor(() => expect(purgeAudio).toHaveBeenCalledWith({ encounter_id: "e1", now: true }));
});
