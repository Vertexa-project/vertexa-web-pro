import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";

const hoisted = vi.hoisted(() => ({ list: [] as unknown[], queue: null as unknown, openWith: vi.fn(), admin: true, roles: [] as { role: string }[], outcomes: vi.fn() }));
vi.mock("@/components/followup/DigestCard", () => ({ DigestNotice: () => null })); // Quadro #3428, C21: tem teste próprio
vi.mock("@/hooks/useFin", () => ({ useFinContext: () => ({ clinicId: "c1", access: { isAdmin: hoisted.admin, roles: hoisted.roles, can: {} }, isLoading: false }) }));
vi.mock("@/hooks/usePatients", () => ({ useListPatients: () => ({ data: hoisted.list, isLoading: false, isError: false, refetch: vi.fn() }) }));
vi.mock("@/hooks/useCurrentProfessional", () => ({
  useCurrentProfessional: () => ({ data: { id: "pr1", clinicId: "c1" } }),
  useCurrentProfessionalName: () => ({ data: "Dra. Juliana Souza" }),
}));
vi.mock("@/hooks/useAppointments", () => ({
  useAgenda: () => ({
    isLoading: false, isError: false, refetch: vi.fn(),
    items: [
      { id: "internal:1", source: "internal", title: "Retorno", starts_at: "2026-11-16T12:30:00Z", ends_at: null, all_day: false, patient_name: "Camila Teste", professional_name: null, appointmentStatus: "confirmado" },
      { id: "internal:2", source: "internal", title: "Consulta", starts_at: "2026-11-16T14:00:00Z", ends_at: null, all_day: false, patient_name: "Fulano", professional_name: null, appointmentStatus: "desmarcado" },
      { id: "google:3", source: "google", title: "Almoço com fornecedor", starts_at: "2026-11-16T15:00:00Z", ends_at: null, all_day: false, patient_name: null, professional_name: null },
    ],
  }),
}));
vi.mock("@/hooks/useSecretary", () => {
  const mut = () => ({ mutateAsync: vi.fn().mockResolvedValue(undefined), isPending: false });
  return {
    useSecretaryQueue: () => ({ data: hoisted.queue, isLoading: false, isError: false, refetch: vi.fn() }),
    useSetExamItem: mut, useCompleteExamReminder: mut, useMarkReturnDone: mut, useCompleteTask: mut, useCreateTask: mut, useCompleteCareMilestone: mut,
  };
});
vi.mock("@/lib/api/secretary", () => ({ findPatientCandidates: vi.fn().mockResolvedValue([]) }));
vi.mock("@/components/dashboard/OutcomePendingCard", () => ({ OutcomePendingCard: ({ clinicId }: { clinicId: string | null }) => { hoisted.outcomes(clinicId); return null; } }));
vi.mock("@/components/dashboard/AdherenceChart", () => ({ AdherenceChart: () => null }));

import { VertexaAiContext, type VertexaAiContextValue } from "@/components/vertexa-ai/vertexa-ai-context";
import { DashboardPage } from "./DashboardPage";

const mk = (id: string, name: string, extra: Record<string, unknown> = {}) => ({
  id, goal: null, current_weight: null, start_date: null, birth_date: null,
  profile: { full_name: name, email: null, avatar_url: null, avatar_path: null },
  snapshot: null, professionals: [], lastActivityAt: null, lastWeightAt: null, lastPhotoAt: null, lastWorkoutAt: null, ...extra,
});
const old = () => new Date(Date.now() - 12 * 86400000).toISOString();

function Where() {
  const l = useLocation();
  return <p data-testid="where">{l.pathname}{l.search}</p>;
}
const ai: VertexaAiContextValue = {
  open: false, setOpen: vi.fn(), openWith: hoisted.openWith, screen: { screen: "hoje", patientId: null, tab: null },
  contextText: "Hoje", messages: [], pending: false, ask: vi.fn(), actOnDraft: vi.fn(), mode: null,
};

function renderHoje(withAi = true) {
  return render(
    <MemoryRouter>
      <VertexaAiContext.Provider value={withAi ? ai : undefined}>
        <DashboardPage />
        <Where />
      </VertexaAiContext.Provider>
    </MemoryRouter>,
  );
}

describe("Hoje no formato do protótipo", () => {
  it("Gestor sem admin não consulta 'Consultas para fechar' (403 no banco); admin consulta", () => {
    hoisted.list = [];
    hoisted.admin = false;
    hoisted.roles = [{ role: "gestor" }];
    renderHoje().unmount();
    expect(hoisted.outcomes).toHaveBeenLastCalledWith(null);
    hoisted.admin = true;
    hoisted.roles = [];
    renderHoje();
    expect(hoisted.outcomes).toHaveBeenLastCalledWith("c1");
  });

  it("saudação, data e resumo do dia; KPIs e seções reais preservados", () => {
    hoisted.list = [
      mk("11111111-1111-4111-8111-111111111111", "Mariana Teste", { snapshot: { status: "em_risco", weekly_completion_rate: 30, score: 40, level: null, calculated_at: "2026-11-15" }, lastWeightAt: old(), lastActivityAt: old() }),
      mk("22222222-2222-4222-8222-222222222222", "Camila Teste"),
    ];
    renderHoje();
    expect(screen.getByRole("heading", { level: 1 }).textContent).toMatch(/^(Bom dia|Boa tarde|Boa noite), Dra\. Juliana$/);
    const weekday = new Date().toLocaleDateString("pt-BR", { weekday: "long", timeZone: "America/Sao_Paulo" });
    expect(screen.getByText(new RegExp(`${weekday}, \\d+ de .+ · 2 compromissos · 2 pacientes precisam de você`))).toBeTruthy();
    for (const k of ["Pacientes ativos", "Em risco", "Em atenção", "Adesão ao treino", "Com pendências"]) expect(screen.getByText(k)).toBeTruthy();
    for (const t of ["Foco do dia", "Agenda de hoje", "Para reativar", "Pendências de registro", "Vertexa IA sugere", "Adesão ao treino na semana por paciente"]) expect(screen.getAllByText(t).length).toBeGreaterThan(0);
  });

  it("agenda de hoje: horário de Brasília, desmarcado fora, Google marcado; sem dado fictício", () => {
    hoisted.list = [];
    renderHoje();
    const agenda = screen.getByText("Agenda de hoje").closest('[class*="rounded"]') as HTMLElement;
    expect(within(agenda).getByText("09:30")).toBeTruthy();
    expect(within(agenda).getByText("Camila Teste")).toBeTruthy();
    expect(within(agenda).queryByText("Fulano")).toBeNull();
    expect(within(agenda).getByText("Almoço com fornecedor")).toBeTruthy();
    expect(within(agenda).getByText("Google")).toBeTruthy();
    expect(within(agenda).getByRole("button", { name: "Ver semana" })).toBeTruthy();
  });

  it("Foco do dia: ação por motivo preservada (links certos), nome inteiro, nunca 'Tratar'", () => {
    const id1 = "11111111-1111-4111-8111-111111111111";
    const id2 = "22222222-2222-4222-8222-222222222222";
    hoisted.list = [
      mk(id1, "Mariana Teste da Silva Pereira", { snapshot: { status: "atencao", weekly_completion_rate: 41, score: 50, level: null, calculated_at: "2026-11-15" }, lastWeightAt: new Date().toISOString(), lastPhotoAt: new Date().toISOString(), lastWorkoutAt: new Date().toISOString(), lastActivityAt: new Date().toISOString() }),
      mk(id2, "Camila Teste"),
    ];
    renderHoje();
    const foco = screen.getByText("Foco do dia").closest('[class*="rounded"]') as HTMLElement;
    expect(within(foco).getByText("Mariana Teste da Silva Pereira")).toBeTruthy();
    expect(within(foco).getByText("VRI baixo (treino 41% na semana)")).toBeTruthy();
    fireEvent.click(within(foco).getByRole("button", { name: /^Preparar retorno/ }));
    expect(screen.getByTestId("where").textContent).toBe(`/pacientes/${id1}`);
    fireEvent.click(within(foco).getByRole("button", { name: /^Chamar no app/ }));
    expect(screen.getByTestId("where").textContent).toBe(`/mensagens?patient=${id2}`);
    expect(screen.queryByRole("button", { name: /Tratar/ })).toBeNull();
  });

  it("Preparar meu dia e sugestões da tela abrem a Vertexa IA com o pedido", () => {
    hoisted.list = [mk("33333333-3333-4333-8333-333333333333", "Paulo Novo")];
    hoisted.openWith.mockClear();
    renderHoje();
    fireEvent.click(screen.getByRole("button", { name: "Preparar meu dia" }));
    expect(hoisted.openWith).toHaveBeenCalledWith("Quem precisa de mim hoje?");
    fireEvent.click(screen.getByRole("button", { name: "Quem eu devo ligar hoje?" }));
    expect(hoisted.openWith).toHaveBeenLastCalledWith("Quem eu devo ligar hoje?");
  });

  it("sem o painel (fora do AppShell) o Hoje segue funcionando", () => {
    hoisted.list = [];
    renderHoje(false);
    expect(screen.queryByText("Vertexa IA sugere")).toBeNull();
    expect(screen.getByText("Foco do dia")).toBeTruthy();
  });
  it("Secretária no Hoje: 3 filas, atrasado primeiro, '3 de 5' no pedido parcial; clique em Abrir ficha e Chamar no app só navegam", () => {
    hoisted.list = [];
    hoisted.queue = {
      clinical: true, today: "2026-12-01", return_days: 30,
      exams: [
        { key: "o2", source: "order", order_id: "o2", patient_id: "p-bia", patient_name: "Bia Teste", title: "Check-up", due_on: "2026-11-29", total: 5, delivered: 3, pending: [{ id: "i1", name: "TSH" }, { id: "i2", name: "Vitamina D" }] },
        { key: "r1", source: "reminder", reminder_id: "r1", patient_id: "p-ana", patient_name: "Ana Teste", title: null, due_on: "2026-12-03", total: 1, delivered: 0, pending: [{ id: "r1", name: "Hemograma" }] },
      ],
      returns: [{ key: "gap:p-caio", source: "gap", reminder_id: null, patient_id: "p-caio", patient_name: "Caio Teste", due_on: "2026-11-30", last_visit_on: "2026-10-31" }],
      tasks: [{ id: "t1", title: "Ligar para o Bruno", due_on: "2026-12-02", patient_id: "p-bruno", patient_name: "Bruno Teste", created_at: "2026-12-01T10:00:00Z" }],
      care: [{ id: "m15", patient_id: "p-dani", patient_name: "Dani Teste", title: "Checagem dos 15 dias", kind: "contact", day_offset: 15, due_on: "2026-12-01", exam_order_id: null, exam_total: null, exam_delivered: null }],
    };
    renderHoje();
    const card = screen.getByTestId("secretaria");
    expect(within(within(card).getByRole("region", { name: "Cronograma" })).getByText("D15 · Checagem dos 15 dias")).toBeTruthy();
    for (const t of ["Exames pendentes", "Retornos a marcar", "Tarefas"]) expect(within(card).getByRole("region", { name: t })).toBeTruthy();
    const exames = within(card).getByRole("region", { name: "Exames pendentes" });
    expect(within(exames).getByText(/3 de 5 entregues · faltam 2/)).toBeTruthy();
    expect(within(exames).getByText(/0 de 1 entregue/)).toBeTruthy();
    expect(within(exames).getAllByRole("listitem")[0].textContent).toContain("Bia Teste");
    expect(within(exames).getByText(/Falta: TSH, Vitamina D/)).toBeTruthy();
    fireEvent.click(within(exames).getByRole("button", { name: "Abrir ficha: Ana Teste" }));
    expect(screen.getByTestId("where").textContent).toBe("/pacientes/p-ana");
    fireEvent.click(within(exames).getByRole("button", { name: "Chamar no app: Ana Teste" }));
    expect(screen.getByTestId("where").textContent).toBe("/mensagens?patient=p-ana");
    hoisted.queue = null;
  });
});
