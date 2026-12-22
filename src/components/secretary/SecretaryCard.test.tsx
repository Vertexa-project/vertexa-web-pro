import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";

const h = vi.hoisted(() => ({
  queue: null as unknown,
  setItem: vi.fn().mockResolvedValue({}),
  doneReminder: vi.fn().mockResolvedValue(undefined),
  markReturn: vi.fn().mockResolvedValue(undefined),
  doneTask: vi.fn().mockResolvedValue(undefined),
  doneCare: vi.fn().mockResolvedValue(undefined),
  createTask: vi.fn().mockResolvedValue("t-new"),
  find: vi.fn(),
}));
vi.mock("@/hooks/useSecretary", () => {
  const mut = (fn: unknown) => () => ({ mutateAsync: fn, isPending: false });
  return {
    useSecretaryQueue: () => ({ data: h.queue, isLoading: false, isError: false, refetch: vi.fn() }),
    useSetExamItem: mut(h.setItem), useCompleteExamReminder: mut(h.doneReminder), useMarkReturnDone: mut(h.markReturn),
    useCompleteTask: mut(h.doneTask), useCompleteCareMilestone: mut(h.doneCare), useCreateTask: mut(h.createTask),
  };
});
vi.mock("@/lib/api/secretary", () => ({ findPatientCandidates: h.find }));
vi.mock("@/components/comms/SendReminderDialog", () => ({
  SendReminderDialog: (p: { patientId: string; source: string; refId: string | null; dateIso: string | null; context: string }) => (
    <p data-testid="dialogo-lembrete">{`${p.patientId}|${p.source}|${p.refId}|${p.dateIso}|${p.context}`}</p>
  ),
}));

import { SecretaryCard } from "./SecretaryCard";

const Where = () => { const l = useLocation(); return <p data-testid="where">{l.pathname}{l.search}</p>; };
const mount = () => render(<MemoryRouter><SecretaryCard clinicId="c1" /><Where /></MemoryRouter>);
const exam = (extra: Record<string, unknown> = {}) => ({
  key: "o1", source: "order", order_id: "o1", patient_id: "p1", patient_name: "Bia Teste", title: "Check-up", due_on: "2026-11-29",
  total: 5, delivered: 3, pending: [{ id: "i1", name: "TSH" }, { id: "i2", name: "Vitamina D" }], ...extra,
});
const queue = (clinical: boolean, extra: Record<string, unknown> = {}) => ({ clinical, today: "2026-12-01", return_days: 30, exams: [exam()], returns: [], tasks: [], care: [], ...extra });

beforeEach(() => { vi.clearAllMocks(); h.find.mockResolvedValue([]); });

describe("SecretaryCard — profissional", () => {
  it("mostra '3 de 5 entregues · faltam 2', o que falta e marca um item como recebido", async () => {
    h.queue = queue(true);
    mount();
    expect(screen.getByText("3 de 5 entregues · faltam 2")).toBeTruthy();
    expect(screen.getByText("Falta: TSH, Vitamina D")).toBeTruthy();
    expect(screen.getByText("Atrasado")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Recebido: TSH de Bia Teste" }));
    await waitFor(() => expect(h.setItem).toHaveBeenCalledWith({ itemId: "i1", status: "received" }));
  });
  it("lembrete de exame (A2) aparece como '0 de 1' e 'Marcar feito' fecha o lembrete", async () => {
    h.queue = queue(true, { exams: [exam({ key: "r1", source: "reminder", order_id: null, reminder_id: "r9", total: 1, delivered: 0, pending: [{ id: "r9", name: "Raio-X" }], title: null })] });
    mount();
    expect(screen.getByText(/0 de 1 entregue/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Marcar feito: Raio-X de Bia Teste/ }));
    await waitFor(() => expect(h.doneReminder).toHaveBeenCalledWith("r9"));
  });
  it("retorno: Marcar feito e Chamar no app (só navega, não envia)", async () => {
    h.queue = queue(true, { exams: [], returns: [{ key: "gap:p2", source: "gap", reminder_id: null, patient_id: "p2", patient_name: "Caio Teste", due_on: "2026-11-30", last_visit_on: "2026-10-31" }] });
    mount();
    expect(screen.getByText(/última em 31\/10\/2026/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Marcar feito: retorno de Caio Teste" }));
    await waitFor(() => expect(h.markReturn).toHaveBeenCalledWith("p2"));
    fireEvent.click(screen.getByRole("button", { name: "Chamar no app: Caio Teste" }));
    expect(screen.getByTestId("where").textContent).toBe("/mensagens?patient=p2");
  });
  it("aviso de marco do relatório de retorno mostra o nome do marco e 'Marcar feito' conclui o marco (D169)", async () => {
    h.queue = queue(true, { exams: [], returns: [{ key: "reminder:r9", source: "reminder", reminder_id: "r9", patient_id: "p3", patient_name: "Mari Teste", due_on: "2026-12-04", last_visit_on: null, title: "Reavaliar exames", milestone_id: "m9", milestone_kind: "exams" }] });
    mount();
    expect(screen.getByText(/Reavaliar exames · do relatório de retorno/)).toBeTruthy();
    expect(screen.queryByText(/Retorno combinado/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Marcar feito: Reavaliar exames de Mari Teste" }));
    await waitFor(() => expect(h.doneCare).toHaveBeenCalledWith("m9"));
    expect(h.markReturn).not.toHaveBeenCalled();
  });
  it("recepção: aviso de marco de exames mostra o nome, sem 'Marcar feito' (só a equipe clínica conclui; D170)", () => {
    h.queue = queue(false, { exams: [], returns: [{ key: "reminder:r8", source: "reminder", reminder_id: "r8", patient_id: "p3", patient_name: "Mari Teste", due_on: "2026-12-04", last_visit_on: null, title: "Reavaliar exames", milestone_id: "m8", milestone_kind: "exams" }] });
    mount();
    expect(screen.getByText(/Reavaliar exames · do relatório de retorno/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Marcar feito: Reavaliar exames/ })).toBeNull();
  });
  it("tarefa: marca feito; sem paciente não tem ficha nem chamar", async () => {
    h.queue = queue(true, { exams: [], tasks: [{ id: "t1", title: "Comprar toner", due_on: null, patient_id: null, patient_name: null, created_at: "x" }] });
    mount();
    expect(screen.getByText("sem prazo")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Abrir ficha|Chamar no app/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Marcar feito: Comprar toner" }));
    await waitFor(() => expect(h.doneTask).toHaveBeenCalledWith({ id: "t1", done: true }));
  });
  it("mostra 5 por fila e 'Ver mais N'", () => {
    const many = Array.from({ length: 8 }, (_, i) => exam({ key: `o${i}`, order_id: `o${i}`, patient_id: `p${i}`, patient_name: `Paciente ${i}`, due_on: `2026-11-${10 + i}` }));
    h.queue = queue(true, { exams: many });
    mount();
    const sec = screen.getByRole("region", { name: "Exames pendentes" });
    expect(within(sec).getAllByRole("listitem")).toHaveLength(5);
    fireEvent.click(within(sec).getByRole("button", { name: "Ver mais 3" }));
    expect(within(sec).getAllByRole("listitem")).toHaveLength(8);
  });
  it("filas vazias dizem que não há nada", () => {
    h.queue = queue(true, { exams: [] });
    mount();
    expect(screen.getByText("Nenhum exame pendente.")).toBeTruthy();
    expect(screen.getByText("Nenhum retorno a marcar.")).toBeTruthy();
    expect(screen.getByText("Nenhuma tarefa aberta.")).toBeTruthy();
  });
  it("sem clínica não renderiza nada", () => {
    h.queue = queue(true);
    const { container } = render(<MemoryRouter><SecretaryCard clinicId={null} /></MemoryRouter>);
    expect(container.textContent).toBe("");
  });
});

describe("SecretaryCard — recepção (sem acesso clínico)", () => {
  it("vê nome, o que falta, contagem e prazo; sem ficha e sem marcar exame; sem Chamar no app (a recepção não acessa as conversas, D262), com Enviar lembrete", () => {
    h.queue = queue(false);
    mount();
    expect(screen.getByText("Bia Teste")).toBeTruthy();
    expect(screen.getByText("Falta: TSH, Vitamina D")).toBeTruthy();
    expect(screen.getByText("3 de 5 entregues · faltam 2")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Abrir ficha/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Recebido:/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Chamar no app/ })).toBeNull();
    expect(screen.getByRole("button", { name: "Enviar lembrete: Bia Teste" })).toBeTruthy();
  });
  it("recepção marca retorno e tarefa como feitos", async () => {
    h.queue = queue(false, { exams: [], returns: [{ key: "gap:p2", source: "gap", reminder_id: null, patient_id: "p2", patient_name: "Caio", due_on: "2026-11-30", last_visit_on: "2026-10-31" }], tasks: [{ id: "t1", title: "Ligar", due_on: "2026-12-02", patient_id: null, patient_name: null, created_at: "x" }] });
    mount();
    fireEvent.click(screen.getByRole("button", { name: "Marcar feito: retorno de Caio" }));
    fireEvent.click(screen.getByRole("button", { name: "Marcar feito: Ligar" }));
    await waitFor(() => { expect(h.markReturn).toHaveBeenCalled(); expect(h.doneTask).toHaveBeenCalled(); });
  });
});

describe("SecretaryCard — fila Cronograma (E7)", () => {
  const care = (extra: Record<string, unknown> = {}) => ({ id: "m15", patient_id: "p1", patient_name: "Bia Teste", title: "Checagem dos 15 dias", kind: "contact", day_offset: 15, due_on: "2026-11-30", exam_order_id: null, exam_total: null, exam_delivered: null, ...extra });
  it("mostra o marco atrasado e Marcar feito conclui o marco", async () => {
    h.queue = queue(true, { exams: [], care: [care()] });
    mount();
    const sec = screen.getByRole("region", { name: "Cronograma" });
    expect(within(sec).getByText("D15 · Checagem dos 15 dias")).toBeTruthy();
    expect(within(sec).getByText("Atrasado")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Marcar feito: D15 Checagem dos 15 dias de Bia Teste" }));
    await waitFor(() => expect(h.doneCare).toHaveBeenCalledWith("m15"));
  });
  it("marco de exames mostra a contagem do pedido; para a recepção não há Marcar feito (some sozinho com a entrega)", () => {
    h.queue = queue(false, { exams: [], care: [care({ id: "m30", kind: "exams", day_offset: 30, title: "Reavaliação e exames", due_on: "2026-12-01", exam_order_id: "o1", exam_total: 3, exam_delivered: 2 })] });
    mount();
    expect(screen.getByText("2 de 3 entregues · fecha sozinho quando chegarem todos")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Marcar feito: D30/ })).toBeNull();
    expect(screen.getByText("Hoje")).toBeTruthy();
  });
  it("recepção marca contato do cronograma como feito", async () => {
    h.queue = queue(false, { exams: [], care: [care({ due_on: "2026-12-01" })] });
    mount();
    fireEvent.click(screen.getByRole("button", { name: /Marcar feito: D15/ }));
    await waitFor(() => expect(h.doneCare).toHaveBeenCalledWith("m15"));
  });
  it("fila vazia diz que não há marco", () => {
    h.queue = queue(true, { exams: [] });
    mount();
    expect(screen.getByText("Nenhum marco do cronograma para hoje.")).toBeTruthy();
  });
});

describe("Nova tarefa por frase", () => {
  const phrase = (s: string) => { fireEvent.change(screen.getByLabelText("Nova tarefa"), { target: { value: s } }); fireEvent.click(screen.getByRole("button", { name: "Ver prévia" })); };

  it("mostra a prévia (título, prazo, paciente) antes de salvar e só então cria", async () => {
    h.queue = queue(true, { exams: [] });
    h.find.mockResolvedValue([{ id: "pm", full_name: "Mariana Souza" }]);
    mount();
    phrase("ligar para Mariana amanhã");
    expect(screen.getByTestId("nova-tarefa-previa")).toBeTruthy();
    expect((screen.getByLabelText("Título") as HTMLInputElement).value).toBe("Ligar para Mariana");
    expect((screen.getByLabelText("Prazo") as HTMLInputElement).value).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(await screen.findByText("Mariana Souza")).toBeTruthy();
    expect(h.createTask).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Salvar tarefa" }));
    await waitFor(() => expect(h.createTask).toHaveBeenCalledWith(expect.objectContaining({ clinicId: "c1", title: "Ligar para Mariana", patientId: "pm", phrase: "ligar para Mariana amanhã" })));
    await waitFor(() => expect(screen.queryByTestId("nova-tarefa-previa")).toBeNull());
  });
  it("paciente ambíguo pede escolha e bloqueia o salvar até escolher", async () => {
    h.queue = queue(true, { exams: [] });
    h.find.mockResolvedValue([{ id: "a1", full_name: "Ana Paula Lima" }, { id: "a2", full_name: "Ana Costa" }]);
    mount();
    phrase("cobrar exame da Ana sexta");
    expect(await screen.findByText(/Mais de um paciente com “Ana”/)).toBeTruthy();
    expect((screen.getByRole("button", { name: "Salvar tarefa" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByLabelText("Ana Costa"));
    expect((screen.getByRole("button", { name: "Salvar tarefa" }) as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Salvar tarefa" }));
    await waitFor(() => expect(h.createTask).toHaveBeenCalledWith(expect.objectContaining({ patientId: "a2", title: "Cobrar exame da Ana" })));
  });
  it("paciente não encontrado: avisa e deixa salvar sem paciente; sem prazo na frase fica sem prazo", async () => {
    h.queue = queue(true, { exams: [] });
    h.find.mockResolvedValue([]);
    mount();
    phrase("ligar para Zuleica");
    expect(await screen.findByText(/Não achei paciente com “Zuleica”/)).toBeTruthy();
    expect(screen.getByText("sem prazo")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Salvar tarefa" }));
    await waitFor(() => expect(h.createTask).toHaveBeenCalledWith(expect.objectContaining({ patientId: null, dueOn: null })));
  });
  it("frase sem nome: tarefa da clínica, sem busca de paciente", async () => {
    h.queue = queue(true, { exams: [] });
    mount();
    phrase("comprar toner hoje");
    expect(screen.getByText(/Nenhum paciente na frase/)).toBeTruthy();
    expect(h.find).not.toHaveBeenCalled();
  });
  it("frase só com o prazo não vira prévia", () => {
    h.queue = queue(true, { exams: [] });
    mount();
    phrase("amanhã");
    expect(screen.queryByTestId("nova-tarefa-previa")).toBeNull();
    expect(screen.getByRole("alert").textContent).toMatch(/Escreva a tarefa/);
  });
  it("erro ao salvar mostra aviso e mantém a prévia", async () => {
    h.queue = queue(true, { exams: [] });
    h.createTask.mockRejectedValueOnce(new Error("x"));
    mount();
    phrase("comprar toner");
    fireEvent.click(screen.getByRole("button", { name: "Salvar tarefa" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/Não foi possível salvar/);
    expect(screen.getByTestId("nova-tarefa-previa")).toBeTruthy();
  });
});

describe("SecretaryCard — Enviar lembrete (E8)", () => {
  it("profissional: abre o envio com origem, referência, data e contexto de cada fila", () => {
    h.queue = queue(true, {
      returns: [{ key: "ret1", source: "reminder", reminder_id: "r1", patient_id: "p2", patient_name: "Caio Teste", due_on: "2026-12-01", last_visit_on: null }],
      care: [{ id: "m1", patient_id: "p3", patient_name: "Dani Teste", title: "Checagem dos 15 dias", kind: "contact", day_offset: 15, due_on: "2026-12-01", exam_order_id: null, exam_total: null, exam_delivered: null }],
    });
    mount();
    fireEvent.click(screen.getByRole("button", { name: "Enviar lembrete: Bia Teste" }));
    expect(screen.getByTestId("dialogo-lembrete").textContent).toBe("p1|secretary|o1|2026-11-29|Check-up");
    fireEvent.click(screen.getByRole("button", { name: "Enviar lembrete: Caio Teste" }));
    expect(screen.getAllByTestId("dialogo-lembrete").map((e) => e.textContent)).toContain("p2|reminder|r1|2026-12-01|Retorno");
    fireEvent.click(screen.getByRole("button", { name: "Enviar lembrete: Dani Teste" }));
    expect(screen.getAllByTestId("dialogo-lembrete").map((e) => e.textContent)).toContain("p3|care|m1|2026-12-01|D15 · Checagem dos 15 dias");
  });
  it("recepção também envia, sem expor o nome do exame no contexto", () => {
    h.queue = queue(false);
    mount();
    fireEvent.click(screen.getByRole("button", { name: "Enviar lembrete: Bia Teste" }));
    expect(screen.getByTestId("dialogo-lembrete").textContent).toBe("p1|secretary|o1|2026-11-29|Exames pendentes");
  });
});
