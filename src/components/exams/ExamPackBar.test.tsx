// #3428 C09: pedido de um exame só ou em bloco, à escolha. Bloco salvo guarda só quais exames entram.
import { configure, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { addLoose, applyPack, packItems, selectionFits } from "@/lib/domain/examPack";
import { parseExtras } from "../../../supabase/functions/_shared/exame/extras";

const h = vi.hoisted(() => ({ packs: [] as unknown[], save: vi.fn(), archive: vi.fn(), generate: vi.fn(), issue: vi.fn() }));
vi.mock("@/hooks/useFin", () => ({ useFinContext: () => ({ clinicId: "c1", isLoading: false, access: { isAdmin: false, roles: [], can: {} } }) }));
vi.mock("@/hooks/useClinicalDocs", () => ({
  useDocContext: () => ({ clinicId: "c1", access: { kind: "clinical", can_emit: true, can_list: true, can_content: true, can_resend: true, registry_missing: false, provider: "demo", provider_ready: true, is_demo: true }, isLoading: false }),
  useDocMutations: () => ({ refresh: async () => undefined }),
}));
const tpl = (id: string, title: string) => ({ id, origin: "plataforma", scope: "institutional", title, requests: `Solicito ${title}.`, evaluates: null, base_justification: `Base de ${title}.`, cids: [], orientations: [], version: 1, archived_at: null, owner_name: null, can_edit: false, used_count: 0, updated_at: "2026-12-01T10:00:00Z" });
const ROWS = [tpl("t1", "MAPA de 24 horas"), tpl("t2", "Ecocardiograma")];
vi.mock("@/hooks/useExamTemplates", () => ({ useExamTemplates: () => ({ data: ROWS, isLoading: false, isError: false, refetch: vi.fn() }), useSaveExamTemplate: () => ({ mutateAsync: vi.fn(), isPending: false }) }));
vi.mock("@/lib/api/examLabFavorites", () => ({ listLabFavorites: async () => [], toggleLabFavorite: async () => true }));
vi.mock("@/lib/api/examHistory", () => ({ listPastExams: async () => ({ orders: [], results: [] }) }));
vi.mock("@/lib/api/examPacks", () => ({ listExamPacks: async () => h.packs, saveExamPack: h.save, archiveExamPack: h.archive }));
vi.mock("@/lib/api/examRequest", () => ({ generateJustifications: h.generate, issueExamRequest: h.issue }));
import { ExamRequestButton } from "./ExamRequestButton";

vi.setConfig({ testTimeout: 60_000 });
configure({ asyncUtilTimeout: 15_000 }); // servidor de CI carregado: o diálogo com ~100 exames passa de 1 s para montar
const PACK = { id: "k1", scope: "personal", title: "Check-up", can_edit: true, items: [{ kind: "modelo", template_id: "t1" }, { kind: "lab", name: "TSH" }, { kind: "avulso", name: "Tomografia de tórax" }] };
function open() {
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter><ExamRequestButton patientId="p1" /></MemoryRouter></QueryClientProvider>);
  fireEvent.click(screen.getByRole("button", { name: /Novo pedido de exames/ }));
}
beforeEach(() => {
  h.packs = [PACK];
  for (const f of [h.save, h.archive, h.generate, h.issue]) f.mockReset();
  h.save.mockResolvedValue("k2"); h.archive.mockResolvedValue(undefined);
  h.issue.mockResolvedValue({ document_id: "d1", order_id: "o1", already: false });
  h.generate.mockImplementation(async (_p: string, ids: string[], _e: unknown, extras: { key: string }[] = []) => ({ mode: "openai", encounter_date: null, facts: [], items: [...ids, ...extras.map((x) => x.key)].map((id) => ({ template_id: id, justification: `Escrita para ${id}.`, mode: "openai", notes: [] })) }));
});

describe("pedido unitário ou em bloco", () => {
  it("um toque no bloco marca tudo; ainda dá para tirar e somar um a um; a IA escreve todos", async () => {
    open();
    fireEvent.click(await screen.findByRole("button", { name: /^Check-up/ }));
    expect(screen.getByText("3 exames escolhidos")).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "MAPA de 24 horas" })).toBeChecked();
    fireEvent.click(screen.getByRole("checkbox", { name: "MAPA de 24 horas" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Ecocardiograma" }));
    fireEvent.click(screen.getByRole("button", { name: /Escrever as justificativas/ }));
    expect(await screen.findAllByTestId("exam-block")).toHaveLength(3);
    expect(h.generate.mock.calls[0]![3].map((x: { key: string }) => x.key)).toEqual(["avulso:Tomografia de tórax", "lab"]);
    fireEvent.click(screen.getByRole("button", { name: "Emitir pedido" }));
    await waitFor(() => expect(h.issue).toHaveBeenCalled());
    expect(h.issue.mock.calls[0]![0].blocks.map((b: { title: string; justification: string }) => [b.title, b.justification])).toEqual([
      ["Ecocardiograma", "Escrita para t2."], ["Tomografia de tórax", "Escrita para avulso:Tomografia de tórax."], ["Exames laboratoriais", "Escrita para lab."]]);
  });
  it("exame avulso sozinho: pedido de um exame só", async () => {
    open();
    fireEvent.change(screen.getByLabelText("Buscar exame, modelo ou bloco"), { target: { value: "  Raio-X   de joelho " } });
    fireEvent.click(screen.getByRole("button", { name: /como exame avulso/ }));
    expect(screen.getByText("1 exame escolhido")).toBeInTheDocument();
    expect(screen.queryByLabelText("Nome do bloco")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Escrever as justificativas/ }));
    expect(await screen.findAllByTestId("exam-block")).toHaveLength(1);
  });
  it("salva o que está marcado como bloco, só com os exames", async () => {
    h.packs = [];
    open();
    fireEvent.click(screen.getByRole("checkbox", { name: "MAPA de 24 horas" })); fireEvent.click(screen.getByRole("checkbox", { name: "Ecocardiograma" }));
    fireEvent.change(screen.getByLabelText("Nome do bloco"), { target: { value: "Cardio" } });
    fireEvent.click(screen.getByRole("button", { name: /Salvar os 2 como bloco/ }));
    await waitFor(() => expect(h.save.mock.calls[0]![0]).toEqual({ title: "Cardio", items: [{ kind: "modelo", template_id: "t1" }, { kind: "modelo", template_id: "t2" }] }));
    expect(await screen.findByText(/Bloco “Cardio” salvo/)).toBeInTheDocument();
  });
  it("arquivar tem desfazer", async () => {
    open();
    fireEvent.click(await screen.findByRole("button", { name: "Arquivar bloco Check-up" }));
    fireEvent.click(await screen.findByRole("button", { name: "Desfazer" }));
    await waitFor(() => expect(h.archive.mock.calls.map((c) => c[0])).toEqual([{ id: "k1", archived: true }, { id: "k1", archived: false }]));
  });
});

describe("regras do bloco", () => {
  const cur = { templates: ["t1"], labs: ["TSH"], loose: [] };
  it("soma sem repetir e conta o modelo que não existe mais", () => {
    const r = applyPack(cur, [{ kind: "modelo", template_id: "t1" }, { kind: "modelo", template_id: "sumiu" }, { kind: "lab", name: "tsh" }, { kind: "avulso", name: "Raio-X" }], new Set(["t1"]));
    expect(r).toEqual({ next: { templates: ["t1"], labs: ["TSH"], loose: ["Raio-X"] }, missing: 1 });
    expect(packItems(r.next)).toHaveLength(3);
  });
  it("limite de 15; laboratoriais contam como um", () => {
    const l = (n: number) => Array.from({ length: n }, (_, i) => `E${i}`);
    expect(selectionFits({ templates: [], labs: l(30), loose: l(14) })).toBe(true);
    expect(selectionFits({ templates: [], labs: l(1), loose: l(15) })).toBe(false);
  });
  it("avulso repetido ou com nome de modelo já marcado é recusado", () => {
    expect(addLoose(["Raio-X"], "raio-x", []).error).toMatch(/já está/);
    expect(addLoose([], "mapa de 24 horas", ["MAPA de 24 horas"]).error).toMatch(/já está/);
  });
  it("função de IA recusa chave estranha, repetida ou texto grande", () => {
    const ok = { key: "avulso:Raio-X", title: "Raio-X", requests: "Raio-X", base: "" };
    expect(parseExtras(undefined)).toEqual([]);
    expect(parseExtras([ok])).toHaveLength(1);
    for (const bad of [[{ ...ok, key: "t1" }], [ok, ok], [{ ...ok, requests: "x".repeat(2001) }], "x", [null]]) expect(parseExtras(bad)).toBeNull();
  });
});
