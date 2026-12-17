// Quadro #2569 — botão «Prescrever com Memed»: oculto com a Memed desligada, mensagem de perfil incompleto, script carregado uma vez, registro dos eventos.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

import type { DocAccess } from "@/lib/api/clinicalDocs";
import { MemedApiError } from "@/lib/domain/memed";

const h = vi.hoisted(() => ({
  access: {} as import("@/lib/api/clinicalDocs").DocAccess,
  api: { getMemedSession: vi.fn(), registerMemedPrescription: vi.fn(), deleteMemedPrescription: vi.fn(), saveMemedProfile: vi.fn() },
  loader: { loadMemed: vi.fn(), openMemed: vi.fn(), setMemedHandlers: vi.fn() },
  refresh: vi.fn(),
}));
vi.mock("@/hooks/useClinicalDocs", () => ({ useDocContext: () => ({ clinicId: "c1", access: h.access, isLoading: false }), useDocMutations: () => ({ refresh: h.refresh }) }));
vi.mock("@/lib/api/memed", () => h.api);
vi.mock("@/lib/memed/loader", () => h.loader);

import { MemedPrescribeButton } from "@/components/documents/MemedPrescribeButton";

const A = (o: Partial<DocAccess>): DocAccess => ({ kind: "clinical", can_emit: true, can_list: true, can_content: true, can_resend: true, registry_missing: false, provider: "memed", provider_ready: true, is_demo: false, ...o });
const SESSION = { token: "tok-1", env: "homologacao", script_url: "https://integrations.memed.com.br/x.js", patient: { idExterno: "vertexa-pac-p1", nome: "Paciente Fictício" }, workplace: { local_name: "Clínica Fictícia" } };
const view = () => render(<QueryClientProvider client={new QueryClient()}><MemedPrescribeButton patientId="p1" /></QueryClientProvider>);

describe("MemedPrescribeButton", () => {
  beforeEach(() => {
    Object.values(h.api).forEach((f) => f.mockReset()); Object.values(h.loader).forEach((f) => f.mockReset()); h.refresh.mockReset();
    h.access = A({});
    h.api.getMemedSession.mockResolvedValue(SESSION);
    h.loader.loadMemed.mockResolvedValue(undefined); h.loader.openMemed.mockResolvedValue(undefined);
  });

  it("oculto quando a clínica não usa a Memed (demo) ou o usuário não tem acesso clínico", () => {
    h.access = A({ provider: "demo", is_demo: true });
    expect(view().container).toBeEmptyDOMElement();
    h.access = A({ kind: "front", provider: "memed" });
    expect(view().container.querySelector("button")).toBeNull();
  });

  it("com a Memed ligada: carrega o script com o token, faz setPaciente/setWorkplace e abre o módulo", async () => {
    view();
    fireEvent.click(screen.getByRole("button", { name: /Prescrever com Memed/ }));
    await waitFor(() => expect(h.loader.openMemed).toHaveBeenCalledTimes(1));
    expect(h.api.getMemedSession).toHaveBeenCalledWith("p1");
    expect(h.loader.loadMemed).toHaveBeenCalledWith({ token: "tok-1", scriptUrl: SESSION.script_url });
    expect(h.loader.openMemed).toHaveBeenCalledWith({ patient: SESSION.patient, workplace: SESSION.workplace });
  });

  it("clicar de novo reaproveita o carregador (ele garante o script único) e não reinjeta nada na tela", async () => {
    view();
    const btn = screen.getByRole("button", { name: /Prescrever com Memed/ });
    fireEvent.click(btn); await waitFor(() => expect(h.loader.openMemed).toHaveBeenCalledTimes(1));
    fireEvent.click(btn); await waitFor(() => expect(h.loader.openMemed).toHaveBeenCalledTimes(2));
    expect(document.querySelectorAll("#memed-prescricao-script")).toHaveLength(0);
    expect(h.loader.loadMemed).toHaveBeenCalledTimes(2); // singleton testado em loader.test.ts
  });

  it("perfil incompleto: mensagem clara, sem abrir a Memed, e formulário só com o que o profissional pode completar", async () => {
    h.api.getMemedSession.mockRejectedValue(new MemedApiError("perfil_incompleto", ["cpf", "birth_date", "council_uf"]));
    view();
    fireEvent.click(screen.getByRole("button", { name: /Prescrever com Memed/ }));
    expect(await screen.findByText(/Complete seu perfil para prescrever pela Memed: falta CPF, data de nascimento, UF do conselho\./)).toBeInTheDocument();
    expect(h.loader.loadMemed).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("CPF"), { target: { value: "529.982.247-25" } });
    fireEvent.change(screen.getByLabelText("Data de nascimento"), { target: { value: "1980-02-03" } });
    fireEvent.change(screen.getByLabelText("UF do conselho"), { target: { value: "sp" } });
    h.api.saveMemedProfile.mockResolvedValue({}); h.api.getMemedSession.mockResolvedValue(SESSION); // depois de salvar, a função devolve o token
    fireEvent.click(screen.getByRole("button", { name: /Salvar e continuar/ }));
    await waitFor(() => expect(h.loader.openMemed).toHaveBeenCalled());
    expect(h.api.saveMemedProfile).toHaveBeenCalledWith({ cpf: "529.982.247-25", birthDate: "1980-02-03", uf: "SP" });
  });

  it("perfil incompleto só de nome/registro: mensagem sem formulário (o dado vem do cadastro)", async () => {
    h.api.getMemedSession.mockRejectedValue(new MemedApiError("perfil_incompleto", ["registry_number"]));
    view();
    fireEvent.click(screen.getByRole("button", { name: /Prescrever com Memed/ }));
    expect(await screen.findByText(/falta número do registro/)).toBeInTheDocument();
    expect(screen.queryByLabelText("Seus dados na Memed")).toBeNull();
  });

  it("erro de carregamento do script e erros do servidor viram mensagem simples", async () => {
    h.loader.loadMemed.mockRejectedValue(new MemedApiError("script_load"));
    view();
    fireEvent.click(screen.getByRole("button", { name: /Prescrever com Memed/ }));
    expect(await screen.findByText(/Não foi possível carregar a Memed/)).toBeInTheDocument();
    h.api.getMemedSession.mockRejectedValue(new MemedApiError("memed_nao_configurado"));
    fireEvent.click(screen.getByRole("button", { name: /Prescrever com Memed/ }));
    expect(await screen.findByText(/ainda não foi configurada/)).toBeInTheDocument();
  });

  it("sem registro do profissional: botão desabilitado com o motivo", () => {
    h.access = A({ can_emit: false, registry_missing: true });
    view();
    const b = screen.getByRole("button", { name: /Prescrever com Memed/ });
    expect(b).toBeDisabled();
    expect(b).toHaveAttribute("title", expect.stringContaining("conselho/registro"));
  });

  it("prescricaoImpressa registra no prontuário e atualiza a lista; prescricaoExcluida invalida", async () => {
    h.api.registerMemedPrescription.mockResolvedValue({ document_id: "d1", duplicate: false, doc_type: "receita", pdf: true });
    h.api.deleteMemedPrescription.mockResolvedValue({ found: true });
    view();
    fireEvent.click(screen.getByRole("button", { name: /Prescrever com Memed/ }));
    await waitFor(() => expect(h.loader.setMemedHandlers).toHaveBeenCalled());
    const handlers = h.loader.setMemedHandlers.mock.calls[0][0];
    handlers.onPrinted({ prescricao: { id: 9 } });
    expect(await screen.findByText(/Receita registrado no prontuário \(PDF guardado\)/)).toBeInTheDocument();
    expect(h.api.registerMemedPrescription).toHaveBeenCalledWith("p1", { prescricao: { id: 9 } });
    handlers.onDeleted(9);
    expect(await screen.findByText(/marcado como invalidado/)).toBeInTheDocument();
    expect(h.api.deleteMemedPrescription).toHaveBeenCalledWith(9);
    expect(h.refresh).toHaveBeenCalledTimes(2);
  });

  it("Memed emitiu mas o registro falhou: avisa sem esconder", async () => {
    h.api.registerMemedPrescription.mockRejectedValue(new MemedApiError("prescricao_nao_confirmada"));
    view();
    fireEvent.click(screen.getByRole("button", { name: /Prescrever com Memed/ }));
    await waitFor(() => expect(h.loader.setMemedHandlers).toHaveBeenCalled());
    h.loader.setMemedHandlers.mock.calls[0][0].onPrinted({ prescricao: { id: 9 } });
    expect(await screen.findByText(/A Memed emitiu, mas a Memed não confirmou essa prescrição/)).toBeInTheDocument();
  });
});
