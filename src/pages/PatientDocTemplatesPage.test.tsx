import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { PdocTemplateRow } from "@/lib/api/patientDocs";

const h = vi.hoisted(() => ({
  access: { isLoading: false, canOpen: true, canInstitutional: true, canPersonal: true },
  rows: [] as unknown[],
  save: vi.fn(async (..._a: unknown[]) => "id"),
  dup: vi.fn(async (..._a: unknown[]) => "id"),
  archive: vi.fn(async (..._a: unknown[]) => undefined),
  saveProfile: vi.fn(async (..._a: unknown[]) => ({})),
  profile: { professional_id: "pr1", name: "Dra. Fictícia", registry_number: "CRM-SP 1", specialty: null, address: "Rua A, 1", phone: "(17) 3000-0000" },
}));
vi.mock("@/hooks/useTemplatesAccess", () => ({ useTemplatesAccess: () => h.access }));
vi.mock("@/hooks/usePatientDocs", () => ({
  usePdocTemplates: (includeArchived: boolean) => ({ data: h.rows.filter((r) => includeArchived || !(r as PdocTemplateRow).archived_at), isLoading: false, isError: false }),
  useSavePdocTemplate: () => ({ mutateAsync: h.save, isPending: false }),
  useDuplicatePdocTemplate: () => ({ mutateAsync: h.dup }),
  useArchivePdocTemplate: () => ({ mutateAsync: h.archive }),
  usePdocProfile: () => ({ data: h.profile, isLoading: false, isError: false }),
  useSavePdocProfile: () => ({ mutateAsync: h.saveProfile, isPending: false }),
}));

import { PatientDocTemplatesPage } from "./PatientDocTemplatesPage";

const row = (id: string, over: Partial<PdocTemplateRow> = {}): PdocTemplateRow => ({
  id, origin: "clinica", scope: "institutional", title: `Doc ${id}`, body: "Declaro que {{paciente_nome}} esteve em {{consulta_data}}.", version: 1, archived_at: null, owner_name: null, can_edit: true, used_count: 0,
  updated_at: "2026-12-01T10:00:00Z", ...over,
});
const page = () => render(<MemoryRouter><PatientDocTemplatesPage /></MemoryRouter>);

beforeEach(() => {
  Object.assign(h.access, { isLoading: false, canOpen: true, canInstitutional: true, canPersonal: true });
  h.rows = [
    row("p1", { origin: "pessoal", scope: "personal", title: "Meu atestado de presença", used_count: 3 }),
    row("c1", { title: "Declaração de horário" }),
    row("v1", { origin: "plataforma", title: "Declaração de comparecimento", can_edit: false }),
    row("a1", { origin: "pessoal", scope: "personal", title: "Modelo velho", archived_at: "2026-12-02T10:00:00Z" }),
  ];
  for (const f of [h.save, h.dup, h.archive, h.saveProfile]) f.mockClear();
});

describe("Configurações › Modelos de documento ao paciente", () => {
  it("Recepção, Financeiro e Estoque não entram: aviso sem lista, sem botão e sem dados da profissional", () => {
    h.access.canOpen = false;
    page();
    expect(screen.getByText(/Seu acesso não inclui esta área/)).toBeInTheDocument();
    expect(screen.queryByTestId("pdoc-template-card")).toBeNull();
    expect(screen.queryByRole("button", { name: /Novo modelo/ })).toBeNull();
    expect(screen.queryByText("Seus dados nos documentos")).toBeNull();
  });

  it("agrupa em meus modelos, da clínica e da Vertexa; mostra os campos que o modelo preenche; arquivado só se pedir", () => {
    page();
    expect(within(screen.getByRole("region", { name: "Meus modelos" })).getByText(/usado em 3 documentos/)).toBeInTheDocument();
    expect(within(screen.getByRole("region", { name: "Modelos da clínica" })).getByText("Declaração de horário")).toBeInTheDocument();
    const v = within(screen.getByRole("region", { name: "Modelos da Vertexa" }));
    expect(v.getByText("Declaração de comparecimento")).toBeInTheDocument();
    expect(v.getByText(/Preenche sozinho: Nome do paciente, Data da consulta/)).toBeInTheDocument();
    expect(screen.queryByText("Modelo velho")).toBeNull();
    fireEvent.click(screen.getByLabelText("Mostrar arquivados"));
    expect(screen.getByText("Modelo velho")).toBeInTheDocument();
    expect(screen.getByText("Arquivado")).toBeInTheDocument();
  });

  it("modelo da Vertexa só copia e abre para ver", () => {
    page();
    const card = within(screen.getByRole("region", { name: "Modelos da Vertexa" })).getByTestId("pdoc-template-card");
    expect(within(card).queryByRole("button", { name: /Ver e editar/ })).toBeNull();
    expect(within(card).queryByRole("button", { name: /Arquivar/ })).toBeNull();
    fireEvent.click(within(card).getByRole("button", { name: "Ver" }));
    expect(screen.getByText(/Modelo da Vertexa: só leitura/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Salvar modelo" })).toBeNull();
    expect(screen.getByLabelText("Nome do modelo")).toBeDisabled();
  });

  it("duplicar chama a cópia pessoal e avisa", async () => {
    page();
    fireEvent.click(within(within(screen.getByRole("region", { name: "Modelos da Vertexa" })).getByTestId("pdoc-template-card")).getByRole("button", { name: "Copiar para mim" }));
    await waitFor(() => expect(h.dup).toHaveBeenCalledWith({ id: "v1", scope: "personal" }));
    expect(await screen.findByText(/Cópia criada em “Meus modelos”/)).toBeInTheDocument();
  });

  it("arquivar pede confirmação: cancelar não arquiva, confirmar arquiva; restaurar é direto", async () => {
    page();
    const mine = () => within(screen.getByRole("region", { name: "Meus modelos" }));
    fireEvent.click(mine().getByRole("button", { name: /Arquivar/ }));
    expect(screen.getByRole("alertdialog")).toHaveTextContent("Arquivar “Meu atestado de presença”?");
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(h.archive).not.toHaveBeenCalled();
    fireEvent.click(mine().getByRole("button", { name: /Arquivar/ }));
    fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Arquivar" }));
    await waitFor(() => expect(h.archive).toHaveBeenCalledWith({ id: "p1", archived: true }));
    expect(await screen.findByText("Modelo arquivado.")).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText("Mostrar arquivados"));
    fireEvent.click(screen.getByRole("button", { name: /Restaurar/ }));
    await waitFor(() => expect(h.archive).toHaveBeenCalledWith({ id: "a1", archived: false }));
  });

  it("criar: nome e texto obrigatórios, campo inserido pelo botão, salva", async () => {
    page();
    fireEvent.click(screen.getByRole("button", { name: /Novo modelo/ }));
    fireEvent.click(screen.getByRole("button", { name: "Salvar modelo" }));
    expect(screen.getByText(/Dê um nome ao modelo/)).toBeInTheDocument();
    expect(screen.getByText(/Escreva o texto do modelo/)).toBeInTheDocument();
    expect(h.save).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("Nome do modelo"), { target: { value: "Declaração de acompanhamento" } });
    fireEvent.change(screen.getByLabelText("Texto do documento"), { target: { value: "Declaro que  esteve em acompanhamento." } });
    (screen.getByLabelText("Texto do documento") as HTMLTextAreaElement).setSelectionRange(12, 12);
    fireEvent.click(screen.getByRole("button", { name: "Nome do paciente" }));
    expect((screen.getByLabelText("Texto do documento") as HTMLTextAreaElement).value).toBe("Declaro que {{paciente_nome}} esteve em acompanhamento.");
    fireEvent.click(screen.getByRole("button", { name: "Salvar modelo" }));
    await waitFor(() => expect(h.save).toHaveBeenCalledWith({ id: null, scope: "personal", title: "Declaração de acompanhamento", body: "Declaro que {{paciente_nome}} esteve em acompanhamento." }));
  });

  it("erro do banco aparece em português dentro do formulário", async () => {
    h.save.mockRejectedValueOnce({ message: "INVALID_FIELD", hint: "xyz" });
    page();
    fireEvent.click(screen.getByRole("button", { name: /Novo modelo/ }));
    fireEvent.change(screen.getByLabelText("Nome do modelo"), { target: { value: "Teste" } });
    fireEvent.change(screen.getByLabelText("Texto do documento"), { target: { value: "Texto qualquer do modelo." } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar modelo" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/campo que não existe/);
  });

  it("dados do cabeçalho: salva registro, endereço e telefone", async () => {
    page();
    fireEvent.change(screen.getByLabelText("Telefone"), { target: { value: "(17) 3111-2222" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar dados" }));
    await waitFor(() => expect(h.saveProfile).toHaveBeenCalledWith({ registry: "CRM-SP 1", address: "Rua A, 1", phone: "(17) 3111-2222" }));
    expect(await screen.findByText(/Dados salvos/)).toBeInTheDocument();
  });
});
