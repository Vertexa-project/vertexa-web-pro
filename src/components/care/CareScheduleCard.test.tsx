import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";

const h = vi.hoisted(() => ({
  view: null as unknown,
  admin: false,
  tpl: { custom: false, steps: [{ day: 0, title: "Início", kind: "contact", exams: [] }] },
  create: vi.fn().mockResolvedValue("s1"), pause: vi.fn().mockResolvedValue(undefined), resume: vi.fn().mockResolvedValue(10), discharge: vi.fn().mockResolvedValue(3),
  setStatus: vi.fn().mockResolvedValue(undefined), reschedule: vi.fn().mockResolvedValue(undefined), examOrder: vi.fn().mockResolvedValue("o1"),
}));
vi.mock("@/hooks/useCareSchedule", () => {
  const mut = (fn: unknown) => ({ mutateAsync: fn, isPending: false });
  return {
    useCareSchedule: () => ({ data: h.view, isLoading: false, isError: false, refetch: vi.fn() }),
    useCareActions: () => ({ create: mut(h.create), pause: mut(h.pause), resume: mut(h.resume), discharge: mut(h.discharge), setStatus: mut(h.setStatus), reschedule: mut(h.reschedule), examOrder: mut(h.examOrder) }),
    useCareTemplate: () => ({ data: h.tpl, isLoading: false }),
    useSaveCareTemplate: () => mut(vi.fn()),
  };
});
vi.mock("@/hooks/useIsClinicAdmin", () => ({ useIsClinicAdmin: () => ({ isClinicAdmin: h.admin, isLoading: false, isError: false }) }));

import { CareScheduleCard } from "./CareScheduleCard";

const m = (day: number, extra: Record<string, unknown> = {}) => ({
  id: `m${day}`, day_offset: day, title: ({ 0: "Início do acompanhamento", 15: "Checagem dos 15 dias", 30: "Reavaliação e exames", 45: "Checagem dos 45 dias", 60: "Consulta de retorno" } as Record<number, string>)[day],
  kind: day === 30 ? "exams" : day === 60 ? "consult" : "contact", due_on: `2026-12-${String(1 + day / 5).padStart(2, "0")}`, original_due_on: `2026-12-${String(1 + day / 5).padStart(2, "0")}`,
  status: "planned", done_at: null, auto_done: false, note: null, exam_order_id: null, exam_total: null, exam_delivered: null, exam_names: ["Hemograma", "TSH"], ...extra,
});
const view = (over: Record<string, unknown> = {}, ms: unknown[] = [m(0, { due_on: "2026-12-01" }), m(15, { due_on: "2026-11-28" }), m(30, { due_on: "2026-12-10" }), m(45, { due_on: "2026-12-20" }), m(60, { status: "done", due_on: "2026-11-01" })]) => ({
  clinical: true, today: "2026-12-01", schedule: { id: "s1", status: "active", start_date: "2026-12-01", paused_on: null, paused_days_total: 0, discharged_on: null }, milestones: ms, ...over,
});
const mount = () => render(<CareScheduleCard patientId="p1" patientName="Bia Teste" clinicId="c1" />);

beforeEach(() => { vi.clearAllMocks(); h.admin = false; h.view = view(); });

describe("CareScheduleCard — linha do tempo", () => {
  it("mostra cada marco com seu estado: hoje, atrasado, previsto e feito", () => {
    mount();
    expect(screen.getByTestId("marco-0").getAttribute("data-state")).toBe("today");
    expect(screen.getByTestId("marco-15").getAttribute("data-state")).toBe("overdue");
    expect(screen.getByTestId("marco-30").getAttribute("data-state")).toBe("upcoming");
    expect(screen.getByTestId("marco-60").getAttribute("data-state")).toBe("done");
    expect(within(screen.getByTestId("marco-15")).getByText("Atrasado")).toBeTruthy();
    expect(screen.getByText("Em andamento")).toBeTruthy();
  });
  it("Marcar feito, Pular e Reabrir chamam o marco certo", async () => {
    mount();
    fireEvent.click(screen.getByRole("button", { name: "Marcar feito: D15 Checagem dos 15 dias" }));
    await waitFor(() => expect(h.setStatus).toHaveBeenCalledWith({ id: "m15", status: "done" }));
    fireEvent.click(screen.getByRole("button", { name: "Pular: D45 Checagem dos 45 dias" }));
    await waitFor(() => expect(h.setStatus).toHaveBeenCalledWith({ id: "m45", status: "skipped" }));
    fireEvent.click(screen.getByRole("button", { name: "Reabrir: D60 Consulta de retorno" }));
    await waitFor(() => expect(h.setStatus).toHaveBeenCalledWith({ id: "m60", status: "planned" }));
  });
  it("Mudar data só muda o marco do paciente", async () => {
    mount();
    fireEvent.click(screen.getByRole("button", { name: "Mudar data: D45 Checagem dos 45 dias" }));
    fireEvent.change(screen.getByLabelText("Nova data"), { target: { value: "2026-12-28" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar data" }));
    await waitFor(() => expect(h.reschedule).toHaveBeenCalledWith({ id: "m45", dueOn: "2026-12-28" }));
    expect(await screen.findByRole("status")).toHaveTextContent("Data de Checagem dos 45 dias salva: 28/12/2026.");
  });
  it("marco de exames sem pedido: gera o pedido com os exames do modelo; com pedido mostra 2 de 3 e que fecha sozinho", async () => {
    mount();
    expect(screen.getByText("Pedido de exames ainda não gerado")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Gerar pedido de exames: Reavaliação e exames" }));
    expect((screen.getByLabelText("Exames, um por linha") as HTMLTextAreaElement).value).toBe("Hemograma\nTSH");
    fireEvent.click(screen.getByRole("button", { name: "Gerar pedido" }));
    await waitFor(() => expect(h.examOrder).toHaveBeenCalledWith({ id: "m30", items: ["Hemograma", "TSH"] }));
  });
  it("marco de exames já ligado: texto da contagem e sem botão de gerar", () => {
    h.view = view({}, [m(30, { exam_order_id: "o1", exam_total: 3, exam_delivered: 2 })]);
    mount();
    expect(screen.getByText("2 de 3 entregues · fecha sozinho quando chegarem todos")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Gerar pedido de exames/ })).toBeNull();
  });
  it("marco com pedido todo dispensado (0 de 0) volta a mostrar Gerar pedido", () => {
    h.view = view({}, [m(30, { exam_order_id: "o1", exam_total: 0, exam_delivered: 0 })]);
    mount();
    expect(screen.getByRole("button", { name: "Gerar pedido de exames: Reavaliação e exames" })).toBeTruthy();
  });
  it("marco que fechou sozinho com a entrega do exame mostra o motivo", () => {
    h.view = view({}, [m(30, { status: "done", auto_done: true, exam_order_id: "o1", exam_total: 3, exam_delivered: 3 })]);
    mount();
    expect(screen.getByText("Fechado sozinho: todos os exames chegaram")).toBeTruthy();
  });
});

describe("CareScheduleCard — pausa, retomada e alta", () => {
  it("pausar pede confirmação e só então chama", async () => {
    mount();
    fireEvent.click(screen.getByRole("button", { name: "Pausar" }));
    expect(h.pause).not.toHaveBeenCalled();
    expect(screen.getByText(/ficam congelados e saem do Hoje/)).toBeTruthy();
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Pausar" }));
    await waitFor(() => expect(h.pause).toHaveBeenCalled());
  });
  it("em pausa: marcos congelados, sem Marcar feito; retomar mostra o deslocamento das datas", async () => {
    h.view = view({ schedule: { id: "s1", status: "paused", start_date: "2026-11-01", paused_on: "2026-11-21", paused_days_total: 0, discharged_on: null } },
      [m(0, { due_on: "2026-11-05" }), m(15, { due_on: "2026-11-18" }), m(30, { due_on: "2026-12-10" })]);
    mount();
    expect(screen.getByText(/Em pausa desde 21\/11\/2026/)).toBeTruthy();
    expect(screen.getByTestId("marco-15").getAttribute("data-state")).toBe("frozen");
    expect(screen.queryByRole("button", { name: /Marcar feito/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Retomar" }));
    const dlg = screen.getByRole("dialog");
    expect(within(dlg).getByText(/ficou 10 dias em pausa/)).toBeTruthy();
    expect(within(dlg).getByText("D30 · 10/12/2026 → 20/12/2026")).toBeTruthy();
    expect(within(dlg).queryByText(/D15/)).toBeNull(); // atrasado antes da pausa não anda
    fireEvent.click(within(dlg).getByRole("button", { name: "Retomar" }));
    await waitFor(() => expect(h.resume).toHaveBeenCalled());
  });
  it("alta: avisa quantos marcos serão cancelados e chama a alta", async () => {
    mount();
    fireEvent.click(screen.getByRole("button", { name: "Dar alta" }));
    expect(screen.getByText(/4 marcos futuros são cancelados/)).toBeTruthy();
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Dar alta" }));
    await waitFor(() => expect(h.discharge).toHaveBeenCalled());
  });
  it("encerrado: marcos cancelados sem ações, selo de alta e botão Novo cronograma", async () => {
    h.view = view({ schedule: { id: "s1", status: "discharged", start_date: "2026-11-01", paused_on: null, paused_days_total: 0, discharged_on: "2026-12-01" } }, [m(0, { status: "done" }), m(15, { status: "cancelled" })]);
    mount();
    expect(screen.getByText("Alta em 01/12/2026")).toBeTruthy();
    expect(screen.getByTestId("marco-15").getAttribute("data-state")).toBe("cancelled");
    expect(screen.queryByRole("button", { name: /Marcar feito|Pular|Reabrir/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "Pausar" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Novo cronograma" }));
    await waitFor(() => expect(h.create).toHaveBeenCalledWith(null));
  });
});

describe("CareScheduleCard — criação, recepção e modelo", () => {
  it("sem cronograma: botão Criar cronograma", async () => {
    h.view = view({ schedule: null }, []);
    mount();
    expect(screen.getByText(/ainda não tem cronograma/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Criar cronograma" }));
    await waitFor(() => expect(h.create).toHaveBeenCalledWith(null));
  });
  it("recepção: vê os marcos, marca contato como feito, mas não pausa, dá alta nem conclui marco de exames", () => {
    h.view = view({ clinical: false }, [m(0, { due_on: "2026-12-01", exam_names: [] }), m(30, { due_on: "2026-12-01", exam_names: [] })]);
    mount();
    expect(screen.getByRole("button", { name: /Marcar feito: D0/ })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Marcar feito: D30/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Gerar pedido de exames/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Pausar|Dar alta/ })).toBeNull();
  });
  it("Modelo da clínica só para admin", () => {
    mount();
    expect(screen.queryByRole("button", { name: "Modelo da clínica" })).toBeNull();
  });
  it("admin abre o modelo (com prévia das datas) e a tela não depende de largura fixa", () => {
    h.admin = true;
    mount();
    fireEvent.click(screen.getByRole("button", { name: "Modelo da clínica" }));
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(screen.getByLabelText("Título")).toBeTruthy();
    expect(screen.getByTestId("modelo-previa").textContent).toMatch(/^Quem começar hoje terá: D0 /);
  });
  it("390 px: textos longos quebram (min-w-0, break-words, flex-wrap) em vez de estourar a linha", () => {
    h.view = view({}, [m(15, { title: "Título muito comprido ".repeat(6).trim(), due_on: "2026-12-01" })]);
    const { container } = mount();
    expect(container.querySelector("li .break-words")).not.toBeNull();
    expect(container.querySelector("li .flex-wrap")).not.toBeNull();
    expect(screen.getByTestId("cronograma").className).toContain("min-w-0");
  });
});
