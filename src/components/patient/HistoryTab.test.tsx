import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { activityItems, addendumItem, clinicalDocItem, encounterItem, fileItem, sortHistory, weightItem, type HistoryItem } from "@/lib/domain/patientHistory";

const api = vi.hoisted(() => ({
  result: { items: [] as HistoryItem[], failed: [] as string[], truncated: [] as string[] },
  reject: false,
}));
const print = vi.hoisted(() => ({ download: vi.fn(async () => undefined), forPrint: vi.fn(async (ids: string[]) => ids.map((id) => ({ id, started_at: "2026-12-01T13:00:00Z", finalized_at: null, is_demo: false, template_snapshot: { sections: [] }, fields: {}, addenda: [] }))) }));

vi.mock("@/lib/api/patientHistory", () => ({
  getPatientHistory: vi.fn(async () => {
    if (api.reject) throw new Error("falhou");
    return api.result;
  }),
  getEncountersForPrint: print.forPrint,
  MAX_PRINT_ENCOUNTERS: 60,
}));
vi.mock("@/components/clinical/StartEncounterButton", () => ({ StartEncounterButton: ({ label }: { label?: string }) => <button>{label ?? "Iniciar atendimento"}</button> }));
vi.mock("@/lib/api/clinicBrand", () => ({ getMyClinicBrand: vi.fn(async () => ({ clinicId: "c", name: "Clínica Fictícia", logoPath: null, color: null })) }));
vi.mock("@/lib/pdf/generateHistoryPrint", () => ({ downloadHistoryPrint: print.download }));
vi.mock("@/lib/api/documents", () => ({ getDocumentSignedUrl: vi.fn(async () => "https://exemplo.test/a.pdf") }));
vi.mock("@/components/documents/DocumentViewDialog", () => ({
  DocumentViewDialog: ({ id, onClose }: { id: string; onClose: () => void }) => (
    <div role="dialog">
      Documento aberto {id}
      <button onClick={onClose}>fechar</button>
    </div>
  ),
}));
import { HistoryTab } from "./HistoryTab";

// Radix Select no jsdom precisa destes métodos de ponteiro.
Element.prototype.hasPointerCapture ??= () => false;
Element.prototype.releasePointerCapture ??= () => undefined;
Element.prototype.scrollIntoView ??= () => undefined;

const enc = (id: string, started_at: string, o: Record<string, unknown> = {}) => {
  const item = encounterItem({ id, status: "finalizado", started_at, ended_at: null, finalized_at: started_at, professional_name: "Profissional Fictício", is_demo: false, agreements_sent_at: null, kind: "inicial", template_name: "Prontuário padrão", template_version: 1, reused: false, ...o });
  return id === "e2" ? { ...item, body: Array.from({ length: 12 }, (_, i) => `Campo ${i + 1}: valor`).join("\n"), diagnoses: ["Hipotireoidismo"] } : item;
};
const doc = (id: string, signed_at: string, o: Record<string, unknown> = {}) =>
  clinicalDocItem({ id, clinic_id: "c", patient_id: "p", patient_name: null, encounter_id: null, appointment_id: null, doc_type: "receita", title: `Receita ${id}`, signed_at, professional_name: "Profissional Fictício", professional_registry: null, provider: "demo", is_demo: false, sncr_number: null, item_count: 1, invalidated: false, invalidated_at: null, invalidated_reason: null, resend_count: 0, ...o });

const show = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <HistoryTab patientId="p1" patientName="Paciente Fictício" clinicId="c1" />
      </MemoryRouter>
    </QueryClientProvider>,
  );

const recent = new Date(Date.now() - 2 * 86_400_000).toISOString();
const older = new Date(Date.now() - 200 * 86_400_000).toISOString();

beforeEach(() => {
  api.reject = false;
  print.download.mockClear();
  print.forPrint.mockClear();
  api.result = {
    items: sortHistory([
      enc("e1", older),
      enc("e2", recent),
      enc("e3", recent, { status: "rascunho", template_name: null }),
      doc("r1", recent),
      doc("x1", recent, { doc_type: "exames", title: "Pedido de exames x1" }),
      addendumItem({ id: "a1", encounter_id: "e2", text: "Ajuste da conduta", created_at: recent, author: "Dra. Teste" }, recent),
      fileItem({ id: "f1", patient_id: "p", uploaded_by_role: "professional", uploaded_by_professional_id: null, kind: "other", title: "Laudo enviado", file_path: "p/l.pdf", mime_type: null, file_size_bytes: null, uploaded_at: recent, created_at: recent, uploaded_by_name: null }),
      weightItem({ id: "w1", patient_id: "p", weight_kg: 82.4, measured_at: recent, source: "app", created_at: recent })!,
      ...activityItems([{ id: "h1", patient_id: "p", type: "hydration_logged", payload: { liters: 0.25 }, created_at: recent }]),
    ]),
    failed: [],
    truncated: [],
  };
});

describe("HistoryTab", () => {
  it("mostra todos os tipos numa lista só, com número por tipo e links para abrir", async () => {
    show();
    expect(await screen.findByText("Laudo enviado")).toBeInTheDocument();
    expect(screen.getByText("Peso: 82,4 kg")).toBeInTheDocument();
    expect(screen.getByText("Hábitos do dia")).toBeInTheDocument();
    expect(screen.getByText("Receita r1")).toBeInTheDocument();
    expect(screen.getByText(/Adendo ao atendimento de/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Modelos \(2\)/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Texto livre \(1\)/ })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Histórico do paciente" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "+ Novo atendimento" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Notas privadas/ })).toBeNull();
    expect(screen.getByRole("button", { name: /Exames \(1\)/ })).toBeInTheDocument();
    const links = screen.getAllByRole("link", { name: "Abrir atendimento" }).map((a) => a.getAttribute("href"));
    expect(links).toContain("/pacientes/p1/atendimento/e2");
  });

  it("filtra por tipo e limpa com 'Tudo'", async () => {
    const user = userEvent.setup();
    show();
    await screen.findByText("Laudo enviado");
    await user.click(screen.getByRole("button", { name: /Receitas/ }));
    expect(screen.getByText("Receita r1")).toBeInTheDocument();
    expect(screen.queryByText("Laudo enviado")).toBeNull();
    expect(screen.getByRole("button", { name: /Receitas/ })).toHaveAttribute("aria-pressed", "true");
    await user.click(screen.getByRole("button", { name: /^Tudo/ }));
    expect(screen.getByText("Laudo enviado")).toBeInTheDocument();
  });

  it("filtra por período: datas escolhidas escondem o atendimento antigo e 'Imprimir' conta só o período", async () => {
    const user = userEvent.setup();
    show();
    await screen.findByText("Laudo enviado");
    expect(screen.getByRole("button", { name: "Imprimir atendimentos (2)" })).toBeEnabled();
    await user.click(screen.getByLabelText("Período"));
    await user.click(await screen.findByRole("option", { name: "Últimos 30 dias" }));
    expect(screen.getByRole("button", { name: "Imprimir atendimentos (1)" })).toBeEnabled();
    expect(screen.getByRole("button", { name: /Modelos \(1\)/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Texto livre \(1\)/ })).toBeInTheDocument(); // rascunho e3
    await user.click(screen.getByLabelText("Período"));
    await user.click(await screen.findByRole("option", { name: "Escolher datas" }));
    fireEvent.change(screen.getByLabelText("De"), { target: { value: "2099-01-01" } });
    expect(await screen.findByText(/Nada neste filtro/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Imprimir atendimentos" })).toBeDisabled();
  });

  it("Imprimir atendimentos avisa que o PDF foi baixado", async () => {
    const user = userEvent.setup();
    show();
    await user.click(await screen.findByRole("button", { name: "Imprimir atendimentos (2)" }));
    expect(await screen.findByText("PDF baixado com 2 atendimentos.")).toBeInTheDocument();
  });

  it("abre documento clínico em janela e arquivo enviado por link assinado", async () => {
    const user = userEvent.setup();
    const open = vi.spyOn(window, "open").mockReturnValue({ location: { href: "" }, close: vi.fn(), opener: null } as unknown as Window);
    show();
    await screen.findByText("Receita r1");
    await user.click(screen.getAllByRole("button", { name: "Abrir documento" })[0]);
    expect(await screen.findByRole("dialog")).toHaveTextContent("Documento aberto");
    await user.click(screen.getByRole("button", { name: "fechar" }));
    await user.click(screen.getByRole("button", { name: "Abrir arquivo" }));
    await waitFor(() => expect(open).toHaveBeenCalled());
    open.mockRestore();
  });

  it("cartão do atendimento: título em negrito, data por extenso e texto com 'Mostrar mais' que abre no lugar", async () => {
    const user = userEvent.setup();
    show();
    const titles = await screen.findAllByText(/^Consulta em \d{2}\/\d{2}\/\d{4}$/);
    expect(titles[0]).toHaveClass("font-bold");
    expect(screen.getAllByText(/ de .* de 20\d\d · \d{2}:\d{2} · Profissional Fictício/).length).toBeGreaterThan(0);
    const text = screen.getByText(/Campo 1: valor/);
    expect(text).toHaveClass("line-clamp-[8]");
    await user.click(screen.getByRole("button", { name: "Mostrar mais" }));
    expect(screen.getByText(/Campo 1: valor/)).not.toHaveClass("line-clamp-[8]");
    await user.click(screen.getByRole("button", { name: "Mostrar menos" }));
    expect(screen.getByText(/Campo 1: valor/)).toHaveClass("line-clamp-[8]");
  });

  it("filtro de diagnóstico mostra só atendimentos com aquele diagnóstico", async () => {
    const user = userEvent.setup();
    show();
    await screen.findByText("Laudo enviado");
    await user.click(screen.getByLabelText("Diagnóstico"));
    await user.click(await screen.findByRole("option", { name: "Hipotireoidismo" }));
    expect(screen.queryByText("Laudo enviado")).toBeNull();
    expect(screen.getAllByText(/^Consulta em/)).toHaveLength(1);
    expect(screen.getByRole("button", { name: "Imprimir atendimentos (1)" })).toBeEnabled();
  });

  it("carregar mais: 30 por vez", async () => {
    const user = userEvent.setup();
    api.result.items = sortHistory(Array.from({ length: 35 }, (_, i) => doc(`n${i}`, new Date(Date.now() - i * 3_600_000).toISOString())));
    show();
    await screen.findByText("Receita n0");
    const list = screen.getByRole("list", { name: "Histórico do paciente" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(30);
    await user.click(screen.getByRole("button", { name: /Carregar mais \(5 restantes\)/ }));
    expect(within(list).getAllByRole("listitem")).toHaveLength(35);
    expect(screen.queryByRole("button", { name: /Carregar mais/ })).toBeNull();
  });

  it("Imprimir atendimentos manda só os finalizados do filtro para o PDF", async () => {
    const user = userEvent.setup();
    show();
    await user.click(await screen.findByRole("button", { name: "Imprimir atendimentos (2)" }));
    await waitFor(() => expect(print.download).toHaveBeenCalledTimes(1));
    expect(print.forPrint).toHaveBeenCalledWith(expect.arrayContaining(["e1", "e2"]));
    expect(print.forPrint.mock.calls[0][0]).toHaveLength(2);
    const data = (print.download.mock.calls[0] as unknown as [{ patientName: string; clinicName: string; periodText: string; entries: unknown[] }])[0];
    expect(data).toMatchObject({ patientName: "Paciente Fictício", clinicName: "Clínica Fictícia", periodText: "Todo o período" });
    expect(data.entries).toHaveLength(2);
  });

  it("fonte que falhou aparece como aviso e o resto continua na tela", async () => {
    api.result.failed = ["pedidos de exame"];
    show();
    expect(await screen.findByText(/Não foi possível carregar: pedidos de exame/)).toBeInTheDocument();
    expect(screen.getByText("Receita r1")).toBeInTheDocument();
  });

  it("sem nada: estado vazio em português; erro geral: botão de tentar de novo", async () => {
    api.result = { items: [], failed: [], truncated: [] };
    const { unmount } = show();
    expect(await screen.findByText("Sem histórico ainda")).toBeInTheDocument();
    unmount();
    api.reject = true;
    show();
    expect(await screen.findByRole("button", { name: /tentar/i })).toBeInTheDocument();
  });

  it("aviso quando uma fonte bateu no limite", async () => {
    api.result.truncated = ["pesos"];
    show();
    expect(await screen.findByText(/registros mais recentes de: pesos/)).toBeInTheDocument();
  });
});
