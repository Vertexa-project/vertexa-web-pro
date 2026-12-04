import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { TemplateRow } from "@/lib/api/clinicalTemplates";

const h = vi.hoisted(() => ({
  access: { isLoading: false, canOpen: true, canInstitutional: true, canPersonal: true },
  rows: [] as unknown[],
  save: vi.fn(async (..._a: unknown[]) => "id"),
  dup: vi.fn(async (..._a: unknown[]) => "id"),
  archive: vi.fn(async (..._a: unknown[]) => undefined),
  del: vi.fn(async (..._a: unknown[]) => undefined),
  def: vi.fn(async (..._a: unknown[]) => undefined),
}));
vi.mock("@/hooks/useTemplatesAccess", () => ({ useTemplatesAccess: () => h.access }));
vi.mock("@/hooks/useDisciplines", () => ({ useDisciplinesList: () => ({ data: [{ code: "nutricionista", label: "Nutricionista", isClinical: true }, { code: "medico", label: "Médico", isClinical: true }] }) }));
vi.mock("@/hooks/useClinicalTemplates", () => ({
  useTemplates: () => ({ data: h.rows, isLoading: false, isError: false }),
  useTemplateVersions: () => ({ data: [{ version: 2, name: "A", changed_at: "2026-12-01T10:00:00Z", changed_by_name: "Ana", sections: [] }], isLoading: false, isError: false }),
  useSaveTemplate: () => ({ mutateAsync: h.save, isPending: false }),
  useDuplicateTemplate: () => ({ mutateAsync: h.dup }),
  useArchiveTemplate: () => ({ mutateAsync: h.archive }),
  useDeleteTemplate: () => ({ mutateAsync: h.del }),
  useSetDefaultTemplate: () => ({ mutateAsync: h.def }),
}));

import { ClinicalTemplatesPage } from "./ClinicalTemplatesPage";

const row = (id: string, over: Partial<TemplateRow> = {}): TemplateRow => ({
  id, origin: "clinica", scope: "institutional", name: `Modelo ${id}`, description: null, discipline: null, kind: "inicial", version: 1, is_default: false,
  archived_at: null, owner_name: null, used_count: 0, updated_at: "2026-12-01T10:00:00Z", can_edit: true,
  sections: [{ id: "a", title: "A", fields: [{ id: "b", label: "B" }] }], ...over,
});

beforeEach(() => {
  Object.assign(h.access, { isLoading: false, canOpen: true, canInstitutional: true, canPersonal: true });
  h.rows = [
    row("p1", { origin: "pessoal", scope: "personal", name: "Meu retorno", kind: "retorno", discipline: "nutricionista", is_default: true, used_count: 3 }),
    row("c1", { name: "Da clínica" }),
    row("v1", { origin: "plataforma", name: "Padrão da Vertexa", can_edit: false, used_count: 5 }),
  ];
  for (const f of [h.save, h.dup, h.archive, h.del, h.def]) f.mockClear();
});

describe("Configurações › Modelos de prontuário", () => {
  it("Recepção, Financeiro e Estoque não entram: aviso sem lista", () => {
    h.access.canOpen = false;
    render(<ClinicalTemplatesPage />);
    expect(screen.getByText(/Seu acesso não inclui esta área/)).toBeInTheDocument();
    expect(screen.queryByTestId("template-card")).toBeNull();
    expect(screen.queryByRole("button", { name: /Novo modelo/ })).toBeNull();
  });

  it("agrupa em meus modelos, da clínica e Padrão Vertexa, com padrão, versão e uso", () => {
    render(<ClinicalTemplatesPage />);
    const mine = screen.getByRole("region", { name: "Meu modelo" });
    expect(within(mine).getByText("Meu retorno")).toBeInTheDocument();
    expect(within(mine).getByText("Padrão")).toBeInTheDocument();
    expect(within(mine).getByText("Retorno")).toBeInTheDocument();
    expect(within(mine).getByText("Nutricionista")).toBeInTheDocument();
    expect(within(mine).getByText(/usado em 3 atendimentos/)).toBeInTheDocument();
    expect(within(screen.getByRole("region", { name: "Da clínica" })).getByText("Da clínica")).toBeInTheDocument();
    expect(within(screen.getByRole("region", { name: "Padrão Vertexa" })).getByText("Padrão da Vertexa")).toBeInTheDocument();
  });

  it("Padrão Vertexa só duplica e mostra versões: sem editar, arquivar, apagar nem padrão", () => {
    render(<ClinicalTemplatesPage />);
    const card = within(screen.getByRole("region", { name: "Padrão Vertexa" })).getByTestId("template-card");
    expect(within(card).queryByRole("button", { name: /Editar/ })).toBeNull();
    expect(within(card).queryByRole("button", { name: /Arquivar/ })).toBeNull();
    expect(within(card).queryByRole("button", { name: /Apagar/ })).toBeNull();
    expect(within(card).queryByRole("button", { name: /padrão/i })).toBeNull();
    expect(within(card).getByRole("button", { name: /Duplicar para mim/ })).toBeInTheDocument();
    expect(within(card).getByRole("button", { name: /Duplicar para a clínica/ })).toBeInTheDocument();
    expect(within(card).getByRole("button", { name: /Versões/ })).toBeInTheDocument();
  });

  it("modelo já usado só arquiva (sem botão de apagar); o nunca usado pode ser apagado depois de confirmar", async () => {
    render(<ClinicalTemplatesPage />);
    const used = within(screen.getByRole("region", { name: "Meu modelo" })).getByTestId("template-card");
    expect(within(used).queryByRole("button", { name: /Apagar/ })).toBeNull();
    expect(within(used).getByRole("button", { name: /Arquivar/ })).toBeInTheDocument();
    const unused = within(screen.getByRole("region", { name: "Da clínica" })).getByTestId("template-card");
    fireEvent.click(within(unused).getByRole("button", { name: /Apagar/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Apagar" }));
    await waitFor(() => expect(h.del).toHaveBeenCalledWith({ id: "c1" }));
  });

  it("duplicar, arquivar e definir padrão chamam o servidor e avisam", async () => {
    render(<ClinicalTemplatesPage />);
    const clinic = within(screen.getByRole("region", { name: "Da clínica" })).getByTestId("template-card");
    fireEvent.click(within(clinic).getByRole("button", { name: /Duplicar para mim/ }));
    await waitFor(() => expect(h.dup).toHaveBeenCalledWith({ id: "c1", scope: "personal" }));
    expect(await screen.findByText(/Cópia criada em “Meus modelos”/)).toBeInTheDocument();
    fireEvent.click(within(clinic).getByRole("button", { name: /Definir como padrão/ }));
    await waitFor(() => expect(h.def).toHaveBeenCalledWith({ id: "c1", isDefault: true }));
    fireEvent.click(within(clinic).getByRole("button", { name: /Arquivar/ }));
    await waitFor(() => expect(h.archive).toHaveBeenCalledWith({ id: "c1", archived: true }));
  });

  it("erro do banco vira texto simples", async () => {
    h.del.mockRejectedValueOnce({ message: "TEMPLATE_IN_USE", hint: "USE_ARCHIVE" });
    render(<ClinicalTemplatesPage />);
    const unused = within(screen.getByRole("region", { name: "Da clínica" })).getByTestId("template-card");
    fireEvent.click(within(unused).getByRole("button", { name: /Apagar/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Apagar" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Arquive em vez de apagar");
  });

  it("quem só tem modelo pessoal não vê 'Duplicar para a clínica'", () => {
    h.access.canInstitutional = false;
    render(<ClinicalTemplatesPage />);
    expect(screen.queryByRole("button", { name: /Duplicar para a clínica/ })).toBeNull();
    expect(screen.getAllByRole("button", { name: /Duplicar para mim/ }).length).toBeGreaterThan(0);
  });

  it("Gestor (sem modelo pessoal) vê a lista e cria só para a clínica", () => {
    Object.assign(h.access, { canPersonal: false, canInstitutional: true });
    render(<ClinicalTemplatesPage />);
    expect(screen.queryByRole("button", { name: /Duplicar para mim/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Novo modelo/ }));
    const dlg = within(screen.getByRole("dialog"));
    expect(dlg.getByLabelText(/Meu modelo: só eu vejo/)).toBeDisabled();
    expect(dlg.getByLabelText(/Modelo da clínica: toda a equipe/)).toBeChecked();
  });

  it("criar: nome, seção e campo; achado não deixa marcar 'trazer no retorno'; salva com o conteúdo do modelo", async () => {
    render(<ClinicalTemplatesPage />);
    fireEvent.click(screen.getByRole("button", { name: /Novo modelo/ }));
    fireEvent.click(screen.getByRole("button", { name: /Salvar modelo/ }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Dê um nome ao modelo.");
    expect(h.save).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("Nome do modelo"), { target: { value: "Retorno rápido" } });
    fireEvent.change(within(screen.getByRole("dialog")).getByLabelText("Tipo de consulta"), { target: { value: "retorno" } });
    fireEvent.change(screen.getByLabelText("Título da seção"), { target: { value: "Histórico" } });
    fireEvent.change(screen.getByLabelText("Nome do campo"), { target: { value: "Medicações em uso" } });
    const reuse = screen.getByLabelText(/Trazer da última consulta no retorno/);
    expect(reuse).not.toBeDisabled();
    fireEvent.click(reuse);
    fireEvent.change(screen.getByLabelText("O que este campo registra"), { target: { value: "achado" } });
    expect(screen.getByLabelText(/Trazer da última consulta no retorno/)).toBeDisabled();
    expect(screen.getByLabelText(/Trazer da última consulta no retorno/)).not.toBeChecked();
    expect(screen.getByText(/Achado, hipótese e conduta nunca voltam/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("O que este campo registra"), { target: { value: "relato" } });
    fireEvent.click(screen.getByLabelText(/Trazer da última consulta no retorno/));
    fireEvent.click(screen.getByRole("button", { name: /Salvar modelo/ }));
    await waitFor(() => expect(h.save).toHaveBeenCalledTimes(1));
    expect(h.save.mock.calls[0][0]).toMatchObject({
      id: null, scope: "personal", name: "Retorno rápido", kind: "retorno", discipline: null,
      sections: [{ id: "historico", title: "Histórico", fields: [{ id: "medicacoes_em_uso", label: "Medicações em uso", type: "text", nature: "relato", reuse: true }] }],
    });
  });

  it("editar avisa que cria nova versão e que prontuários feitos não mudam", () => {
    render(<ClinicalTemplatesPage />);
    const card = within(screen.getByRole("region", { name: "Meu modelo" })).getByTestId("template-card");
    fireEvent.click(within(card).getByRole("button", { name: /Editar/ }));
    expect(screen.getByText(/passa para a versão 2/)).toBeInTheDocument();
    expect(screen.getByText(/não mudam/)).toBeInTheDocument();
  });

  it("versões abrem em lista só de leitura", () => {
    render(<ClinicalTemplatesPage />);
    const card = within(screen.getByRole("region", { name: "Padrão Vertexa" })).getByTestId("template-card");
    fireEvent.click(within(card).getByRole("button", { name: /Versões/ }));
    expect(screen.getByTestId("version-list")).toHaveTextContent("Versão 2");
  });
});
