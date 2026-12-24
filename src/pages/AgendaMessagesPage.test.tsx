import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const h = vi.hoisted(() => ({
  access: { can_manage: true, can_config_own: true } as Record<string, unknown>,
  config: null as unknown, save: vi.fn(), failSave: false, saveQuick: vi.fn(), quick: null as unknown,
}));
vi.mock("@/hooks/useCurrentProfessional", () => ({ useCurrentProfessional: () => ({ data: { clinicId: "c1", id: "pr1" } }) }));
vi.mock("@/hooks/useAgendaOnline", () => ({ useAgendaAccess: () => ({ data: h.access, isLoading: false }), useAgendaRequests: () => ({ data: [] }) }));
vi.mock("@/hooks/useAgendaMessages", () => ({
  useMessageConfig: () => ({ data: h.config, isLoading: false, isError: false, refetch: vi.fn() }),
  useSaveMessageConfig: () => ({ isPending: false, mutate: (v: unknown, o: { onSuccess?: () => void; onError?: (e: unknown) => void }) => { h.save(v); if (h.failSave) o.onError?.({ message: "INVALID_VARIABLE" }); else o.onSuccess?.(); } }),
  useQuickMessages: () => ({ data: h.quick, isLoading: false, isError: false }),
  useQuickMutations: () => ({ save: { isPending: false, mutate: (v: unknown, o: { onSuccess?: () => void }) => { h.saveQuick(v); o.onSuccess?.(); } }, send: { isPending: false, mutate: vi.fn() } }),
}));
import { AgendaMessagesPage } from "./AgendaMessagesPage";

const it_ = (kind: string, o: Record<string, unknown> = {}) => ({ kind, enabled: false, lead_hours: kind === "lembrete" ? 24 : kind === "pedido_confirmacao" || kind === "cobranca" ? 48 : null, subject: `Título ${kind}`, body: `Texto ${kind} {paciente}`, send_app: true, send_email: true, custom: false,
  default_subject: `Título ${kind}`, default_body: `Texto ${kind} {paciente}`, lead_editable: kind === "lembrete" || kind === "pedido_confirmacao" || kind === "cobranca", ...o });
const cfg = (can_edit: boolean, email_enabled = false) => ({ can_edit, email_enabled, variables: ["paciente", "data", "hora", "local", "profissional", "link_teleconsulta", "clinica"],
  items: ["confirmacao", "pedido_confirmacao", "lembrete", "remarcacao", "cancelamento", "cobranca", "avaliacao"].map((k) => it_(k)) });
const page = () => render(<MemoryRouter initialEntries={["/agenda/mensagens"]}><AgendaMessagesPage /></MemoryRouter>);
beforeEach(() => {
  h.access = { can_manage: true, can_config_own: true }; h.config = cfg(true); h.save.mockClear(); h.saveQuick.mockClear(); h.failSave = false;
  h.quick = { can_edit: true, variables: [], items: [{ id: "q1", title: "Chegar com antecedência", body: "Olá, {paciente}!", active: true }, { id: "q2", title: "Antigo", body: "x", active: false }] };
});

describe("Agenda › Mensagens automáticas", () => {
  it("mostra os sete tipos, todos desligados de partida, com a antecedência padrão", () => {
    page();
    for (const n of ["Confirmação ao marcar", "Pedido de confirmação de presença", "Lembrete antes da consulta", "Aviso de remarcação", "Aviso de cancelamento", "Cobrança por Pix", "Pedido de avaliação"]) expect(screen.getByRole("region", { name: n })).toBeInTheDocument();
    for (const sw of screen.getAllByRole("checkbox", { name: /Enviar esta mensagem/ })) expect(sw).not.toBeChecked();
    expect(within(screen.getByRole("region", { name: "Lembrete antes da consulta" })).getByLabelText("Enviar quantas horas antes")).toHaveValue(24);
    expect(within(screen.getByRole("region", { name: "Pedido de confirmação de presença" })).getByLabelText("Enviar quantas horas antes")).toHaveValue(48);
  });
  it("avisa que o e-mail está simulado enquanto o envio estiver desligado; WhatsApp só na Versão 2", () => {
    page();
    expect(screen.getByText(/e-mails ficam registrados como simulados/i)).toBeInTheDocument();
    expect(screen.queryByText(/SMS/)).toBeNull();
  });
  it("recepção só vê: campos travados e sem botão Salvar", () => {
    h.config = cfg(false);
    h.quick = { can_edit: false, variables: [], items: [{ id: "q1", title: "Chegar com antecedência", body: "x", active: true }] };
    page();
    expect(screen.queryByRole("button", { name: /Salvar mensagens/ })).toBeNull();
    expect(screen.getByText(/Só o administrador e o gestor alteram/)).toBeInTheDocument();
    expect(screen.getAllByRole("checkbox", { name: /Enviar esta mensagem/ })[0]).toBeDisabled();
    expect(screen.getByLabelText("Texto da mensagem: Aviso de cancelamento")).toBeDisabled();
    expect(screen.queryByRole("button", { name: /Novo modelo/ })).toBeNull();
  });
  it("quem não opera a agenda não vê a tela", () => {
    h.access = { can_manage: false, can_config_own: true };
    page();
    expect(screen.getByText(/Apenas o administrador, o gestor ou a Recepção/)).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Lembrete antes da consulta" })).toBeNull();
  });
  it("liga o lembrete, muda a antecedência e o texto, e salva tudo de uma vez", () => {
    page();
    const card = screen.getByRole("region", { name: "Lembrete antes da consulta" });
    fireEvent.click(within(card).getByRole("checkbox", { name: /Enviar esta mensagem/ }));
    fireEvent.change(within(card).getByLabelText("Enviar quantas horas antes"), { target: { value: "12" } });
    fireEvent.change(within(card).getByLabelText("Texto da mensagem: Lembrete antes da consulta"), { target: { value: "Oi {paciente}, amanhã {hora}" } });
    fireEvent.click(within(card).getByRole("checkbox", { name: "E-mail" }));
    fireEvent.click(screen.getByRole("button", { name: "Salvar mensagens" }));
    expect(h.save).toHaveBeenCalledTimes(1);
    const sent = (h.save.mock.calls[0][0] as { items: Array<Record<string, unknown>> }).items;
    expect(sent).toHaveLength(7);
    expect(sent.find((i) => i.kind === "lembrete")).toMatchObject({ enabled: true, lead_hours: 12, body: "Oi {paciente}, amanhã {hora}", send_app: true, send_email: false });
    expect(sent.filter((i) => i.enabled)).toHaveLength(1);
    expect(screen.getByRole("status")).toHaveTextContent("Mensagens salvas");
  });
  it("variável que não existe e antecedência fora de 1 a 168 h travam o salvar e dizem onde", () => {
    page();
    const card = screen.getByRole("region", { name: "Aviso de remarcação" });
    fireEvent.change(within(card).getByLabelText("Texto da mensagem: Aviso de remarcação"), { target: { value: "Oi {apelido}" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar mensagens" }));
    expect(h.save).not.toHaveBeenCalled();
    expect(within(card).getByRole("alert")).toHaveTextContent("{apelido}");
    fireEvent.change(within(card).getByLabelText("Texto da mensagem: Aviso de remarcação"), { target: { value: "Oi {paciente}" } });
    const lem = screen.getByRole("region", { name: "Lembrete antes da consulta" });
    fireEvent.change(within(lem).getByLabelText("Enviar quantas horas antes"), { target: { value: "200" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar mensagens" }));
    expect(h.save).not.toHaveBeenCalled();
    expect(within(lem).getByRole("alert")).toHaveTextContent("1 a 168");
  });
  it("cobrança e avaliação só ligam com a chave Pix e o endereço de avaliação (C18)", () => {
    page();
    const on = (n: string) => fireEvent.click(within(screen.getByRole("region", { name: n })).getByRole("checkbox", { name: /Enviar esta mensagem/ }));
    on("Cobrança por Pix"); on("Pedido de avaliação");
    fireEvent.click(screen.getByRole("button", { name: "Salvar mensagens" }));
    expect(h.save).not.toHaveBeenCalled();
    expect(screen.getByText(/Informe a chave Pix/)).toBeInTheDocument();
    expect(screen.getByText(/Informe o endereço de avaliação/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Chave Pix da clínica"), { target: { value: " pix@clinica.test " } });
    fireEvent.change(screen.getByLabelText("Endereço para avaliar a clínica"), { target: { value: "https://g.page/r/x/review" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar mensagens" }));
    expect((h.save.mock.calls[0][0] as { settings: unknown }).settings).toEqual({ review_url: "https://g.page/r/x/review", pix_key: "pix@clinica.test", pix_holder: null });
  });
  it("erro do servidor aparece em português", () => {
    h.failSave = true;
    page();
    fireEvent.click(screen.getByRole("button", { name: "Salvar mensagens" }));
    expect(screen.getByRole("alert")).toHaveTextContent("variável que não existe");
  });
  it("mostra a prévia com dados de exemplo e restaura o texto padrão", () => {
    page();
    const card = screen.getByRole("region", { name: "Aviso de cancelamento" });
    fireEvent.change(within(card).getByLabelText("Texto da mensagem: Aviso de cancelamento"), { target: { value: "Cancelada, {paciente}" } });
    expect(within(card).getByTestId("previa")).toHaveTextContent("Cancelada, Mariana");
    fireEvent.click(within(card).getByRole("button", { name: "Voltar ao texto padrão" }));
    expect(within(card).getByLabelText("Texto da mensagem: Aviso de cancelamento")).toHaveValue("Texto cancelamento {paciente}");
  });
  it("lista as variáveis do pedido", () => {
    page();
    for (const v of ["{paciente}", "{data}", "{hora}", "{local}", "{profissional}", "{link_teleconsulta}"]) expect(screen.getAllByText(v).length).toBeGreaterThan(0);
  });
  it("mensagens rápidas: lista os modelos e o gestor cria um novo", () => {
    page();
    const quick = screen.getByRole("region", { name: "Mensagens rápidas" });
    expect(quick).toHaveTextContent("Chegar com antecedência");
    expect(quick).toHaveTextContent("Desativado");
    fireEvent.click(within(quick).getByRole("button", { name: /Novo modelo/ }));
    const dlg = screen.getByRole("dialog", { name: "Novo modelo" });
    fireEvent.change(within(dlg).getByLabelText("Título do modelo"), { target: { value: "Bem-vinda" } });
    fireEvent.change(within(dlg).getByLabelText("Texto do modelo"), { target: { value: "Olá, {paciente}!" } });
    fireEvent.click(within(dlg).getByRole("button", { name: "Salvar" }));
    expect(h.saveQuick).toHaveBeenCalledWith({ id: null, title: "Bem-vinda", body: "Olá, {paciente}!", active: true });
  });
});
