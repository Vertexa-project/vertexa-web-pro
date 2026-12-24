import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ state: null as unknown, calls: [] as Array<string | null> }));
vi.mock("@/hooks/useReturnReport", () => ({
  useReturnReportState: () => ({ data: h.state, isError: false }),
  usePlanSource: (a: { encounterId: string | null; enabled: boolean }) => { if (a.enabled) h.calls.push(a.encounterId); return { data: undefined, isError: false }; },
  useSaveReturnReport: () => ({ isPending: false }), useApprovePlan: () => ({ isPending: false }),
}));
vi.mock("@/hooks/useCurrentProfessional", () => ({ useCurrentProfessional: () => ({ data: null }), useCurrentProfessionalName: () => ({ data: null }) }));
vi.mock("@tanstack/react-query", () => ({ useQuery: () => ({ data: null }) }));
vi.mock("@/lib/api/patientDocs", () => ({ getPdocProfile: vi.fn() }));
vi.mock("@/components/patient/docimport/pdfRenderer", () => ({ preloadPdfRenderer: vi.fn() }));

import { usePlanEditor } from "./usePlanEditor";

const state = (encounterId: string | null | undefined) => ({
  draft: encounterId === undefined ? null : { id: "r1", encounterId, content: { periodFrom: null }, milestones: [], updatedAt: "" },
  lastIssuedOn: null, lastContent: null, lastMilestones: [],
});
beforeEach(() => { h.calls = []; });

it("salvar ou aprovar não troca o atendimento lido: a tela não se remonta (#3428, 390 px)", async () => {
  h.state = state(undefined);
  const v = renderHook(() => usePlanEditor("p1", "Ana", null));
  await waitFor(() => expect(h.calls.length).toBeGreaterThan(0));
  await act(async () => { h.state = state("e9"); v.rerender(); }); // rascunho salvo ganha o atendimento do fechamento
  await act(async () => { h.state = state(undefined); v.rerender(); }); // aprovado: o rascunho some
  expect(new Set(h.calls)).toEqual(new Set([null]));
});
it("rascunho de um atendimento reabre com ele", async () => {
  h.state = state("e9");
  renderHook(() => usePlanEditor("p1", "Ana", null));
  await waitFor(() => expect(h.calls).toContain("e9"));
  expect(new Set(h.calls)).toEqual(new Set(["e9"]));
});
