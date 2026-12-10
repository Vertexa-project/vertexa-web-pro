import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { DocAccess } from "@/lib/api/clinicalDocs";
import type { PdocTemplateRow } from "@/lib/api/patientDocs";
import type { PdocContext } from "@/lib/domain/patientDocs";

const h = vi.hoisted(() => ({
  access: {} as import("@/lib/api/clinicalDocs").DocAccess,
  templates: [] as unknown[],
  ctx: {} as unknown,
  issue: vi.fn(), getDocument: vi.fn(), download: vi.fn(), print: vi.fn(), refresh: vi.fn(async () => undefined),
}));
vi.mock("@/hooks/useClinicalDocs", () => ({ useDocContext: () => ({ clinicId: "c1", access: h.access, isLoading: false }), useDocMutations: () => ({ refresh: h.refresh }) }));
vi.mock("@/hooks/usePatientDocs", () => ({
  usePdocTemplates: () => ({ data: h.templates, isLoading: false, isError: false }),
  usePdocContext: () => ({ data: h.ctx, isLoading: false, isError: false, error: null }),
}));
vi.mock("@/lib/api/patientDocs", async (orig) => ({ ...(await orig<typeof import("@/lib/api/patientDocs")>()), issuePdoc: h.issue }));
vi.mock("@/lib/api/clinicalDocs", async (orig) => ({ ...(await orig<typeof import("@/lib/api/clinicalDocs")>()), getDocument: h.getDocument }));
vi.mock("@/lib/pdf/generateClinicalDocumentPdf", () => ({ downloadClinicalDocumentPdf: h.download, printClinicalDocumentPdf: h.print }));

import { PatientDocumentButton } from "./PatientDocumentButton";

const A = (o: Partial<DocAccess>): DocAccess => ({ kind: "none", can_emit: false, can_list: false, can_content: false, can_resend: false, registry_missing: false, provider: "demo", provider_ready: true, is_demo: true, ...o });
const CLINICAL = A({ kind: "clinical", can_emit: true, can_list: true, can_content: true, can_resend: true });
const tpl = (id: string, title: string, body: string): PdocTemplateRow => ({ id, origin: "plataforma", scope: "institutional", title, body, version: 1, archived_at: null, owner_name: null, can_edit: false, used_count: 0, updated_at: "2026-12-01T10:00:00Z" });
const CTX: PdocContext = {
  patient: { id: "p1", name: "Maria Fictícia", birth_date: "1990-05-17" },
  professional: { id: "pr1", name: "Dra. Fictícia", registry_number: "CRM-SP 123456", specialty: null, address: "Rua Fictícia, 100", phone: null },
  clinic_name: "Clínica Fictícia", default_place: "Clínica Fictícia — Rua Fictícia, 100",
  event: { source: "agenda", start: "2026-12-03T12:15:00Z", end: "2026-12-03T13:00:00Z", agenda_appointment_id: "ap1" },
  recent_appointments: [{ id: "ap1", title: "Consulta", start: "2026-12-03T12:15:00Z", end: "2026-12-03T13:00:00Z" }, { id: "ap0", title: "Retorno", start: "2026-11-20T17:00:00Z", end: "2026-11-20T17:30:00Z" }],
  can_emit: true,
};
const BODY = "Declaro que {{paciente_nome}}, CPF {{paciente_cpf}}, esteve em consulta no dia {{consulta_data}}, das {{consulta_inicio}} às {{consulta_fim}}, em {{local}}.";

function open() {
  render(<MemoryRouter><PatientDocumentButton patientId="p1" patientName="Maria Fictícia" encounterId="e1" /></MemoryRouter>);
  fireEvent.click(screen.getByRole("button", { name: /Documento ao paciente/ }));
}
const text = () => (screen.getByLabelText("Texto do documento") as HTMLTextAreaElement).value;

beforeEach(() => {
  h.access = CLINICAL; h.ctx = CTX;
  h.templates = [tpl("t1", "Declaração de comparecimento", BODY)];
  for (const f of [h.issue, h.getDocument, h.download, h.print]) f.mockReset();
  h.issue.mockResolvedValue({ document_id: "d1", already: false });
  h.getDocument.mockResolvedValue({ id: "d1", doc_type: "declaracao" });
});

describe("botão «Documento ao paciente»", () => {
  it("Recepção, Financeiro e Estoque não veem o botão", () => {
    for (const kind of ["front", "none"] as const) {
      h.access = A({ kind, can_list: true });
      const { container, unmount } = render(<MemoryRouter><PatientDocumentButton patientId="p1" /></MemoryRouter>);
      expect(container.querySelector("button")).toBeNull();
      unmount();
    }
  });
  it("sem registro profissional o botão fica desabilitado e diz por quê", () => {
    h.access = A({ kind: "clinical", can_list: true, can_content: true, registry_missing: true });
    render(<MemoryRouter><PatientDocumentButton patientId="p1" /></MemoryRouter>);
    const b = screen.getByRole("button", { name: /Documento ao paciente/ });
    expect(b).toBeDisabled();
    expect(b).toHaveAttribute("title", expect.stringMatching(/Cadastre seu registro/));
  });
});

describe("emitir a declaração de comparecimento", () => {
  it("escolhe o modelo, o texto já vem preenchido com a consulta (horário de Brasília); falta só o CPF", () => {
    open();
    fireEvent.click(screen.getByRole("button", { name: /Declaração de comparecimento/ }));
    expect(text()).toBe("Declaro que Maria Fictícia, CPF {{paciente_cpf}}, esteve em consulta no dia 03/12/2026, das 09:15 às 10:00, em Clínica Fictícia — Rua Fictícia, 100.");
    expect((screen.getByLabelText("Dia da consulta") as HTMLInputElement).value).toBe("2026-12-03");
    expect(screen.getByText(/Falta preencher: CPF do paciente/)).toBeInTheDocument();
  });

  it("não emite com campo pendente; digitar o CPF completa o texto; emite com os dados certos e oferece baixar e imprimir", async () => {
    open();
    fireEvent.click(screen.getByRole("button", { name: /Declaração de comparecimento/ }));
    fireEvent.click(screen.getByRole("button", { name: "Emitir documento" }));
    expect(await screen.findByText(/Falta preencher: CPF do paciente\. Preencha acima/)).toBeInTheDocument();
    expect(h.issue).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("CPF do paciente"), { target: { value: "52998224725" } });
    expect(text()).toContain("CPF 529.982.247-25");
    fireEvent.click(screen.getByRole("button", { name: "Emitir documento" }));
    await waitFor(() => expect(h.issue).toHaveBeenCalledTimes(1));
    const a = h.issue.mock.calls[0][0];
    expect(a).toMatchObject({
      patientId: "p1", templateId: "t1", title: "Declaração de comparecimento", eventStart: "2026-12-03T12:15:00.000Z", eventEnd: "2026-12-03T13:00:00.000Z", agendaAppointmentId: "ap1", cpf: "52998224725",
    });
    expect(a.content).toContain("das 09:15 às 10:00");
    expect(a.requestId).toMatch(/^[0-9a-f-]{36}$/);
    expect(await screen.findByRole("status")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Baixar PDF" }));
    await waitFor(() => expect(h.download).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole("button", { name: "Imprimir" }));
    await waitFor(() => expect(h.print).toHaveBeenCalledTimes(1));
  });

  it("trocar a consulta muda o dia e as horas do texto; texto editado à mão não é sobrescrito até pedir", async () => {
    open();
    fireEvent.click(screen.getByRole("button", { name: /Declaração de comparecimento/ }));
    fireEvent.change(screen.getByLabelText("Consulta"), { target: { value: "ap0" } });
    expect(text()).toContain("no dia 20/11/2026, das 14:00 às 14:30");
    fireEvent.change(screen.getByLabelText("Texto do documento"), { target: { value: "Texto ajustado pela Dra." } });
    fireEvent.change(screen.getByLabelText("Local"), { target: { value: "Outro lugar" } });
    expect(text()).toBe("Texto ajustado pela Dra.");
    fireEvent.click(screen.getByRole("button", { name: "Refazer o texto a partir do modelo" }));
    expect(text()).toContain("em Outro lugar");
  });

  it("o local vem do local da consulta; trocar a consulta troca o local (D192)", () => {
    h.ctx = {
      ...CTX,
      event: { ...CTX.event!, place: "Edifício Fictício — Av. Fictícia, 300, Manaus" },
      recent_appointments: [
        { ...CTX.recent_appointments[0], place: "Edifício Fictício — Av. Fictícia, 300, Manaus" },
        { ...CTX.recent_appointments[1], place: "Teleconsulta" },
      ],
    };
    open();
    fireEvent.click(screen.getByRole("button", { name: /Declaração de comparecimento/ }));
    expect((screen.getByLabelText("Local") as HTMLInputElement).value).toBe("Edifício Fictício — Av. Fictícia, 300, Manaus");
    expect(text()).toContain("em Edifício Fictício — Av. Fictícia, 300, Manaus.");
    fireEvent.change(screen.getByLabelText("Consulta"), { target: { value: "ap0" } });
    expect(text()).toContain("em Teleconsulta.");
  });

  it("horário informado à mão vai para o servidor sem consulta da agenda", async () => {
    h.ctx = { ...CTX, event: null };
    open();
    fireEvent.click(screen.getByRole("button", { name: /Declaração de comparecimento/ }));
    expect((screen.getByLabelText("Consulta") as HTMLSelectElement).value).toBe("manual");
    fireEvent.change(screen.getByLabelText("Dia da consulta"), { target: { value: "2026-12-04" } });
    fireEvent.change(screen.getByLabelText("Das"), { target: { value: "15:00" } });
    fireEvent.change(screen.getByLabelText("Às"), { target: { value: "16:00" } });
    fireEvent.change(screen.getByLabelText("CPF do paciente"), { target: { value: "52998224725" } });
    fireEvent.click(screen.getByRole("button", { name: "Emitir documento" }));
    await waitFor(() => expect(h.issue).toHaveBeenCalled());
    expect(h.issue.mock.calls[0][0]).toMatchObject({ eventStart: "2026-12-04T18:00:00.000Z", eventEnd: "2026-12-04T19:00:00.000Z", agendaAppointmentId: null });
  });

  it("erro do banco aparece em português e não fecha o formulário", async () => {
    h.issue.mockRejectedValueOnce({ message: "REGISTRY_REQUIRED", code: "42501" });
    open();
    fireEvent.click(screen.getByRole("button", { name: /Declaração de comparecimento/ }));
    fireEvent.change(screen.getByLabelText("CPF do paciente"), { target: { value: "52998224725" } });
    fireEvent.click(screen.getByRole("button", { name: "Emitir documento" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/Cadastre seu registro/);
    expect(screen.getByLabelText("Texto do documento")).toBeInTheDocument();
  });

  it("sem registro cadastrado avisa dentro do formulário com o link para cadastrar", () => {
    h.ctx = { ...CTX, professional: { ...CTX.professional!, registry_number: null } };
    open();
    fireEvent.click(screen.getByRole("button", { name: /Declaração de comparecimento/ }));
    expect(screen.getByRole("link", { name: "Cadastre aqui" })).toHaveAttribute("href", "/configuracoes/modelos-documento");
  });

  it("sem nenhum modelo, orienta onde criar", () => {
    h.templates = [];
    open();
    expect(screen.getByText(/Nenhum modelo disponível/)).toBeInTheDocument();
  });
});
