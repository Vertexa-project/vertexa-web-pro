import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";

const h = vi.hoisted(() => ({
  page: { available: true, clinic: { name: "Clínica da Dra. Juliana" }, notice: null as string | null, rules: { min_notice_hours: 12, max_window_days: 60 },
    units: [] as unknown[], services: [] as unknown[] } as Record<string, unknown>,
  slots: [] as unknown[], book: vi.fn(), bookError: null as { message: string } | null, slotsRefetch: vi.fn(), isError: false,
}));
vi.mock("@/hooks/usePublicBooking", () => ({
  usePublicPage: () => ({ data: h.page, isLoading: false, isError: h.isError, refetch: vi.fn() }),
  usePublicSlots: (_s: string, service: string | null, unit: string | null) => ({ data: service && unit ? h.slots : undefined, isLoading: false, isError: false, refetch: h.slotsRefetch }),
  usePublicBook: () => ({ isPending: false, mutate: (v: unknown, o: { onSuccess?: (r: unknown) => void; onError?: (e: unknown) => void }) => { h.book(v); if (h.bookError) o.onError?.(h.bookError); else o.onSuccess?.({ id: "a1", starts_at: "2026-12-15T12:00:00Z", service_name: "Consulta", unit_name: "Consultório", unit_address: "Rua A, 10", is_telemedicine: false }); } }),
}));
vi.mock("@/lib/api/clinicBrand", () => ({ clinicLogoUrl: (p?: string | null) => (p ? `https://x.test/${p}` : null) }));
import { PublicBookingPage } from "./PublicBookingPage";

const unit = (o: Record<string, unknown>) => ({ id: "u1", name: "Consultório", address: "Rua A, 10", is_telemedicine: false, notice: null, ...o });
const svc = (o: Record<string, unknown>) => ({ id: "s1", name: "Consulta", duration_min: 30, ...o });
const slot = (iso: string) => ({ starts_at: iso, ends_at: iso, unit_id: "u1" });
const view = () => render(<MemoryRouter initialEntries={["/agendar/dra-juliana"]}><Routes><Route path="/agendar/:slug" element={<PublicBookingPage />} /></Routes></MemoryRouter>);
const fill = (name = "Maria Silva", phone = "11988887777", email = "maria@exemplo.com", birth = "17051990") => {
  fireEvent.change(screen.getByLabelText("Nome completo"), { target: { value: name } });
  fireEvent.change(screen.getByLabelText(/Celular/), { target: { value: phone } });
  fireEvent.change(screen.getByLabelText("E-mail"), { target: { value: email } });
  fireEvent.change(screen.getByLabelText("Data de nascimento"), { target: { value: birth } });
};

beforeEach(() => {
  h.page = { available: true, clinic: { name: "Clínica da Dra. Juliana" }, notice: null, rules: { min_notice_hours: 12, max_window_days: 60 },
    units: [unit({}), unit({ id: "u2", name: "Telemedicina", address: null, is_telemedicine: true })], services: [svc({}), svc({ id: "s2", name: "Retorno", duration_min: 20 })] };
  h.slots = [slot("2026-12-15T12:00:00Z"), slot("2026-12-15T12:30:00Z"), slot("2026-12-16T13:00:00Z")];
  h.book.mockClear(); h.bookError = null; h.isError = false; h.slotsRefetch.mockClear();
});

describe("Página pública de agendamento", () => {
  it("página desligada ou inexistente mostra indisponível, sem formulário", () => {
    h.page = { available: false };
    view();
    expect(screen.getByText(/não está disponível neste endereço/)).toBeInTheDocument();
    expect(screen.queryByLabelText("Nome completo")).toBeNull();
  });
  it("mostra a marca da clínica e só os passos na ordem: local, serviço, horário, dados", () => {
    view();
    expect(screen.getByRole("heading", { level: 1, name: "Clínica da Dra. Juliana" })).toBeInTheDocument();
    expect(screen.getByRole("radiogroup", { name: "Local de atendimento" })).toBeInTheDocument();
    expect(screen.queryByRole("radiogroup", { name: "Serviço" })).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: /Consultório/ }));
    expect(screen.getByRole("radiogroup", { name: "Serviço" })).toBeInTheDocument();
    expect(screen.queryByText("Escolha o dia e o horário")).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: /Consulta/ }));
    expect(screen.getByText("Escolha o dia e o horário")).toBeInTheDocument();
    expect(screen.queryByLabelText("Nome completo")).toBeNull();
  });
  it("mostra o logo, quem atende com o registro e o link de avaliação, sem depoimento", () => {
    h.page = { ...h.page, clinic: { name: "Clínica da Dra. Juliana", logo_path: "c1/logo.png", color: "#0E7490" }, review_url: "https://g.page/r/x/review",
      professionals: [{ name: "Dra. Teste", type: "doctor", registry: "CRM-AM 1234" }] };
    const { container } = view();
    expect(container.querySelector("header img")?.getAttribute("src")).toContain("c1/logo.png");
    expect(screen.getByRole("list", { name: "Quem atende" })).toHaveTextContent("Dra. Teste · Médico(a) · CRM-AM 1234");
    expect(screen.getByRole("link", { name: /Avalie a clínica/ })).toHaveAttribute("href", "https://g.page/r/x/review");
    expect((container.firstChild as HTMLElement).style.getPropertyValue("--primary")).toMatch(/^19\d \d+% \d+%$/);
  });
  it("com um local e um serviço só, pula direto para os horários", () => {
    h.page = { ...h.page, units: [unit({})], services: [svc({})] };
    view();
    expect(screen.queryByRole("radiogroup", { name: "Local de atendimento" })).toBeNull();
    expect(screen.getByRole("group", { name: "Dias com horário livre" })).toBeInTheDocument();
  });
  it("lista os dias que têm horário livre e os horários do dia escolhido, em horário de Brasília", () => {
    h.page = { ...h.page, units: [unit({})], services: [svc({})] };
    view();
    const days = within(screen.getByRole("group", { name: "Dias com horário livre" })).getAllByRole("button");
    expect(days).toHaveLength(2);
    fireEvent.click(days[0]);
    const times = within(screen.getByRole("group", { name: /Horários de/ })).getAllByRole("button").map((b) => b.textContent);
    expect(times).toEqual(["09:00", "09:30"]);
    expect(screen.getByText("Horários de Brasília.")).toBeInTheDocument();
  });
  it("sem horário livre avisa", () => {
    h.page = { ...h.page, units: [unit({})], services: [svc({})] }; h.slots = [];
    view();
    expect(screen.getByText("Sem horários livres nestas datas.")).toBeInTheDocument();
  });
  it("pede os dados só depois do horário; valida cada campo antes de enviar", () => {
    h.page = { ...h.page, units: [unit({})], services: [svc({})] };
    view();
    expect(screen.queryByLabelText("Nome completo")).toBeNull();
    fireEvent.click(within(screen.getByRole("group", { name: "Dias com horário livre" })).getAllByRole("button")[0]);
    fireEvent.click(screen.getByRole("button", { name: "09:00" }));
    fireEvent.click(screen.getByRole("button", { name: "Pedir este horário" }));
    expect(screen.getByText("Informe nome e sobrenome.")).toBeInTheDocument();
    expect(screen.getByText("Informe o celular com DDD.")).toBeInTheDocument();
    expect(screen.getByText("Informe um e-mail válido.")).toBeInTheDocument();
    expect(screen.getByText(/data de nascimento \(dd\/mm\/aaaa\)/)).toBeInTheDocument();
    expect(h.book).not.toHaveBeenCalled();
  });
  it("envia com celular e nascimento normalizados, a chave do clique e o campo-armadilha vazio; mostra a confirmação", async () => {
    h.page = { ...h.page, units: [unit({})], services: [svc({})] };
    view();
    fireEvent.click(within(screen.getByRole("group", { name: "Dias com horário livre" })).getAllByRole("button")[0]);
    fireEvent.click(screen.getByRole("button", { name: "09:30" }));
    fill();
    fireEvent.click(screen.getByRole("button", { name: "Pedir este horário" }));
    expect(h.book).toHaveBeenCalledTimes(1);
    const sent = h.book.mock.calls[0][0] as Record<string, unknown>;
    expect(sent).toMatchObject({ slug: "dra-juliana", serviceId: "s1", unitId: "u1", startsAt: "2026-12-15T12:30:00Z", name: "Maria Silva", phone: "(11) 98888-7777", email: "maria@exemplo.com", birthISO: "1990-05-17", website: "" });
    expect(String(sent.key).length).toBeGreaterThanOrEqual(8);
    expect(await screen.findByText("Pedido de consulta registrado")).toBeInTheDocument();
    expect(screen.getByText(/Rua A, 10/)).toBeInTheDocument();
  });
  it("exige aceitar a orientação do local quando existe", () => {
    h.page = { ...h.page, units: [unit({ notice: "Cancelamentos com menos de 24 horas são cobrados." })], services: [svc({})] };
    view();
    fireEvent.click(within(screen.getByRole("group", { name: "Dias com horário livre" })).getAllByRole("button")[0]);
    fireEvent.click(screen.getByRole("button", { name: "09:00" }));
    fill();
    expect(screen.getByText(/Cancelamentos com menos de 24 horas/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Pedir este horário" }));
    expect(screen.getByText("Leia e aceite as orientações para continuar.")).toBeInTheDocument();
    expect(h.book).not.toHaveBeenCalled();
    fireEvent.click(screen.getByLabelText("Li e aceito as orientações"));
    fireEvent.click(screen.getByRole("button", { name: "Pedir este horário" }));
    expect(h.book).toHaveBeenCalledTimes(1);
    expect((h.book.mock.calls[0][0] as { acceptNotice: boolean }).acceptNotice).toBe(true);
  });
  it("horário que acabou de ser ocupado: explica, volta a buscar horários e não mostra a confirmação", async () => {
    h.page = { ...h.page, units: [unit({})], services: [svc({})] };
    h.bookError = { message: "SLOT_UNAVAILABLE" };
    view();
    fireEvent.click(within(screen.getByRole("group", { name: "Dias com horário livre" })).getAllByRole("button")[0]);
    fireEvent.click(screen.getByRole("button", { name: "09:00" }));
    fill();
    fireEvent.click(screen.getByRole("button", { name: "Pedir este horário" }));
    await waitFor(() => expect(h.slotsRefetch).toHaveBeenCalled());
    expect(screen.queryByText("Pedido de consulta registrado")).toBeNull();
    expect(screen.getByText(/Escolha outro horário/)).toBeInTheDocument();
  });
  it("campo-armadilha fica fora da tela e da leitura, e não recebe foco", () => {
    h.page = { ...h.page, units: [unit({})], services: [svc({})] };
    view();
    fireEvent.click(within(screen.getByRole("group", { name: "Dias com horário livre" })).getAllByRole("button")[0]);
    fireEvent.click(screen.getByRole("button", { name: "09:00" }));
    const trap = document.getElementById("pb-website") as HTMLInputElement;
    expect(trap.tabIndex).toBe(-1);
    expect(trap.closest("[aria-hidden='true']")).not.toBeNull();
  });
  it("celular 390 px: nada força rolagem lateral (colunas com min-w-0 e quebra de palavra)", () => {
    h.page = { ...h.page, units: [unit({ name: "Consultório com um nome muito longo para testar a quebra de linha em tela pequena" })], services: [svc({})] };
    const { container } = view();
    expect(container.querySelector(".max-w-xl")).not.toBeNull();
    expect(container.querySelectorAll(".overflow-x-auto, .overflow-x-scroll").length).toBe(0);
    expect(container.querySelector(".break-words")).not.toBeNull();
  });
});
