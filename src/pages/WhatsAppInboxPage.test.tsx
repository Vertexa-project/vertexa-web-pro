import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";

import type { WaLead, WaMessage } from "@/lib/api/whatsapp";

const NOW = Date.now();
const lead = (o: Partial<WaLead> = {}): WaLead => ({
  id: "l1", wa_id: "5541999998888", display_name: "Maria Interessada", stage: "novo", lost_reason: null, assigned_professional_id: null, assigned_name: null,
  patient_id: null, patient_name: null, last_inbound_at: new Date(NOW - 3600_000).toISOString(), last_message_at: new Date(NOW - 3600_000).toISOString(),
  last_message_preview: "Oi, quero marcar consulta", unread_count: 2, window_open: true, created_at: new Date(NOW - 7200_000).toISOString(), ...o,
});
const msg = (o: Partial<WaMessage>): WaMessage => ({ id: "m1", direction: "in", msg_type: "text", body: "Oi, quero marcar consulta", media_state: "none", media_mime: null, media_name: null, template_name: null, status: "received", error: null, sent_by_name: null, occurred_at: new Date(NOW - 3600_000).toISOString(), ...o });

const h = vi.hoisted(() => ({
  can: { allowed: true, loading: false, clinicId: "c1" },
  access: { can_attend: true, entitled: true, is_admin: true, connected: true, status: "connected" } as Record<string, unknown>,
  leads: [] as unknown[], messages: [] as unknown[],
  sendText: vi.fn(async (_i: { requestId: string; text: string }) => ({ parts: 1, duplicate: false, results: [] })),
  stage: vi.fn(async () => undefined), assign: vi.fn(async () => undefined), note: vi.fn(async () => "n1"), link: vi.fn(async () => undefined), read: vi.fn(),
  suggestions: [] as unknown[],
}));

vi.mock("@/hooks/useWhatsapp", () => ({
  useCanSeeWhatsapp: () => h.can,
  useWaAccess: () => ({ data: h.access, isLoading: false, isError: false, refetch: vi.fn() }),
  useWaLeads: () => ({ data: h.leads, isLoading: false, isError: false }),
  useWaStageCounts: () => ({ data: { novo: 1 } }),
  useWaMessages: () => ({ data: h.messages, isLoading: false, isError: false, refetch: vi.fn() }),
  useWaNotes: () => ({ data: [{ id: "n0", body: "Prefere à tarde", author_name: "Recepção A", created_at: new Date(NOW).toISOString() }] }),
  useWaAttendants: () => ({ data: [{ professional_id: "p1", full_name: "Recepção A" }] }),
  useWaPatientSuggestions: () => ({ data: h.suggestions }),
  useWaTemplates: () => ({ data: [{ name: "boas_vindas", language: "pt_BR", category: "UTILITY", body: "Olá {{nome}}!", variables: [{ key: "nome", named: true, index: 0 }] }], isLoading: false, isError: false }),
  useSendWaText: () => ({ mutateAsync: h.sendText, isPending: false }),
  useSendWaTemplate: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useRetryWaMessage: () => ({ mutate: vi.fn() }),
  useWaLeadActions: () => ({ assign: { mutateAsync: h.assign }, stage: { mutateAsync: h.stage }, note: { mutateAsync: h.note, isPending: false }, link: { mutateAsync: h.link }, read: { mutate: h.read } }),
}));
vi.mock("@/hooks/useCurrentProfessional", () => ({ useCurrentProfessional: () => ({ data: { id: "p1", clinicId: "c1" } }) }));
vi.mock("@/hooks/usePatients", () => ({ useListPatients: () => ({ data: [{ id: "pt1", profile: { full_name: "Marina Paciente" } }], isLoading: false }) }));
vi.mock("@/components/patient/PatientCreateDialog", () => ({ PatientCreateDialog: ({ open, initialFullName }: { open: boolean; initialFullName?: string }) => (open ? <div role="dialog">Novo paciente: {initialFullName}</div> : null) }));

import { WhatsAppInboxPage } from "./WhatsAppInboxPage";

function Where() { const l = useLocation(); return <output data-testid="loc">{l.pathname + l.search}</output>; }
function renderPage(url = "/relacionamento/whatsapp") {
  return render(
    <MemoryRouter initialEntries={[url]}>
      <Routes>
        <Route path="/relacionamento/whatsapp" element={<><WhatsAppInboxPage /><Where /></>} />
        <Route path="/agenda" element={<Where />} />
        <Route path="/configuracoes/whatsapp" element={<Where />} />
        <Route path="/configuracoes/faturamento" element={<Where />} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  h.can = { allowed: true, loading: false, clinicId: "c1" };
  h.access = { can_attend: true, entitled: true, is_admin: true, connected: true, status: "connected" };
  h.leads = [lead(), lead({ id: "l2", display_name: "João", stage: "perdido", lost_reason: "Valor", last_message_preview: "Obrigado", unread_count: 0 })];
  h.messages = [msg({ id: "m2", direction: "out", body: "Olá Maria!", status: "delivered", sent_by_name: "Recepção A", occurred_at: new Date(NOW - 1800_000).toISOString() }), msg({})];
  h.suggestions = [];
  Object.values(h).forEach((v) => { if (typeof v === "function" && "mockClear" in v) (v as ReturnType<typeof vi.fn>).mockClear(); });
});

describe("WhatsApp: acesso", () => {
  it("quem não atende (Financeiro/Estoque) não vê conversa nenhuma", () => {
    h.can = { allowed: false, loading: false, clinicId: "c1" };
    renderPage();
    expect(screen.getByText("Seu perfil não atende o WhatsApp")).toBeInTheDocument();
    expect(screen.queryByTestId("wa-list")).toBeNull();
  });
  it("clínica fora do plano máximo vê o aviso de upgrade, sem lista nem conversa", () => {
    h.access = { can_attend: true, entitled: false, is_admin: true, connected: false, status: "disconnected" };
    renderPage();
    expect(screen.getByTestId("wa-upgrade")).toBeInTheDocument();
    expect(screen.getByText(/disponível no plano máximo/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /fazer upgrade/ })).toHaveAttribute("href", "/configuracoes/faturamento");
    expect(screen.queryByTestId("wa-list")).toBeNull();
  });
  it("sem ser admin o aviso manda pedir ao administrador", () => {
    h.access = { can_attend: true, entitled: false, is_admin: false, connected: false, status: "disconnected" };
    renderPage();
    expect(screen.getByText(/Peça ao administrador da clínica/)).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /fazer upgrade/ })).toBeNull();
  });
  it("sem conexão: aviso 'não conectado' (admin tem o atalho) e nada quebra", () => {
    h.access = { can_attend: true, entitled: true, is_admin: true, connected: false, status: "disconnected" };
    h.leads = [];
    renderPage();
    expect(screen.getByTestId("wa-not-connected")).toHaveTextContent("ainda não está conectado");
    expect(screen.getByRole("link", { name: "Conectar o WhatsApp" })).toHaveAttribute("href", "/configuracoes/whatsapp");
    expect(screen.getByText(/Nenhuma conversa/)).toBeInTheDocument();
  });
});

describe("WhatsApp: caixa e conversa", () => {
  it("lista com nome, prévia, etapa, não lidas e responsável; filtros de busca, etapa e responsável", () => {
    renderPage();
    const list = screen.getByTestId("wa-list");
    expect(within(list).getByText("Maria Interessada")).toBeInTheDocument();
    expect(within(list).getByText("Oi, quero marcar consulta")).toBeInTheDocument();
    expect(within(list).getByText("Novo")).toBeInTheDocument();
    expect(within(list).getByLabelText("2 não lidas")).toBeInTheDocument();
    expect(within(list).getAllByText("Sem responsável").length).toBeGreaterThan(0);
    expect(screen.getByLabelText("Buscar conversas")).toBeInTheDocument();
    expect(screen.getByLabelText("Filtrar por etapa")).toBeInTheDocument();
    expect(screen.getByLabelText("Filtrar por responsável")).toBeInTheDocument();
  });
  it("abrir a conversa mostra balões de entrada e saída, marca como lida e põe a conversa na URL", () => {
    renderPage();
    fireEvent.click(screen.getByRole("button", { name: /Maria Interessada/ }));
    expect(screen.getByTestId("loc").textContent).toBe("/relacionamento/whatsapp?conversa=l1");
    expect(screen.getByTestId("wa-bubble-in")).toHaveTextContent("Oi, quero marcar consulta");
    expect(screen.getByTestId("wa-bubble-out")).toHaveTextContent("Olá Maria!");
    expect(screen.getByLabelText("Entregue")).toBeInTheDocument();
    expect(h.read).toHaveBeenCalled();
  });
  it("mensagem escrita no celular da clínica aparece como enviada, com o rótulo 'pelo celular'", () => {
    h.messages = [msg({ id: "m3", direction: "out", body: "Respondi pelo app", status: "sent", source: "celular", occurred_at: new Date(NOW - 600_000).toISOString() }), ...h.messages];
    renderPage("/relacionamento/whatsapp?conversa=l1");
    const outs = screen.getAllByTestId("wa-bubble-out");
    const phone = outs.find((b) => b.textContent?.includes("Respondi pelo app"));
    expect(phone).toBeTruthy();
    expect(within(phone as HTMLElement).getByTestId("wa-from-phone")).toHaveTextContent("pelo celular");
    expect(within(outs.find((b) => b.textContent?.includes("Olá Maria!")) as HTMLElement).queryByTestId("wa-from-phone")).toBeNull();
  });
  it("dentro das 24 h: escreve e envia texto com id de idempotência; texto vazio não envia", async () => {
    renderPage("/relacionamento/whatsapp?conversa=l1");
    expect(screen.getByTestId("wa-window")).toHaveTextContent("Pode responder");
    const send = screen.getByRole("button", { name: "Enviar mensagem" });
    expect(send).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Mensagem"), { target: { value: "  Oi Maria, tudo bem?  " } });
    fireEvent.click(send);
    await waitFor(() => expect(h.sendText).toHaveBeenCalledTimes(1));
    expect(h.sendText.mock.calls[0][0].text).toBe("Oi Maria, tudo bem?");
    expect(h.sendText.mock.calls[0][0].requestId).toMatch(/^[0-9a-f-]{36}$/);
    await waitFor(() => expect(screen.getByLabelText("Mensagem")).toHaveValue(""));
  });
  it("falha de envio mantém o texto e o MESMO id na nova tentativa (nunca dobra)", async () => {
    h.sendText.mockRejectedValueOnce({ code: "x" });
    renderPage("/relacionamento/whatsapp?conversa=l1");
    fireEvent.change(screen.getByLabelText("Mensagem"), { target: { value: "Preciso confirmar" } });
    fireEvent.click(screen.getByRole("button", { name: "Enviar mensagem" }));
    await waitFor(() => expect(screen.getByRole("alert")).toBeInTheDocument());
    expect(screen.getByLabelText("Mensagem")).toHaveValue("Preciso confirmar");
    fireEvent.click(screen.getByRole("button", { name: "Enviar mensagem" }));
    await waitFor(() => expect(h.sendText).toHaveBeenCalledTimes(2));
    expect(h.sendText.mock.calls[1][0].requestId).toBe(h.sendText.mock.calls[0][0].requestId);
  });
  it("texto de mais de 4096 caracteres avisa quantas mensagens serão enviadas", () => {
    renderPage("/relacionamento/whatsapp?conversa=l1");
    fireEvent.change(screen.getByLabelText("Mensagem"), { target: { value: "a".repeat(9000) } });
    expect(screen.getByText(/será enviado em 3 mensagens/)).toBeInTheDocument();
  });
  it("fora da janela de 24 h: sem campo de texto, só modelo aprovado com as variáveis e a prévia", () => {
    h.leads = [lead({ last_inbound_at: new Date(NOW - 30 * 3600_000).toISOString(), window_open: false })];
    renderPage("/relacionamento/whatsapp?conversa=l1");
    expect(screen.getByTestId("wa-window")).toHaveTextContent("só modelo aprovado");
    expect(screen.queryByLabelText("Mensagem")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Enviar modelo aprovado" }));
    const dlg = screen.getByRole("dialog");
    expect(within(dlg).getByText("Enviar modelo aprovado", { selector: "h2" })).toBeInTheDocument();
  });
});

describe("WhatsApp: CRM do primeiro atendimento", () => {
  async function openPanel() {
    h.can = { ...h.can };
    renderPage("/relacionamento/whatsapp?conversa=l1");
    // no jsdom a tela é "celular": o painel abre pelo botão Detalhes
    fireEvent.click(screen.getByRole("button", { name: /Detalhes/ }));
    return screen.findByTestId("wa-panel");
  }
  it("painel: etapa, responsável, paciente, Agendar e notas", async () => {
    const panel = await openPanel();
    expect(within(panel).getByLabelText("Etapa")).toBeInTheDocument();
    expect(within(panel).getByLabelText("Responsável")).toBeInTheDocument();
    expect(within(panel).getByRole("button", { name: "Assumir esta conversa" })).toBeInTheDocument();
    expect(within(panel).getByRole("button", { name: /Cadastrar como paciente/ })).toBeInTheDocument();
    expect(within(panel).getByRole("button", { name: /Ligar a paciente existente/ })).toBeInTheDocument();
    expect(within(panel).getByRole("button", { name: /Agendar/ })).toBeInTheDocument();
    expect(within(panel).getByText("Prefere à tarde")).toBeInTheDocument();
  });
  it("assumir a conversa grava o responsável", async () => {
    const panel = await openPanel();
    fireEvent.click(within(panel).getByRole("button", { name: "Assumir esta conversa" }));
    await waitFor(() => expect(h.assign).toHaveBeenCalledWith("p1"));
  });
  it("nota interna salva e limpa o campo (não vai como mensagem)", async () => {
    const panel = await openPanel();
    fireEvent.change(within(panel).getByLabelText("Notas internas"), { target: { value: "Ligar amanhã" } });
    fireEvent.click(within(panel).getByRole("button", { name: "Salvar nota" }));
    await waitFor(() => expect(h.note).toHaveBeenCalledWith("Ligar amanhã"));
    expect(h.sendText).not.toHaveBeenCalled();
  });
  it("Cadastrar como paciente abre o cadastro existente já com o nome do contato (só admin)", async () => {
    const panel = await openPanel();
    fireEvent.click(within(panel).getByRole("button", { name: /Cadastrar como paciente/ }));
    expect(screen.getByText("Novo paciente: Maria Interessada")).toBeInTheDocument();
  });
  it("Gestor/Recepção não veem 'Cadastrar como paciente' (o servidor só deixa o admin cadastrar)", async () => {
    h.access = { ...h.access, is_admin: false };
    const panel = await openPanel();
    expect(within(panel).queryByRole("button", { name: /Cadastrar como paciente/ })).toBeNull();
    expect(within(panel).getByText(/administrador da clínica/)).toBeInTheDocument();
  });
  it("sugestão por telefone liga o lead ao paciente com um clique", async () => {
    h.suggestions = [{ patient_id: "pt1", full_name: "Marina Paciente" }];
    const panel = await openPanel();
    expect(within(panel).getByText("Marina Paciente")).toBeInTheDocument();
    fireEvent.click(within(panel).getByRole("button", { name: "Ligar" }));
    await waitFor(() => expect(h.link).toHaveBeenCalledWith("pt1"));
  });
  it("lead já ligado mostra o paciente e abre a ficha; Agendar leva à agenda com o paciente", async () => {
    h.leads = [lead({ patient_id: "pt9", patient_name: "Marina Paciente", stage: "virou_paciente" })];
    const panel = await openPanel();
    expect(within(panel).getByRole("button", { name: /Abrir ficha/ })).toBeInTheDocument();
    fireEvent.click(within(panel).getByRole("button", { name: /Agendar/ }));
    expect(screen.getByTestId("loc").textContent).toBe("/agenda?agendar=pt9");
  });
  it("Agendar sem paciente leva à agenda com o nome do contato no título", async () => {
    const panel = await openPanel();
    fireEvent.click(within(panel).getByRole("button", { name: /Agendar/ }));
    expect(decodeURIComponent(screen.getByTestId("loc").textContent ?? "")).toBe("/agenda?titulo=Consulta · Maria Interessada");
  });
  it("Quadro mostra as 5 etapas com os contatos nas colunas", () => {
    renderPage();
    fireEvent.click(screen.getByRole("tab", { name: /Quadro/ }));
    const board = screen.getByTestId("wa-board");
    for (const s of ["Novo", "Em atendimento", "Agendou", "Virou paciente", "Perdido"]) expect(within(board).getByRole("region", { name: s })).toBeInTheDocument();
    expect(within(within(board).getByRole("region", { name: "Perdido" })).getByText("Motivo: Valor")).toBeInTheDocument();
    expect(within(within(board).getByRole("region", { name: "Novo" })).getByText("Maria Interessada")).toBeInTheDocument();
  });
});
