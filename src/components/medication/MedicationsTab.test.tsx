import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

import type { MedApp, MedDelivery, MedItem, MedOverview } from "@/lib/domain/treatment";

const h = vi.hoisted(() => ({
  overview: null as unknown,
  confirm: vi.fn(),
  deliver: vi.fn(),
  removeDelivery: vi.fn(),
  changeSchedule: vi.fn(),
  dispatch: vi.fn(),
  saveSchedule: vi.fn(),
  preview: { data: { kept: 3, cancelled_dates: ["2026-12-10", "2026-12-17"], new_dates: ["2026-12-12", "2026-12-26"] }, isLoading: false, isError: false },
  stock: { data: [{ item_id: "it1", item_name: "Tirzepatida caneta", unit_id: "u1", unit_name: "Matriz", qty_on_hand: 4 }], isLoading: false },
  lots: { data: [{ lot_id: "l-ok", lot_code: "L-OK", expiry_date: "2027-06-30", qty_on_hand: 3, expired: false }, { lot_id: "l-old", lot_code: "L-EXP", expiry_date: "2026-11-01", qty_on_hand: 2, expired: true }], isLoading: false },
}));
const pend = () => ({ mutateAsync: vi.fn().mockResolvedValue({}), isPending: false });
vi.mock("@/hooks/useMedication", () => ({
  useMedOverview: () => ({ data: h.overview, isLoading: false, isError: false, refetch: vi.fn() }),
  useMedMutations: () => ({
    addStatement: pend(), reconcile: pend(), suspend: pend(), saveSchedule: { mutateAsync: h.saveSchedule, isPending: false }, changeSchedule: { mutateAsync: h.changeSchedule, isPending: false },
    reschedule: pend(), cancel: pend(), confirm: { mutateAsync: h.confirm, isPending: false }, deliver: { mutateAsync: h.deliver, isPending: false }, removeDelivery: { mutateAsync: h.removeDelivery, isPending: false }, dismiss: pend(), linkExam: pend(), unlinkExam: pend(), completeReview: pend(), dispatch: { mutateAsync: h.dispatch, isPending: false },
  }),
  useSchedulePreview: () => h.preview,
  useMedStockOptions: () => h.stock,
  useMedStockLots: () => h.lots,
  usePendingExams: () => ({ data: [], isLoading: false }),
}));
vi.mock("@/lib/domain/stockMoves", async (orig) => ({ ...(await orig<object>()), todayIsoBR: () => "2026-12-04" }));

import { ConfirmApplicationDialog } from "./ConfirmApplicationDialog";
import { DeliveryDialog } from "./DeliveryDialog";
import { MedicationsTab } from "./MedicationsTab";
import { ScheduleDialog } from "./ScheduleDialog";

const v1 = { id: "v1", version: 1, dose: 2.5, unit: "mg", route: "subcutânea", frequency: "1x por semana", valid_from: null, valid_to: null, action: "start", note: null, created_at: "2026-11-20T10:00:00Z", prescribed_by: "Dra. Teste", discipline: "medico" };
const item = (o: Partial<MedItem> = {}): MedItem => ({ id: "it1", name: "Tirzepatida", kind: "medication", status: "active", suspended_reason: null, suspended_at: null, suspended_by: null, current: v1, versions: [v1], schedule: null, ...o });
const app = (o: Partial<MedApp> = {}): MedApp => ({ id: "a1", item_id: "it1", item_name: "Tirzepatida", scheduled_on: "2026-12-10", place: "clinic", status: "planned", state: "planned", days_late: 0, done_on: null, dose: null, unit: null, performed_by: null, note: null,
  cancel_reason: null, moved_to: null, report: null, exams: [], pending_exams: 0, stock: null, reminder_patient: null, reminder_pro: null, ...o });
const ov = (o: Partial<MedOverview> = {}): MedOverview => ({ today: "2026-12-04", deliveries: [], items: [item()], statements: [], next: [], history: [], tasks: [], audit: [], patient_reminder_enabled: true,
  can_prescribe_medication: true, can_prescribe_supplement: false, can_apply: true, ...o });

const del = (o: Partial<MedDelivery> = {}): MedDelivery => ({ id: "d1", item_id: "it1", delivered_on: "2026-12-01", quantity: 2, note: "caixa com 2", stock: false, by: "Dra. Teste", at: "2026-12-01T10:00:00Z", ...o });

beforeEach(() => { h.deliver.mockClear(); h.removeDelivery.mockClear(); h.dispatch.mockClear(); h.confirm.mockClear(); h.changeSchedule.mockClear(); h.saveSchedule.mockClear(); });

describe("aba Medicamentos", () => {
  it("o relato do paciente fica separado da prescrição, com a fonte, e dose vazia continua vazia", () => {
    h.overview = ov({ items: [], statements: [{ id: "s1", name: "Ozempic", kind: "medication", dose: null, unit: null, route: null, frequency: null, valid_from: null, valid_to: null, source: "patient", note: null, created_at: "2026-12-03T10:00:00Z", item_id: null, item_status: null, reported_by: "Mariana" }] });
    render(<MedicationsTab patientId="p" />);
    const relato = screen.getByTestId("relato");
    expect(relato).toHaveTextContent("Ozempic");
    expect(relato).toHaveTextContent("Contado pelo paciente");
    expect(relato).toHaveTextContent("Dose não informada");
    expect(screen.queryByTestId("med-item")).toBeNull();
    expect(screen.getByText(/Nenhum medicamento na lista/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Conciliar" })).toBeEnabled();
  });
  it("mostra a receita atual com versão, e a suspensão com motivo e autor", () => {
    h.overview = ov({ items: [item(), item({ id: "it2", name: "Ozempic", status: "suspended", suspended_reason: "náusea intensa", suspended_at: "2026-12-01T10:00:00Z", suspended_by: "Dra. Teste", current: null, versions: [] })] });
    render(<MedicationsTab patientId="p" />);
    const cards = screen.getAllByTestId("med-item");
    expect(cards[0]).toHaveTextContent("2,5 mg · subcutânea · 1x por semana");
    expect(cards[0]).toHaveTextContent("Receita versão 1");
    expect(cards[1]).toHaveTextContent("Suspenso");
    expect(cards[1]).toHaveTextContent("Motivo: náusea intensa");
    expect(cards[1]).toHaveTextContent("por Dra. Teste");
  });
  it("atrasada e relato do paciente: só o profissional confirma; o texto diz que é relato", () => {
    h.overview = ov({ next: [app({ state: "late", days_late: 4, scheduled_on: "2026-11-30", report: { status: "pending", on: "2026-12-03", at: null, note: null } })] });
    render(<MedicationsTab patientId="p" />);
    const row = screen.getByTestId("aplicacao");
    expect(row).toHaveTextContent("Atrasada · 4 dias");
    expect(row).toHaveTextContent("Isso é um relato: só conta como realizada quando você confirmar");
    expect(screen.getByRole("button", { name: "Confirmar aplicação" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Recusar relato" })).toBeInTheDocument();
  });
  it("exame pendente aparece só como aviso; falha de envio aparece com o motivo", () => {
    h.overview = ov({ next: [app({ pending_exams: 2, exams: [{ id: "e1", name: "Hemograma", status: "pending" }, { id: "e2", name: "TSH", status: "pending" }], reminder_patient: { status: "failed", due_on: "2026-12-10", error: "Paciente sem conta no app", attempts: 3 } })] });
    render(<MedicationsTab patientId="p" />);
    expect(screen.getByText(/2 exames pendentes/)).toBeInTheDocument();
    expect(screen.getByText(/só aviso/)).toBeInTheDocument();
    expect(screen.getByText(/O aviso ao paciente falhou: Paciente sem conta no app \(3 tentativas\)/)).toBeInTheDocument();
  });
  it("sem a disciplina: lê, mas Suspender e Criar agenda ficam desligados com o motivo", () => {
    h.overview = ov({ can_prescribe_medication: false, can_apply: false });
    render(<MedicationsTab patientId="p" />);
    expect(screen.getByRole("button", { name: /Suspender/ })).toBeDisabled();
    expect(screen.getByRole("button", { name: /Criar agenda/ })).toBeDisabled();
    expect(screen.getByText(/Só médico mexe na prescrição de medicamento/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Novo relato ou receita/ })).toBeDisabled();
  });
  it("histórico: realizada com dose, responsável e lote; cancelada com motivo", () => {
    h.overview = ov({ history: [app({ id: "h1", status: "done", state: "done", done_on: "2026-12-01", dose: 5, unit: "mg", performed_by: "Enf. Ana", stock: { lot: "L-OK", expiry: "2027-06-30", qty: 1 } }),
      app({ id: "h2", status: "cancelled", state: "cancelled", cancel_reason: "paciente em viagem" })] });
    render(<MedicationsTab patientId="p" />);
    const rows = screen.getAllByTestId("historico");
    expect(rows[0]).toHaveTextContent("5 mg · Na clínica · aplicada por Enf. Ana · baixa do lote L-OK");
    expect(rows[1]).toHaveTextContent("Motivo: paciente em viagem");
  });
});

describe("avisos", () => {
  it("a equipe envia agora os avisos vencidos da clínica e vê o resultado, inclusive falhas", async () => {
    h.dispatch.mockResolvedValue({ sent: 2, failed: 1, expired: 0 });
    h.overview = ov();
    render(<MedicationsTab patientId="p" clinicId="c1" />);
    expect(screen.getByText(/Os avisos também saem sozinhos todo dia de manhã/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Enviar agora os avisos vencidos" }));
    await waitFor(() => expect(h.dispatch).toHaveBeenCalledWith("c1"));
    expect(await screen.findByText("2 avisos enviados, 1 com falha.")).toBeInTheDocument();
  });
  it("com o aviso desligado na clínica o botão não aparece e o texto explica", () => {
    h.overview = ov({ patient_reminder_enabled: false });
    render(<MedicationsTab patientId="p" clinicId="c1" />);
    expect(screen.queryByRole("button", { name: "Enviar agora os avisos vencidos" })).toBeNull();
    expect(screen.getByText(/aviso ao paciente e o “Informar que apliquei” do app estão desligados/)).toBeInTheDocument();
  });
});

describe("confirmar aplicação", () => {
  it("dose e unidade começam vazias; só preenche com o botão da receita", () => {
    render(<ConfirmApplicationDialog app={app()} patientId="p" prescribed={{ dose: 2.5, unit: "mg" }} onClose={vi.fn()} />);
    expect(screen.getByLabelText("Dose aplicada")).toHaveValue("");
    expect(screen.getByLabelText("Unidade da dose")).toHaveValue("");
    fireEvent.click(screen.getByRole("button", { name: /Usar a dose da receita/ }));
    expect(screen.getByLabelText("Dose aplicada")).toHaveValue("2,5");
    expect(screen.getByLabelText("Unidade da dose")).toHaveValue("mg");
  });
  it("sem dose não envia; sem receita com dose não há botão de preencher", async () => {
    render(<ConfirmApplicationDialog app={app()} patientId="p" prescribed={{ dose: null, unit: null }} onClose={vi.fn()} />);
    expect(screen.queryByRole("button", { name: /Usar a dose da receita/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Confirmar aplicação" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/dose/);
    expect(h.confirm).not.toHaveBeenCalled();
  });
  it("baixa do estoque: lote vencido aparece marcado e desligado; exige autorização; envia lote e quantidade", async () => {
    h.confirm.mockResolvedValue({});
    render(<ConfirmApplicationDialog app={app()} patientId="p" prescribed={null} onClose={vi.fn()} />);
    fireEvent.change(screen.getByLabelText("Dose aplicada"), { target: { value: "5" } });
    fireEvent.change(screen.getByLabelText("Unidade da dose"), { target: { value: "mg" } });
    fireEvent.click(screen.getByLabelText(/Dar baixa no estoque/));
    fireEvent.change(screen.getByLabelText("Item do estoque"), { target: { value: "it1|u1" } });
    const expired = screen.getByRole("option", { name: /L-EXP.*VENCIDO/ }) as HTMLOptionElement;
    expect(expired.disabled).toBe(true);
    expect((screen.getByRole("option", { name: /L-OK/ }) as HTMLOptionElement).disabled).toBe(false);
    fireEvent.change(screen.getByLabelText("Lote usado"), { target: { value: "l-ok" } });
    fireEvent.click(screen.getByRole("button", { name: "Confirmar aplicação" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/autorizo|autoriza/i);
    expect(h.confirm).not.toHaveBeenCalled();
    fireEvent.click(screen.getByLabelText(/Autorizo a baixa/));
    fireEvent.click(screen.getByRole("button", { name: "Confirmar aplicação" }));
    await waitFor(() => expect(h.confirm).toHaveBeenCalledTimes(1));
    expect(h.confirm.mock.calls[0][0]).toMatchObject({ appId: "a1", dose: 5, unit: "mg", place: "clinic", stock: { item_id: "it1", unit_id: "u1", lot_id: "l-ok", qty: 1, authorized: true } });
  });
  it("em casa não oferece baixa de estoque", () => {
    render(<ConfirmApplicationDialog app={app({ place: "home" })} patientId="p" prescribed={null} onClose={vi.fn()} />);
    expect(screen.queryByLabelText(/Dar baixa no estoque/)).toBeNull();
  });
});

describe("mudar o intervalo", () => {
  const sched = { id: "s1", interval_kind: "weekly" as const, interval_n: 1, anchor_on: "2026-12-10", place: "clinic" as const, patient_notice_days: 0, pro_notice_days: 7 };
  it("primeiro mostra o que muda; só o segundo clique confirma", async () => {
    h.changeSchedule.mockResolvedValue({});
    render(<ScheduleDialog item={item({ schedule: sched })} patientId="p" onClose={vi.fn()} />);
    fireEvent.change(screen.getByLabelText("Repetição"), { target: { value: "every_n_days" } });
    fireEvent.change(screen.getByLabelText(/De quantos em quantos/), { target: { value: "14" } });
    fireEvent.change(screen.getByLabelText("Próxima aplicação"), { target: { value: "2026-12-12" } });
    fireEvent.click(screen.getByRole("button", { name: "Ver o que muda" }));
    const prev = await screen.findByTestId("schedule-preview");
    expect(prev).toHaveTextContent("3 aplicações do passado ficam como estão");
    expect(prev).toHaveTextContent("2 aplicações futuras serão canceladas");
    expect(h.changeSchedule).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Confirmar mudança" }));
    await waitFor(() => expect(h.changeSchedule).toHaveBeenCalledTimes(1));
    expect(h.changeSchedule.mock.calls[0][0]).toMatchObject({ itemId: "it1", kind: "every_n_days", n: 14, firstOn: "2026-12-12", proNotice: 7 });
  });
  it("sem agenda: cria direto, sem prévia", async () => {
    h.saveSchedule.mockResolvedValue("x");
    render(<ScheduleDialog item={item()} patientId="p" onClose={vi.fn()} />);
    fireEvent.change(screen.getByLabelText("Primeira aplicação"), { target: { value: "2026-12-10" } });
    fireEvent.click(screen.getByRole("button", { name: "Criar agenda" }));
    await waitFor(() => expect(h.saveSchedule).toHaveBeenCalledTimes(1));
    expect(h.saveSchedule.mock.calls[0][0]).toMatchObject({ kind: "weekly", n: 1, firstOn: "2026-12-10", patientNotice: 0, proNotice: 7 });
  });
});

describe("entregas de canetas/doses", () => {
  it("cada medicamento com receita tem Registrar entrega e o histórico Entregas com data, quantidade, baixa e observação", () => {
    h.overview = ov({ deliveries: [del(), del({ id: "d2", quantity: 1, note: null, stock: true, delivered_on: "2026-11-20" }), del({ id: "d3", item_id: "outro" })] });
    render(<MedicationsTab patientId="p" />);
    expect(screen.getByRole("button", { name: /Registrar entrega/ })).toBeEnabled();
    const list = screen.getByTestId("entregas");
    expect(list).toHaveTextContent("01/12/2026 · 2 canetas/doses");
    expect(list).toHaveTextContent("sem baixa de estoque · por Dra. Teste · caixa com 2");
    expect(list).toHaveTextContent("20/11/2026 · 1 caneta/dose");
    expect(list).toHaveTextContent("baixa no estoque");
    expect(list.querySelectorAll("li")).toHaveLength(2);
  });
  it("sem entrega mostra o vazio; sem receita não oferece o botão; sem a disciplina fica desligado", () => {
    h.overview = ov();
    const { unmount } = render(<MedicationsTab patientId="p" />);
    expect(screen.getByTestId("entregas")).toHaveTextContent("Nenhuma entrega registrada.");
    unmount();
    h.overview = ov({ items: [item({ current: null, versions: [] })] });
    const r2 = render(<MedicationsTab patientId="p" />);
    expect(screen.queryByRole("button", { name: /Registrar entrega/ })).toBeNull();
    r2.unmount();
    h.overview = ov({ can_apply: false, deliveries: [del()] });
    render(<MedicationsTab patientId="p" />);
    expect(screen.getByRole("button", { name: /Registrar entrega/ })).toBeDisabled();
    expect(screen.queryByRole("button", { name: /Apagar entrega/ })).toBeNull();
  });
  it("apagar chama a RPC da entrega", async () => {
    h.removeDelivery.mockResolvedValue(undefined);
    h.overview = ov({ deliveries: [del()] });
    render(<MedicationsTab patientId="p" />);
    fireEvent.click(screen.getByRole("button", { name: "Apagar entrega de 01/12/2026" }));
    await waitFor(() => expect(h.removeDelivery).toHaveBeenCalledWith("d1"));
  });
  it("mais de 3 entregas: mostra 3 e abre o resto em Ver todas", () => {
    h.overview = ov({ deliveries: [1, 2, 3, 4, 5].map((n) => del({ id: `d${n}` })) });
    render(<MedicationsTab patientId="p" />);
    expect(screen.getByTestId("entregas").querySelectorAll("li")).toHaveLength(3);
    fireEvent.click(screen.getByRole("button", { name: "Ver todas (5)" }));
    expect(screen.getByTestId("entregas").querySelectorAll("li")).toHaveLength(5);
  });
  it("diálogo: data de hoje, quantidade 1, sem baixa por padrão; quantidade inválida não envia; só registra sem item", async () => {
    h.deliver.mockResolvedValue("x");
    const onClose = vi.fn();
    render(<DeliveryDialog item={item()} patientId="p" onClose={onClose} />);
    expect(screen.getByLabelText("Data da entrega")).toHaveValue("2026-12-04");
    expect(screen.getByLabelText("Quantidade (canetas/doses)")).toHaveValue("1");
    expect(screen.getByLabelText(/Dar baixa no estoque/)).toHaveValue("");
    fireEvent.change(screen.getByLabelText("Quantidade (canetas/doses)"), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "Registrar entrega" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/quantidade/);
    expect(h.deliver).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("Quantidade (canetas/doses)"), { target: { value: "2" } });
    fireEvent.change(screen.getByLabelText("Observação (opcional)"), { target: { value: " caixa " } });
    fireEvent.click(screen.getByRole("button", { name: "Registrar entrega" }));
    await waitFor(() => expect(h.deliver).toHaveBeenCalledTimes(1));
    expect(h.deliver.mock.calls[0][0]).toEqual({ itemId: "it1", deliveredOn: "2026-12-04", quantity: 2, note: "caixa", stock: null });
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });
  it("diálogo com item de estoque envia item e unidade; erro do banco aparece e o diálogo fica aberto", async () => {
    h.deliver.mockRejectedValue({ message: "LOT_EXPIRED" });
    const onClose = vi.fn();
    render(<DeliveryDialog item={item()} patientId="p" onClose={onClose} />);
    fireEvent.change(screen.getByLabelText(/Dar baixa no estoque/), { target: { value: "it1|u1" } });
    fireEvent.click(screen.getByRole("button", { name: "Registrar entrega" }));
    await waitFor(() => expect(h.deliver).toHaveBeenCalledTimes(1));
    expect(h.deliver.mock.calls[0][0]).toMatchObject({ itemId: "it1", quantity: 1, stock: { item_id: "it1", unit_id: "u1" } });
    expect(await screen.findByRole("alert")).toHaveTextContent("Esse lote está vencido");
    expect(onClose).not.toHaveBeenCalled();
  });
});
