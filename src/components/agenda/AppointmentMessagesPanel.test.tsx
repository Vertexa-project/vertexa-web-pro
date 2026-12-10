import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";

const h = vi.hoisted(() => ({
  history: [] as unknown[], quick: null as unknown, send: vi.fn(), sendResult: { app: { status: "sent" }, email: { status: "simulated" } } as unknown, failSend: false, loading: false,
}));
vi.mock("@/hooks/useAgendaMessages", () => ({
  useMessageHistory: () => ({ data: h.history, isLoading: h.loading, isError: false }),
  useQuickMessages: () => ({ data: h.quick, isLoading: false, isError: false }),
  useQuickMutations: () => ({ send: { isPending: false, mutate: (v: unknown, o: { onSuccess?: (r: unknown) => void; onError?: (e: unknown) => void }) => { h.send(v); if (h.failSend) o.onError?.({ message: "NO_RECIPIENT" }); else o.onSuccess?.(h.sendResult); } } }),
}));
import { AppointmentMessagesPanel } from "./AppointmentMessagesPanel";

const entry = (o: Record<string, unknown>) => ({ kind: "lembrete", channel: "app", status: "sent", at: "2026-12-10T12:00:00Z", subject: "Lembrete de consulta", body: "Olá, Mariana!", to_email: null, by_name: null, ...o });
beforeEach(() => {
  h.history = [entry({}), entry({ channel: "email", status: "simulated", to_email: "m@x.test" }), entry({ kind: "rapida", status: "sent", by_name: "Ana Recepção" }), entry({ kind: "pedido_confirmacao", channel: null, status: "scheduled", at: "2026-12-12T12:00:00Z" })];
  h.quick = { can_edit: false, variables: [], items: [{ id: "q1", title: "Chegar com antecedência", body: "Olá, {paciente}! Chegue 10 min antes, {data} às {hora}.", active: true }, { id: "q2", title: "Atraso", body: "Atraso de {profissional}", active: true }] };
  h.send.mockClear(); h.failSend = false; h.loading = false;
  h.sendResult = { app: { status: "sent" }, email: { status: "simulated" } };
});
const panel = () => render(<AppointmentMessagesPanel appointmentId="a1" clinicId="c1" />);

describe("Mensagens da consulta: histórico e mensagem rápida", () => {
  it("lista o que foi enviado (tipo, canal, simulado/enviado, quando) e o que está agendado", () => {
    panel();
    const list = screen.getByRole("list", { name: "Mensagens da consulta" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(4);
    expect(list).toHaveTextContent("Lembrete");
    expect(list).toHaveTextContent("Aviso no app enviado");
    expect(list).toHaveTextContent("E-mail simulado");
    expect(list).toHaveTextContent("Mensagem rápida");
    expect(list).toHaveTextContent("Ana Recepção");
    expect(list).toHaveTextContent("Pedido de confirmação");
    expect(list).toHaveTextContent("Agendada");
  });
  it("sem mensagens: texto claro", () => {
    h.history = [];
    panel();
    expect(screen.getByText(/Nenhuma mensagem automática enviada ou agendada/)).toBeInTheDocument();
  });
  it("Mensagem rápida: escolhe o modelo, vê o texto e envia por app e e-mail", () => {
    panel();
    fireEvent.click(screen.getByRole("button", { name: "Mensagem rápida" }));
    const dlg = screen.getByRole("dialog", { name: "Mensagem rápida" });
    fireEvent.change(within(dlg).getByLabelText("Modelo"), { target: { value: "q1" } });
    expect(within(dlg).getByTestId("previa")).toHaveTextContent("Olá, Mariana! Chegue 10 min antes");
    fireEvent.click(within(dlg).getByRole("button", { name: "Enviar mensagem" }));
    expect(h.send).toHaveBeenCalledWith({ appointmentId: "a1", templateId: "q1", channels: ["app", "email"] });
    expect(within(dlg).getByRole("status")).toHaveTextContent("Aviso enviado no app. E-mail registrado como simulado");
  });
  it("só e-mail quando o app é desmarcado; sem canal ou sem modelo não envia", () => {
    panel();
    fireEvent.click(screen.getByRole("button", { name: "Mensagem rápida" }));
    const dlg = screen.getByRole("dialog", { name: "Mensagem rápida" });
    fireEvent.click(within(dlg).getByRole("button", { name: "Enviar mensagem" }));
    expect(h.send).not.toHaveBeenCalled();
    expect(within(dlg).getByRole("alert")).toHaveTextContent("Escolha um modelo");
    fireEvent.change(within(dlg).getByLabelText("Modelo"), { target: { value: "q2" } });
    fireEvent.click(within(dlg).getByRole("checkbox", { name: "Aviso no app" }));
    fireEvent.click(within(dlg).getByRole("button", { name: "Enviar mensagem" }));
    expect(h.send).toHaveBeenCalledWith({ appointmentId: "a1", templateId: "q2", channels: ["email"] });
    fireEvent.click(within(dlg).getByRole("checkbox", { name: "E-mail" }));
    fireEvent.click(within(dlg).getByRole("button", { name: "Enviar mensagem" }));
    expect(h.send).toHaveBeenCalledTimes(1);
    expect(within(dlg).getByRole("alert")).toHaveTextContent("Escolha ao menos um canal");
  });
  it("mostra o motivo quando o canal fica de fora (sem app)", () => {
    h.sendResult = { app: { status: "blocked", reason: "no_app" }, email: { status: "pending" } };
    panel();
    fireEvent.click(screen.getByRole("button", { name: "Mensagem rápida" }));
    const dlg = screen.getByRole("dialog", { name: "Mensagem rápida" });
    fireEvent.change(within(dlg).getByLabelText("Modelo"), { target: { value: "q1" } });
    fireEvent.click(within(dlg).getByRole("button", { name: "Enviar mensagem" }));
    expect(within(dlg).getByRole("status")).toHaveTextContent("Sem app");
    expect(within(dlg).getByRole("status")).toHaveTextContent("E-mail na fila de envio");
  });
  it("erro do servidor em português", () => {
    h.failSend = true;
    panel();
    fireEvent.click(screen.getByRole("button", { name: "Mensagem rápida" }));
    const dlg = screen.getByRole("dialog", { name: "Mensagem rápida" });
    fireEvent.change(within(dlg).getByLabelText("Modelo"), { target: { value: "q1" } });
    fireEvent.click(within(dlg).getByRole("button", { name: "Enviar mensagem" }));
    expect(within(dlg).getByRole("alert")).toHaveTextContent("destinatário");
  });
  it("sem modelo cadastrado e sem poder editar: orienta procurar o gestor", () => {
    h.quick = { can_edit: false, variables: [], items: [] };
    panel();
    fireEvent.click(screen.getByRole("button", { name: "Mensagem rápida" }));
    expect(screen.getByText(/Nenhum modelo ativo/)).toBeInTheDocument();
  });
});
