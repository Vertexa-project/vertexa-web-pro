import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { DocAccess } from "@/lib/api/clinicalDocs";
import type { ExamTemplateRow } from "@/lib/api/examTemplates";

const h = vi.hoisted(() => ({
  rows: [] as unknown[], favs: [] as string[], saveTpl: vi.fn(), generate: vi.fn(), issue: vi.fn(), toggleFav: vi.fn(),
}));
vi.mock("@/hooks/useFin", () => ({ useFinContext: () => ({ clinicId: "c1", isLoading: false, access: { isAdmin: false, roles: [], can: {} } }) }));
vi.mock("@/hooks/useClinicalDocs", () => ({
  useDocContext: () => ({ clinicId: "c1", access: { kind: "clinical", can_emit: true, can_list: true, can_content: true, can_resend: true, registry_missing: false, provider: "demo", provider_ready: true, is_demo: true } satisfies DocAccess, isLoading: false }),
  useDocMutations: () => ({ refresh: async () => undefined }),
}));
vi.mock("@/hooks/useExamTemplates", () => ({
  useExamTemplates: () => ({ data: h.rows, isLoading: false, isError: false, refetch: vi.fn() }),
  useSaveExamTemplate: () => ({ mutateAsync: h.saveTpl, isPending: false }),
}));
vi.mock("@/lib/api/examLabFavorites", () => ({
  listLabFavorites: async () => [...h.favs],
  toggleLabFavorite: async (n: string) => { h.toggleFav(n); const i = h.favs.findIndex((x) => x.toLowerCase() === n.toLowerCase()); if (i >= 0) { h.favs.splice(i, 1); return false; } h.favs.push(n); return true; },
}));
vi.mock("@/lib/api/examHistory", () => ({ listPastExams: async () => ({ orders: [], results: [] }) }));
vi.mock("@/lib/api/examPacks", () => ({ listExamPacks: async () => [], saveExamPack: vi.fn(), archiveExamPack: vi.fn() }));
vi.mock("@/lib/api/examRequest", () => ({ generateJustifications: h.generate, issueExamRequest: h.issue, knownCids: async (c: string[]) => c }));

import { ExamRequestButton } from "./ExamRequestButton";

vi.setConfig({ testTimeout: 60_000 }); // a aba tem ~100 exames × 2 botões: sob carga da suíte inteira passa dos 5 s padrão

const tpl = (id: string, title: string, over: Partial<ExamTemplateRow> = {}): ExamTemplateRow => ({
  id, origin: "plataforma", scope: "institutional", title, requests: `Solicito ${title}.`, evaluates: `Avalia ${title}.`, base_justification: `Base de ${title}.`,
  cids: [], orientations: [], version: 1, archived_at: null, owner_name: null, can_edit: false, used_count: 0, updated_at: "2026-12-01T10:00:00Z", ...over,
});

async function openLab() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={qc}><MemoryRouter><ExamRequestButton patientId="p1" patientName="Paciente Fictício" /></MemoryRouter></QueryClientProvider>);
  fireEvent.click(screen.getByRole("button", { name: /Novo pedido de exames/ }));
  fireEvent.click(screen.getByRole("tab", { name: /Exames laboratoriais/ }));
  await screen.findByRole("region", { name: "Hematologia" });
}
const sec = (n: string) => within(screen.getByRole("region", { name: n }));
const marked = () => screen.queryByRole("list", { name: "Exames marcados" });

beforeEach(() => {
  h.rows = [tpl("t1", "MAPA de 24 horas")];
  h.favs = [];
  for (const f of [h.saveTpl, h.generate, h.issue, h.toggleFav]) f.mockReset();
  h.saveTpl.mockResolvedValue("g1");
  h.generate.mockImplementation(async (_p: string, ids: string[]) => ({ mode: "demo", encounter_date: null, facts: [], items: ids.map((id) => ({ template_id: id, justification: `Justificativa de ${id} com dados.`, mode: "demo", notes: [] })) }));
  h.issue.mockResolvedValue({ document_id: "d1", order_id: "o1", already: false });
});

describe("aba Exames laboratoriais", () => {
  it("um toque marca e outro desmarca; mostra a contagem; remover pela lista", async () => {
    await openLab();
    const tsh = sec("Tireoide").getByRole("button", { name: "TSH" });
    expect(tsh).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(tsh); fireEvent.click(sec("Rins e eletrólitos").getByRole("button", { name: "Cálcio total" }));
    expect(tsh).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("2 exames marcados")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Remover TSH" }));
    expect(screen.getByText("1 exame marcado")).toBeInTheDocument();
    expect(tsh).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(screen.getByRole("button", { name: "Limpar" }));
    expect(marked()).toBeNull();
  });

  it("busca única por sigla (TGP acha ALT) e sem acento", async () => {
    await openLab();
    const input = screen.getByLabelText("Buscar exame, modelo ou bloco");
    const results = () => within(screen.getByRole("region", { name: "Resultados da busca" }));
    fireEvent.change(input, { target: { value: "tgp" } });
    expect(results().getByRole("button", { name: "TGP (ALT)" })).toBeInTheDocument();
    expect(results().queryByRole("button", { name: "TSH" })).toBeNull();
    fireEvent.change(input, { target: { value: "calcio" } });
    expect(results().getByRole("button", { name: "Cálcio total" })).toBeInTheDocument();
  });

  it("estrela favorita e desfavorita; os favoritos vêm primeiro e a estrela tem nome acessível", async () => {
    h.favs = ["T4 livre"];
    await openLab();
    const fav = await screen.findByRole("region", { name: "Favoritos" });
    expect(within(fav).getByRole("button", { name: "Tirar dos favoritos T4 livre" })).toBeInTheDocument();
    // Favoritos aparece antes do catálogo
    expect(fav.compareDocumentPosition(screen.getByRole("region", { name: "Hematologia" })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.click(sec("Tireoide").getByRole("button", { name: "Favoritar TSH" }));
    await waitFor(() => expect(within(screen.getByRole("region", { name: "Favoritos" })).getByRole("button", { name: "Tirar dos favoritos TSH" })).toBeInTheDocument());
    expect(h.toggleFav).toHaveBeenCalledWith("TSH");
    fireEvent.click(within(screen.getByRole("region", { name: "Favoritos" })).getByRole("button", { name: "Tirar dos favoritos T4 livre" }));
    await waitFor(() => expect(within(screen.getByRole("region", { name: "Favoritos" })).queryByRole("button", { name: /T4 livre$/ })).not.toBeInTheDocument());
  });

  it("exame fora do catálogo: digita e aperta Enter", async () => {
    await openLab();
    const input = screen.getByLabelText("Buscar exame, modelo ou bloco");
    fireEvent.change(input, { target: { value: "Anti-Xa" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(screen.getByText("No pedido: 1 exame laboratorial.")).toBeInTheDocument();
    expect(within(screen.getByRole("list", { name: "Exames marcados" })).getByText("Anti-Xa")).toBeInTheDocument();
    expect((input as HTMLInputElement).value).toBe("");
    expect(within(screen.getByRole("region", { name: "Digitados por você" })).getByRole("button", { name: "Favoritar Anti-Xa" })).toBeInTheDocument();
  });

  it("«Adicionar ao pedido» cria o bloco, atualiza se já existir e o pedido sai com os exames em ordem", async () => {
    await openLab();
    expect(screen.getByRole("button", { name: "Adicionar ao pedido" })).toBeDisabled();
    fireEvent.click(sec("Tireoide").getByRole("button", { name: "TSH" }));
    fireEvent.click(sec("Rins e eletrólitos").getByRole("button", { name: "Cálcio total" }));
    fireEvent.click(screen.getByRole("button", { name: "Adicionar ao pedido" }));
    expect(screen.getByText("No pedido: 2 exames laboratoriais.")).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Exames laboratoriais (2)" })).toBeInTheDocument();
    expect(screen.getByText("2 exames escolhidos")).toBeInTheDocument();
    fireEvent.click(sec("Tireoide").getByRole("button", { name: "T4 livre" }));
    fireEvent.click(screen.getByRole("button", { name: "Atualizar no pedido" }));
    expect(screen.getByText("No pedido: 3 exames laboratoriais.")).toBeInTheDocument();
    expect(screen.getByText("3 exames escolhidos")).toBeInTheDocument(); // conta cada exame do bloco

    fireEvent.click(screen.getByRole("button", { name: /Escrever as justificativas/ }));
    expect(await screen.findAllByTestId("exam-block")).toHaveLength(1);
    expect(h.generate).toHaveBeenCalledWith("p1", [], undefined, [{ key: "lab", title: "Exames laboratoriais", requests: "TSH; Cálcio total; T4 livre", base: expect.stringContaining("3 exames") }]); // #3428: laboratorial também passa pela IA
    fireEvent.click(screen.getByRole("button", { name: "Emitir pedido" }));
    await waitFor(() => expect(h.issue).toHaveBeenCalledTimes(1));
    expect(h.issue.mock.calls[0]![0].blocks).toEqual([{ templateId: null, title: "Exames laboratoriais", requests: "TSH; Cálcio total; T4 livre", justification: expect.stringContaining("3 exames"), cids: [], orientations: [] }]);
  });

  it("junto com modelos: a IA recebe os modelos e o bloco laboratorial, que vai por último", async () => {
    await openLab();
    fireEvent.click(sec("Tireoide").getByRole("button", { name: "TSH" }));
    fireEvent.click(screen.getByRole("button", { name: "Adicionar ao pedido" }));
    fireEvent.click(screen.getByRole("tab", { name: /Modelos/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: "MAPA de 24 horas" }));
    expect(screen.getByText("2 exames escolhidos")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Escrever as justificativas/ }));
    const blocks = await screen.findAllByTestId("exam-block");
    expect(blocks).toHaveLength(2);
    expect(h.generate).toHaveBeenCalledWith("p1", ["t1"], undefined, [expect.objectContaining({ key: "lab", requests: "TSH" })]);
    expect(within(blocks[1]!).getByText(/2\. Exames laboratoriais/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Emitir pedido" }));
    await waitFor(() => expect(h.issue).toHaveBeenCalled());
    expect(h.issue.mock.calls[0]![0].blocks.map((b: { templateId: string | null }) => b.templateId)).toEqual(["t1", null]);
  });

  it("salvar como meu grupo: modelo pessoal com os exames marcados em ordem", async () => {
    await openLab();
    fireEvent.click(sec("Tireoide").getByRole("button", { name: "TSH" }));
    fireEvent.click(sec("Tireoide").getByRole("button", { name: "T4 livre" }));
    fireEvent.click(screen.getByRole("button", { name: /Salvar como meu grupo/ }));
    expect(await screen.findByText("Dê um nome ao grupo.")).toBeInTheDocument();
    expect(h.saveTpl).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("Nome do grupo"), { target: { value: "Tireoide básica" } });
    fireEvent.click(screen.getByRole("button", { name: /Salvar como meu grupo/ }));
    await waitFor(() => expect(h.saveTpl).toHaveBeenCalledTimes(1));
    expect(h.saveTpl.mock.calls[0]![0]).toMatchObject({ id: null, scope: "personal", title: "Tireoide básica", requests: "TSH; T4 livre", cids: [], orientations: [] });
    expect(await screen.findByText(/Grupo “Tireoide básica” salvo/)).toBeInTheDocument();
  });

  it("nome de grupo repetido mostra o erro do servidor", async () => {
    h.saveTpl.mockRejectedValue({ code: "23505", message: "duplicate" });
    await openLab();
    fireEvent.click(sec("Tireoide").getByRole("button", { name: "TSH" }));
    fireEvent.change(screen.getByLabelText("Nome do grupo"), { target: { value: "Tireoide" } });
    fireEvent.click(screen.getByRole("button", { name: /Salvar como meu grupo/ }));
    expect(await screen.findByText(/Já existe um modelo com esse nome/)).toBeInTheDocument();
  });

  it("«Meus grupos» marca todos os exames do grupo de uma vez e não repete; modelo pessoal comum não vira grupo", async () => {
    h.rows = [
      tpl("g1", "Tireoide completa", { origin: "pessoal", scope: "personal", evaluates: "Grupo de exames laboratoriais", requests: "TSH; T4 livre; Anti-TPO; Exame fora do catálogo", can_edit: true }),
      tpl("t3", "Meu Holter", { origin: "pessoal", scope: "personal", can_edit: true }),
      tpl("t4", "Grupo da clínica", { origin: "clinica", evaluates: "Grupo de exames laboratoriais" }),
    ];
    await openLab();
    const g = screen.getByRole("region", { name: "Meus grupos" });
    expect(within(g).getAllByRole("button")).toHaveLength(1);
    fireEvent.click(sec("Tireoide").getByRole("button", { name: "TSH" }));
    fireEvent.click(within(g).getByRole("button", { name: /Tireoide completa/ }));
    expect(screen.getByText("4 exames marcados")).toBeInTheDocument();
    expect(within(screen.getByRole("list", { name: "Exames marcados" })).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["TSH", "T4 livre", "Anti-TPO", "Exame fora do catálogo"]);
  });

  it("pedido grande demais não deixa marcar mais", async () => {
    await openLab();
    const input = screen.getByLabelText("Buscar exame, modelo ou bloco");
    for (let i = 0; i < 40; i++) { fireEvent.change(input, { target: { value: `Exame digitado ${i} ${"x".repeat(60)}` } }); fireEvent.keyDown(input, { key: "Enter" }); }
    expect(await screen.findByText(/O pedido ficou grande demais/)).toBeInTheDocument();
  });

  it("não é possível passar de 15 exames no pedido", async () => {
    h.rows = Array.from({ length: 15 }, (_, i) => tpl(`m${i}`, `Modelo ${i}`));
    await openLab();
    fireEvent.click(sec("Tireoide").getByRole("button", { name: "TSH" }));
    fireEvent.click(screen.getByRole("tab", { name: /Modelos/ }));
    for (let i = 0; i < 15; i++) fireEvent.click(screen.getByRole("checkbox", { name: `Modelo ${i}` }));
    fireEvent.click(screen.getByRole("tab", { name: /Exames laboratoriais/ }));
    fireEvent.click(screen.getByRole("button", { name: "Adicionar ao pedido" }));
    expect(await screen.findByText(/No máximo 15 exames por pedido/)).toBeInTheDocument();
  });
});
