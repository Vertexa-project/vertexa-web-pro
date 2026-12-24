import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const h = vi.hoisted(() => ({
  contact: { email: "ana@x.test", accepts_email: true, has_app: true, can_email: true } as Record<string, unknown>,
  settings: { clinic_name: "Clínica Aurora", email_enabled: false, from_name: null, from_address: null, reply_to: null, template: "Oi {nome}, é {data} na {clinica}.", custom_template: true, clinical: true } as Record<string, unknown>,
  mode: { mode: "simulated", reason: "no_key" } as Record<string, unknown>,
  timeline: [] as unknown[],
  send: vi.fn(),
  dispatch: vi.fn(),
  setAccepts: vi.fn(),
  save: vi.fn(),
}));
vi.mock("@/lib/api/communications", async () => {
  const dom = await import("@/lib/domain/communication");
  return {
    fetchCommSettings: async () => h.settings,
    fetchPatientContact: async () => dom.normalizeContact(h.contact),
    fetchEmailMode: async () => dom.normalizeEmailMode(h.mode),
    fetchCommTimeline: async () => dom.normalizeTimeline(h.timeline),
    sendCommunication: (...a: unknown[]) => h.send(...a),
    dispatchEmail: (...a: unknown[]) => h.dispatch(...a),
    setPatientAcceptsEmail: (...a: unknown[]) => h.setAccepts(...a),
    saveCommSettings: (...a: unknown[]) => h.save(...a),
  };
});

import { CommunicationsTab } from "./CommunicationsTab";
import { SendReminderDialog } from "./SendReminderDialog";
import { CommSettingsRow } from "@/components/settings/CommSettingsRow";

const wrap = (ui: React.ReactNode) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);
const dlg = (extra: Partial<React.ComponentProps<typeof SendReminderDialog>> = {}) =>
  wrap(<SendReminderDialog patientId="p1" patientName="Ana Paula Souza" clinicId="c1" source="care" refId="m1" dateIso="2026-12-20" context="D30 · Reavaliação" onClose={vi.fn()} {...extra} />);

beforeEach(() => {
  vi.clearAllMocks();
  h.contact = { email: "ana@x.test", accepts_email: true, has_app: true, can_email: true };
  h.settings = { clinic_name: "Clínica Aurora", email_enabled: false, from_name: null, from_address: null, reply_to: null, template: "Oi {nome}, é {data} na {clinica}.", custom_template: true, clinical: true };
  h.mode = { mode: "simulated", reason: "no_key" };
  h.timeline = [];
  h.send.mockResolvedValue({ lines: ["App: enviado.", "E-mail: simulado (em teste, nada saiu)."], ok: true });
});

describe("SendReminderDialog — escolha de canal", () => {
  it("abre com app e e-mail marcados, modelo preenchido com {nome} {data} {clinica} e o aviso de e-mail em teste", async () => {
    dlg();
    const app = (await screen.findByLabelText("App")) as HTMLInputElement;
    expect(app.checked).toBe(true);
    expect((screen.getByLabelText("E-mail") as HTMLInputElement).checked).toBe(true);
    expect((screen.getByLabelText("Mensagem") as HTMLTextAreaElement).value).toBe("Oi Ana, é 20/12/2026 na Clínica Aurora.");
    expect((await screen.findByTestId("email-simulado")).textContent).toContain("E-mail em teste: nada sai até a clínica ligar o envio.");
  });
  it("sem o aviso quando o envio real está ligado", async () => {
    h.mode = { mode: "real" };
    dlg();
    await screen.findByLabelText("App");
    await waitFor(() => expect(screen.queryByTestId("email-simulado")).toBeNull());
  });
  it("paciente que não aceita e-mail: canal desabilitado, explicado, e só o app vai", async () => {
    h.contact = { email: "ana@x.test", accepts_email: false, has_app: true };
    dlg();
    const email = (await screen.findByLabelText("E-mail")) as HTMLInputElement;
    expect(email.disabled).toBe(true);
    expect(email.checked).toBe(false);
    expect(screen.getByText(/não aceita e-mail/i)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Enviar" }));
    await waitFor(() => expect(h.send).toHaveBeenCalled());
    expect(h.send.mock.calls[0][0]).toMatchObject({ patientId: "p1", channels: ["app"], source: "care", refId: "m1", dateIso: "2026-12-20" });
  });
  it("sem e-mail cadastrado: explica e não oferece", async () => {
    h.contact = { email: null, accepts_email: true, has_app: true };
    dlg();
    expect(((await screen.findByLabelText("E-mail")) as HTMLInputElement).disabled).toBe(true);
    expect(screen.getByText(/não tem e-mail cadastrado/i)).toBeTruthy();
  });
  it("envia pelos dois canais com o texto editado e mostra o resultado", async () => {
    dlg();
    const ta = (await screen.findByLabelText("Mensagem")) as HTMLTextAreaElement;
    fireEvent.change(ta, { target: { value: "Texto ajustado pelo profissional" } });
    fireEvent.click(screen.getByRole("button", { name: "Enviar" }));
    await waitFor(() => expect(h.send).toHaveBeenCalled());
    expect(h.send.mock.calls[0][0]).toMatchObject({ channels: ["app", "email"], body: "Texto ajustado pelo profissional" });
    expect((await screen.findByTestId("envio-resultado")).textContent).toContain("simulado");
  });
  it("desmarcar tudo desabilita o botão", async () => {
    dlg();
    fireEvent.click(await screen.findByLabelText("App"));
    fireEvent.click(screen.getByLabelText("E-mail"));
    expect((screen.getByRole("button", { name: "Enviar" }) as HTMLButtonElement).disabled).toBe(true);
  });
  it("recepção: texto padrão só para leitura, sem campo de edição", async () => {
    h.settings = { ...h.settings, clinical: false };
    dlg();
    expect((await screen.findByTestId("texto-padrao")).textContent).toBe("Oi Ana, é 20/12/2026 na Clínica Aurora.");
    expect(screen.queryByRole("textbox", { name: "Mensagem" })).toBeNull();
    expect(screen.getByText(/sem informação de saúde/i)).toBeTruthy();
  });
  it("lembrete manual sem data pede a data", async () => {
    dlg({ dateIso: null, source: "manual", refId: null });
    const data = await screen.findByLabelText(/Data do compromisso/);
    const texto = () => (screen.getByLabelText("Mensagem") as HTMLTextAreaElement).value;
    // Sem data, o texto não afirma um compromisso; com data, volta o modelo da clínica (D296).
    expect(texto()).toBe("Olá, Ana! Passando para lembrar do seu acompanhamento com a Clínica Aurora. Qualquer dúvida, fale com a gente pelo app.");
    fireEvent.change(data, { target: { value: "2026-12-20" } });
    expect(texto()).toBe("Oi Ana, é 20/12/2026 na Clínica Aurora.");
  });
});

describe("CommunicationsTab — caixa única", () => {
  it("lista mensagens do app, lembretes e e-mails com canal e estado, e permite reenviar o que falhou", async () => {
    h.timeline = [
      { id: "1", at: "2026-12-01T12:00:00Z", kind: "reminder", channel: "email", direction: "out", status: "simulated", subject: "Lembrete da Clínica Aurora", body: "Oi Ana", source: "care", by: "Dra. Eva", to_email: "ana@x.test" },
      { id: "2", at: "2026-12-01T11:00:00Z", kind: "reminder", channel: "email", direction: "out", status: "failed", subject: "Lembrete", body: "Oi", error: "Resend 422: domínio", source: "manual", by: null, to_email: null },
      { id: "3", at: "2026-12-01T10:00:00Z", kind: "message", channel: "app", direction: "in", status: "received", subject: null, body: "Posso remarcar?", source: "chat", by: "Ana", to_email: null },
      { id: "4", at: "2026-12-01T09:00:00Z", kind: "reminder", channel: "app", direction: "out", status: "sent", subject: "Lembrete", body: "Oi", source: "secretary", by: null, to_email: null },
    ];
    h.dispatch.mockResolvedValue({ status: "simulated" });
    wrap(<CommunicationsTab patientId="p1" patientName="Ana" clinicId="c1" />);
    const items = await screen.findAllByTestId("comunicacao-item");
    expect(items.map((i) => `${i.getAttribute("data-channel")}/${i.getAttribute("data-status")}`)).toEqual(["email/simulated", "email/failed", "app/received", "app/sent"]);
    expect(screen.getByText("Simulado")).toBeTruthy();
    expect(screen.getByText("Resend 422: domínio")).toBeTruthy();
    expect(screen.getByText("Posso remarcar?")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Reenviar e-mail" }));
    await waitFor(() => expect(h.dispatch).toHaveBeenCalledWith("2"));
  });
  it("vazio, aviso de e-mail em teste e opt-out gravado", async () => {
    wrap(<CommunicationsTab patientId="p1" patientName="Ana" clinicId="c1" />);
    expect(await screen.findByText(/Nenhuma comunicação ainda/)).toBeTruthy();
    expect((await screen.findByTestId("email-simulado")).textContent).toContain("E-mail em teste");
    const box = (await screen.findByLabelText("Aceita receber e-mail")) as HTMLInputElement;
    await waitFor(() => expect(box.disabled).toBe(false));
    fireEvent.click(box);
    await waitFor(() => expect(h.setAccepts).toHaveBeenCalledWith("p1", false));
  });
  it("conteúdo restrito aparece como aviso, não como texto vazio", async () => {
    h.timeline = [{ id: "9", at: "2026-12-01T12:00:00Z", kind: "reminder", channel: "app", direction: "out", status: "sent", subject: "L", body: null, source: "manual", by: null, to_email: null }];
    wrap(<CommunicationsTab patientId="p1" patientName="Ana" clinicId="c1" />);
    expect(await screen.findByText(/só para a equipe clínica/)).toBeTruthy();
  });
});

describe("CommSettingsRow", () => {
  it("valida e salva remetente, modelo e liga o envio; sem segredo na tela", async () => {
    h.save.mockResolvedValue(undefined);
    wrap(<CommSettingsRow clinicId="c1" />);
    fireEvent.click(screen.getByRole("button", { name: "Configurar e-mail" }));
    await waitFor(() => expect((screen.getByRole("button", { name: "Salvar" }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.change(await screen.findByLabelText("E-mail do remetente"), { target: { value: "isso nao e email" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/remetente/);
    expect(h.save).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("E-mail do remetente"), { target: { value: "avisos@aurora.test" } });
    fireEvent.change(screen.getByLabelText("Modelo do lembrete"), { target: { value: "Oi {exame}" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/\{exame\}/);
    fireEvent.change(screen.getByLabelText("Modelo do lembrete"), { target: { value: "Oi {nome}, na {clinica} em {data}" } });
    fireEvent.click(screen.getByLabelText(/Ligar o envio de e-mail/));
    expect(screen.getByTestId("previa-modelo").textContent).toContain("Oi Ana, na Clínica Aurora em 20/12/2026");
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    await waitFor(() => expect(h.save).toHaveBeenCalled());
    expect(h.save.mock.calls[0][0]).toMatchObject({ clinicId: "c1", enabled: true, fromAddress: "avisos@aurora.test", template: "Oi {nome}, na {clinica} em {data}" });
    expect(document.body.textContent).not.toMatch(/api[_ ]?key|re_[a-z0-9]{6,}/i);
  });
});
