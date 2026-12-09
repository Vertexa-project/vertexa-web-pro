import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ExamTemplateRow } from "@/lib/api/examTemplates";

const h = vi.hoisted(() => ({
  access: { isLoading: false, canOpen: true, canInstitutional: true, canPersonal: true },
  rows: [] as unknown[],
  save: vi.fn(async (..._a: unknown[]) => "id"),
  dup: vi.fn(async (..._a: unknown[]) => "id"),
  archive: vi.fn(async (..._a: unknown[]) => undefined),
  includeArchived: [] as boolean[],
}));
vi.mock("@/hooks/useTemplatesAccess", () => ({ useTemplatesAccess: () => h.access }));
vi.mock("@/hooks/useExamTemplates", () => ({
  useExamTemplates: (includeArchived: boolean) => { h.includeArchived.push(includeArchived); return { data: h.rows.filter((r) => includeArchived || !(r as ExamTemplateRow).archived_at), isLoading: false, isError: false }; },
  useSaveExamTemplate: () => ({ mutateAsync: h.save, isPending: false }),
  useDuplicateExamTemplate: () => ({ mutateAsync: h.dup }),
  useArchiveExamTemplate: () => ({ mutateAsync: h.archive }),
}));

import { ExamTemplatesPage } from "./ExamTemplatesPage";

const row = (id: string, over: Partial<ExamTemplateRow> = {}): ExamTemplateRow => ({
  id, origin: "clinica", scope: "institutional", title: `Exame ${id}`, requests: "Solicito o exame.", evaluates: null, base_justification: "Base.", cids: [{ code: "E66.3", label: "Sobrepeso" }],
  orientations: ["Jejum."], version: 1, archived_at: null, owner_name: null, can_edit: true, used_count: 0, updated_at: "2026-12-01T10:00:00Z", ...over,
});

beforeEach(() => {
  Object.assign(h.access, { isLoading: false, canOpen: true, canInstitutional: true, canPersonal: true });
  h.rows = [
    row("p1", { origin: "pessoal", scope: "personal", title: "Meu Holter", used_count: 2 }),
    row("c1", { title: "Cintilografia" }),
    row("v1", { origin: "plataforma", title: "MAPA de 24 horas", evaluates: "Pressão durante o dia e o sono.", can_edit: false }),
    row("a1", { origin: "pessoal", scope: "personal", title: "Modelo velho", archived_at: "2026-12-02T10:00:00Z" }),
  ];
  h.includeArchived = [];
  for (const f of [h.save, h.dup, h.archive]) f.mockClear();
});

describe("Configurações › Modelos de pedido de exame", () => {
  it("Recepção, Financeiro e Estoque não entram: aviso sem lista nem botão", () => {
    h.access.canOpen = false;
    render(<ExamTemplatesPage />);
    expect(screen.getByText(/Seu acesso não inclui esta área/)).toBeInTheDocument();
    expect(screen.queryByTestId("exam-template-card")).toBeNull();
    expect(screen.queryByRole("button", { name: /Novo modelo/ })).toBeNull();
  });

  it("agrupa em meus modelos, da clínica e da Vertexa; arquivado só aparece se pedir", () => {
    render(<ExamTemplatesPage />);
    expect(within(screen.getByRole("region", { name: "Meus modelos" })).getByText("Meu Holter")).toBeInTheDocument();
    expect(within(screen.getByRole("region", { name: "Meus modelos" })).getByText(/usado em 2 pedidos/)).toBeInTheDocument();
    expect(within(screen.getByRole("region", { name: "Modelos da clínica" })).getByText("Cintilografia")).toBeInTheDocument();
    expect(within(screen.getByRole("region", { name: "Modelos da Vertexa" })).getByText("MAPA de 24 horas")).toBeInTheDocument();
    expect(screen.queryByText("Modelo velho")).toBeNull();
    fireEvent.click(screen.getByLabelText("Mostrar arquivados"));
    expect(screen.getByText("Modelo velho")).toBeInTheDocument();
    expect(screen.getByText("Arquivado")).toBeInTheDocument();
  });

  it("modelo da Vertexa só copia e abre para ver: sem editar nem arquivar", () => {
    render(<ExamTemplatesPage />);
    const card = within(screen.getByRole("region", { name: "Modelos da Vertexa" })).getByTestId("exam-template-card");
    expect(within(card).queryByRole("button", { name: /Ver e editar/ })).toBeNull();
    expect(within(card).queryByRole("button", { name: /Arquivar/ })).toBeNull();
    expect(within(card).getByRole("button", { name: "Copiar para mim" })).toBeInTheDocument();
    fireEvent.click(within(card).getByRole("button", { name: "Ver" }));
    expect(screen.getByText(/Modelo da Vertexa: só leitura/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Salvar modelo" })).toBeNull();
    expect(screen.getByLabelText("Nome do exame")).toBeDisabled();
  });

  it("copiar para mim chama a cópia pessoal e avisa", async () => {
    render(<ExamTemplatesPage />);
    fireEvent.click(within(within(screen.getByRole("region", { name: "Modelos da Vertexa" })).getByTestId("exam-template-card")).getByRole("button", { name: "Copiar para mim" }));
    await waitFor(() => expect(h.dup).toHaveBeenCalledWith({ id: "v1", scope: "personal" }));
    expect(await screen.findByText(/Cópia criada em “Meus modelos”/)).toBeInTheDocument();
  });

  it("busca por nome e mostra quando não acha", () => {
    render(<ExamTemplatesPage />);
    fireEvent.change(screen.getByLabelText("Buscar modelo de exame"), { target: { value: "holter" } });
    expect(screen.getByText("Meu Holter")).toBeInTheDocument();
    expect(screen.queryByText("Cintilografia")).toBeNull();
    fireEvent.change(screen.getByLabelText("Buscar modelo de exame"), { target: { value: "zzzz" } });
    expect(screen.getByText(/Nenhum modelo com “zzzz”/)).toBeInTheDocument();
  });

  it("criar: nome e pedido obrigatórios, CID inválido barra, e salva com CIDs e orientações em lista", async () => {
    render(<ExamTemplatesPage />);
    fireEvent.click(screen.getByRole("button", { name: /Novo modelo/ }));
    fireEvent.click(screen.getByRole("button", { name: "Salvar modelo" }));
    expect(await screen.findByText(/Dê um nome ao exame/)).toBeInTheDocument();
    expect(screen.getByText(/Escreva o que o exame solicita/)).toBeInTheDocument();
    expect(h.save).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("Nome do exame"), { target: { value: "Teste de esforço" } });
    fireEvent.change(screen.getByLabelText("O que o exame solicita"), { target: { value: "Teste de esforço em esteira." } });
    fireEvent.change(screen.getByLabelText("CID-10, um por linha"), { target: { value: "xx" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar modelo" }));
    expect(await screen.findByText(/CID não reconhecido/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("CID-10, um por linha"), { target: { value: "z13.6 — Rastreamento\nE66.3" } });
    fireEvent.change(screen.getByLabelText("Justificativa base"), { target: { value: "Avaliação de capacidade funcional." } });
    fireEvent.change(screen.getByLabelText("Orientações para realização, uma por linha"), { target: { value: "• Roupa confortável\nTênis" } });
    fireEvent.change(screen.getByLabelText("De quem é o modelo"), { target: { value: "institutional" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar modelo" }));
    await waitFor(() => expect(h.save).toHaveBeenCalledTimes(1));
    expect(h.save.mock.calls[0]![0]).toEqual({
      id: null, scope: "institutional", title: "Teste de esforço", requests: "Teste de esforço em esteira.", evaluates: "", base: "Avaliação de capacidade funcional.",
      cids: [{ code: "Z13.6", label: "Rastreamento" }, { code: "E66.3", label: "" }], orientations: ["Roupa confortável", "Tênis"],
    });
    expect(await screen.findByText("Modelo criado.")).toBeInTheDocument();
  });

  it("editar abre com os dados do modelo; erro do servidor aparece sem fechar", async () => {
    h.save.mockRejectedValueOnce({ code: "23505", message: "duplicate" });
    render(<ExamTemplatesPage />);
    const mine = within(screen.getByRole("region", { name: "Meus modelos" }));
    fireEvent.click(mine.getByRole("button", { name: "Ver e editar" }));
    expect((screen.getByLabelText("Nome do exame") as HTMLInputElement).value).toBe("Meu Holter");
    expect((screen.getByLabelText("CID-10, um por linha") as HTMLTextAreaElement).value).toBe("E66.3 — Sobrepeso");
    fireEvent.click(screen.getByRole("button", { name: "Salvar modelo" }));
    expect(await screen.findByText(/Já existe um modelo com esse nome/)).toBeInTheDocument();
    expect(screen.getByLabelText("Nome do exame")).toBeInTheDocument();
  });

  it("arquivar e restaurar", async () => {
    render(<ExamTemplatesPage />);
    fireEvent.click(within(within(screen.getByRole("region", { name: "Meus modelos" })).getByTestId("exam-template-card")).getByRole("button", { name: /Arquivar/ }));
    await waitFor(() => expect(h.archive).toHaveBeenCalledWith({ id: "p1", archived: true }));
    expect(await screen.findByText("Modelo arquivado.")).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText("Mostrar arquivados"));
    const old = screen.getAllByTestId("exam-template-card").find((c) => within(c).queryByText("Modelo velho"))!;
    fireEvent.click(within(old).getByRole("button", { name: /Restaurar/ }));
    await waitFor(() => expect(h.archive).toHaveBeenCalledWith({ id: "a1", archived: false }));
    expect(await screen.findByText("Modelo restaurado.")).toBeInTheDocument();
  });

  it("profissional comum não vê «copiar para a clínica»; admin vê", () => {
    h.access.canInstitutional = false;
    const { unmount } = render(<ExamTemplatesPage />);
    expect(screen.queryByRole("button", { name: "Copiar para a clínica" })).toBeNull();
    unmount();
    h.access.canInstitutional = true;
    render(<ExamTemplatesPage />);
    expect(screen.getAllByRole("button", { name: "Copiar para a clínica" }).length).toBeGreaterThan(0);
  });
});
