import { describe, expect, it, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";

const PID = "cc2a636b-aec9-4132-afe7-475d293d67de";
const api = vi.hoisted(() => ({ ask: vi.fn(), resolve: vi.fn() }));
const fin = vi.hoisted(() => ({ isAdmin: true, roles: [] as Array<{ role: string }>, loading: false }));
vi.mock("@/hooks/useFin", () => ({ useFinContext: () => ({ clinicId: "c1", access: { isAdmin: fin.isAdmin, roles: fin.roles, can: {} }, isLoading: fin.loading }) }));
vi.mock("@/lib/api/vertexaAi", () => ({
  askVertexaAi: api.ask,
  resolveVertexaDraft: api.resolve,
  friendlyAiError: (c: string) => (c === "not_deployed" ? "A Vertexa IA ainda não está ativa neste ambiente." : "Erro genérico"),
}));
vi.mock("@/hooks/usePatients", () => ({
  usePatient: (id: string) => ({ data: id ? { profile: { full_name: "Mariana Teste" } } : undefined }),
}));
vi.mock("@/hooks/useCurrentProfessional", () => ({ useCurrentProfessionalName: () => ({ data: "Dra. Juliana Souza" }) }));

import { VertexaAiButton } from "./VertexaAiButton";
import { VertexaAiProvider } from "./VertexaAiProvider";

const msgReply = {
  mode: "demo" as const, request_id: "req-1", traced: true,
  reply: {
    text: "Rascunho de mensagem para Mariana Teste. Nada foi enviado.",
    items: [{ text: "Peso atual: 70 kg", source: "Última medida válida · 12/11" }, { text: "Adesão: sem dado", source: "App do paciente", uncertain: true }],
    draft: { kind: "mensagem" as const, title: "Mensagem para Mariana Teste", patientId: PID, patientName: "Mariana Teste", body: "Oi, Mariana! Faz alguns dias.", fields: [] },
    actions: [{ label: "Abrir conversa", to: `/mensagens?patient=${PID}` }],
    blocked: null,
  },
};

function Where() {
  const l = useLocation();
  return <p data-testid="where">{l.pathname}{l.search}</p>;
}
function setup(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <VertexaAiProvider>
        <VertexaAiButton variant="topbar" />
        <Where />
      </VertexaAiProvider>
    </MemoryRouter>,
  );
}

describe("painel Vertexa IA", () => {
  beforeEach(() => {
    api.ask.mockReset();
    api.resolve.mockReset();
    sessionStorage.clear();
  });

  it("mostra o contexto: Hoje na tela inicial; paciente e aba na ficha", () => {
    const { unmount } = setup("/");
    fireEvent.click(screen.getByRole("button", { name: "Abrir a Vertexa IA" }));
    expect(screen.getByTestId("vertexa-ai-context").textContent).toBe("Vendo: Hoje");
    expect(screen.getByRole("button", { name: "Quem eu devo ligar hoje?" })).toBeTruthy();
    expect(screen.getByText(/nada é salvo sem a sua confirmação/)).toBeTruthy();
    unmount();
    setup(`/pacientes/${PID}?tab=prontuario`);
    fireEvent.click(screen.getByRole("button", { name: "Abrir a Vertexa IA" }));
    expect(screen.getByTestId("vertexa-ai-context").textContent).toBe("Vendo: Mariana Teste · Prontuário");
    expect(screen.getByRole("button", { name: "Prepara o resumo para o retorno" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Quem eu devo ligar hoje?" })).toBeNull();
  });

  it("pedido leva a tela e o paciente; resposta vem como rascunho com fonte, incerto e modo demonstração", async () => {
    api.ask.mockResolvedValue(msgReply);
    setup(`/pacientes/${PID}`);
    fireEvent.click(screen.getByRole("button", { name: "Abrir a Vertexa IA" }));
    fireEvent.click(screen.getByRole("button", { name: "Escreve um rascunho de mensagem para este paciente" }));
    await screen.findByText("Mensagem para Mariana Teste");
    expect(api.ask).toHaveBeenCalledWith("Escreve um rascunho de mensagem para este paciente", { screen: "paciente", patientId: PID, tab: "resumo" });
    expect(screen.getByText("Rascunho · nada foi salvo")).toBeTruthy();
    expect(screen.getAllByText(/fonte: /).length).toBeGreaterThanOrEqual(2);
    const uncertain = screen.getByText("Adesão: sem dado");
    expect(uncertain.className).toMatch(/text-primary-ink/) // incerto em laranja (guia), não cinza;
    expect(screen.getAllByText("Modo demonstração").length).toBeGreaterThan(0);
    // histórico da sessão: pedido do usuário com a tela em que foi feito
    expect(screen.getByText("Em: Mariana Teste · Resumo")).toBeTruthy();
  });

  it("Usar entrega o texto ao campo de Mensagens, sem enviar nem salvar; rastro é gravado", async () => {
    api.ask.mockResolvedValue(msgReply);
    setup("/");
    fireEvent.click(screen.getByRole("button", { name: "Abrir a Vertexa IA" }));
    fireEvent.click(screen.getByRole("button", { name: "Quem eu devo ligar hoje?" }));
    await screen.findByText("Mensagem para Mariana Teste");
    fireEvent.click(screen.getByRole("button", { name: "Revisar" }));
    fireEvent.change(screen.getByLabelText("Texto do rascunho"), { target: { value: "Oi, Mari! Editado." } });
    fireEvent.click(screen.getByRole("button", { name: "Usar em Mensagens" }));
    await waitFor(() => expect(screen.getByTestId("where").textContent).toBe(`/mensagens?patient=${PID}`));
    expect(sessionStorage.getItem(`vertexa-ai:draft:${PID}`)).toBe("Oi, Mari! Editado.");
    expect(api.resolve).toHaveBeenCalledWith("req-1", "usado");
  });

  it("rascunho sem paciente: abre Mensagens com o texto guardado para a conversa escolhida (D270)", async () => {
    api.ask.mockResolvedValue({ ...msgReply, reply: { ...msgReply.reply, actions: [], draft: { ...msgReply.reply.draft, patientId: null, patientName: null } } });
    setup("/");
    fireEvent.click(screen.getByRole("button", { name: "Abrir a Vertexa IA" }));
    fireEvent.click(screen.getByRole("button", { name: "Quem eu devo ligar hoje?" }));
    await screen.findByText("Mensagem para Mariana Teste");
    fireEvent.click(screen.getByRole("button", { name: "Usar em Mensagens" }));
    await waitFor(() => expect(screen.getByTestId("where").textContent).toBe("/mensagens"));
    expect(sessionStorage.getItem("vertexa-ai:draft:sem-paciente")).toBe("Oi, Mariana! Faz alguns dias.");
  });

  it("título do rascunho não divide a linha com o selo (D270)", async () => {
    api.ask.mockResolvedValue(msgReply);
    setup("/");
    fireEvent.click(screen.getByRole("button", { name: "Abrir a Vertexa IA" }));
    fireEvent.click(screen.getByRole("button", { name: "Quem eu devo ligar hoje?" }));
    const title = await screen.findByText("Mensagem para Mariana Teste");
    expect(title.parentElement?.textContent).toBe("Mensagem para Mariana Teste");
  });

  it("Descartar não guarda nada nem navega", async () => {
    api.ask.mockResolvedValue(msgReply);
    setup("/");
    fireEvent.click(screen.getByRole("button", { name: "Abrir a Vertexa IA" }));
    fireEvent.click(screen.getByRole("button", { name: "Quem eu devo ligar hoje?" }));
    await screen.findByText("Mensagem para Mariana Teste");
    fireEvent.click(screen.getByRole("button", { name: /Descartar/ }));
    expect(screen.getByText("Descartado · nada foi salvo")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Usar em Mensagens" })).toBeNull();
    expect(sessionStorage.length).toBe(0);
    expect(screen.getByTestId("where").textContent).toBe("/");
    expect(api.resolve).toHaveBeenCalledWith("req-1", "descartado");
  });

  it("resumo: Revisar abre o texto para editar; copiar leva o editado, abre a ficha e avisa fora do painel (D281)", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", Object.assign(Object.create(navigator), { clipboard: { writeText } }));
    const draft = { kind: "resumo_retorno" as const, title: "Retorno de Mariana", patientId: PID, patientName: "Mariana Teste", body: "Peso: 70 kg", fields: [{ label: "Peso", value: "70 kg", source: "Cadastro" }] };
    api.ask.mockResolvedValue({ ...msgReply, reply: { ...msgReply.reply, items: [], draft } });
    setup("/");
    fireEvent.click(screen.getByRole("button", { name: "Abrir a Vertexa IA" }));
    fireEvent.click(screen.getByRole("button", { name: "Quem eu devo ligar hoje?" }));
    fireEvent.click(await screen.findByRole("button", { name: "Revisar" }));
    fireEvent.change(screen.getByLabelText("Texto do rascunho"), { target: { value: "Peso: 70 kg, conferido" } });
    fireEvent.click(screen.getByRole("button", { name: "Copiar resumo" }));
    expect(writeText).toHaveBeenCalledWith("Peso: 70 kg, conferido");
    expect(screen.getByTestId("where").textContent).toBe(`/pacientes/${PID}`);
    expect((await screen.findByTestId("vertexa-aviso")).textContent).toContain("Resumo copiado");
    vi.unstubAllGlobals();
  });

  it("função fora do ar: mensagem em português, nada criado", async () => {
    api.ask.mockRejectedValue(new Error("not_deployed"));
    setup("/");
    fireEvent.click(screen.getByRole("button", { name: "Abrir a Vertexa IA" }));
    const form = screen.getByRole("textbox", { name: "Peça algo à Vertexa IA" });
    fireEvent.change(form, { target: { value: "oi" } });
    fireEvent.click(screen.getByRole("button", { name: "Enviar" }));
    await screen.findByText("A Vertexa IA ainda não está ativa neste ambiente.");
    const panel = screen.getByRole("dialog");
    expect(within(panel).queryByText("Rascunho · nada foi salvo")).toBeNull();
  });

  it("botão sem provider não aparece (telas fora do AppShell)", () => {
    render(<MemoryRouter><VertexaAiButton variant="menu" /></MemoryRouter>);
    expect(screen.queryByText("Vertexa IA")).toBeNull();
  });

  it("Recepção: sem os atalhos que a IA recusaria; fica a pergunta da agenda", () => {
    fin.isAdmin = false; fin.roles = [{ role: "recepcao" }];
    try {
      setup("/");
      fireEvent.click(screen.getByRole("button", { name: /Vertexa IA/ }));
      expect(screen.queryByRole("group", { name: "Ações rápidas" })).toBeNull();
      for (const n of ["Resumir o dia", "Preparar retorno", "Rascunhar mensagem"]) expect(screen.queryByRole("button", { name: n })).toBeNull();
      expect(screen.getByRole("button", { name: "Como está minha agenda de hoje?" })).toBeInTheDocument();
      expect(screen.getByText(/Posso falar da agenda de hoje\./)).toBeInTheDocument();
    } finally { fin.isAdmin = true; fin.roles = []; }
  });

  it("nome respondido completa o pedido de retorno e o pedido seguinte volta ao normal (D290)", async () => {
    const plain = { ...msgReply, reply: { ...msgReply.reply, text: "Diga o nome do paciente.", items: [], draft: null, actions: [] } };
    api.ask.mockResolvedValueOnce({ ...plain, needs: "resumo_retorno" }).mockResolvedValue({ ...plain, needs: null });
    setup("/");
    fireEvent.click(screen.getByRole("button", { name: /Vertexa IA/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Preparar retorno" }));
    const send = async (text: string, calls: number) => {
      await waitFor(() => expect(screen.getByRole("button", { name: "Preparar retorno" })).toBeEnabled());
      fireEvent.change(screen.getByLabelText("Peça algo à Vertexa IA"), { target: { value: text } });
      fireEvent.click(screen.getByRole("button", { name: "Enviar" }));
      await waitFor(() => expect(api.ask).toHaveBeenCalledTimes(calls));
    };
    await waitFor(() => expect(api.ask).toHaveBeenCalledTimes(1));
    await send("Mariana Teste", 2);
    expect(api.ask.mock.calls[1]).toEqual(["Mariana Teste", expect.anything(), "resumo_retorno"]);
    await send("Minha agenda", 3);
    expect(api.ask.mock.calls[2]).toHaveLength(2);
  });
});
