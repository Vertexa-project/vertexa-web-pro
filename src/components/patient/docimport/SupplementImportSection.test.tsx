import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { readFileSync } from "node:fs";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { readSupplementsDemo } from "../../../../supabase/functions/_shared/docread/supplements";
import type { Supplement } from "@/types/db";

const fx = (n: string): string[] => JSON.parse(readFileSync(`${__dirname}/../../../../supabase/functions/_shared/docread/fixtures/${n}.json`, "utf8"));

const h = vi.hoisted(() => ({
  disciplines: [] as string[],
  roles: [] as string[],
  isAdmin: false,
  pages: [] as string[],
  createSupplement: vi.fn(),
  updateSupplement: vi.fn(),
  registerPatientDocument: vi.fn(),
  resolveDocRead: vi.fn(),
  removeDocumentObject: vi.fn(),
  uploadPatientDocumentObject: vi.fn(),
  readSupplementsText: vi.fn(),
  readSupplementsFile: vi.fn(),
}));

vi.mock("@/hooks/useCurrentProfessional", () => ({ useCurrentProfessional: () => ({ data: { id: "pro-1", clinicId: "cli-1" }, isLoading: false }) }));
vi.mock("@/hooks/useDisciplines", async () => {
  const { derivePermissions: dp } = await import("@/lib/domain/disciplines");
  return { useDisciplinePermissions: () => ({ perms: dp(h.disciplines), disciplines: h.disciplines, isLoading: false }) };
});
vi.mock("@/hooks/useFin", () => ({
  useFinAccess: () => ({ access: { isAdmin: h.isAdmin, roles: h.roles.map((role) => ({ role, allUnits: true, unitIds: [] })), can: {} }, isLoading: false }),
}));
vi.mock("@/lib/domain/stockMoves", () => ({ todayIsoBR: () => "2026-12-09" }));
vi.mock("@/lib/api/supplements", () => ({ createSupplement: h.createSupplement, updateSupplement: h.updateSupplement }));
vi.mock("@/lib/api/documents", () => ({
  uploadPatientDocumentObject: h.uploadPatientDocumentObject,
  registerPatientDocument: h.registerPatientDocument,
  removeDocumentObject: h.removeDocumentObject,
  getDocumentSignedUrl: async () => "https://signed.example/doc.pdf",
}));
vi.mock("@/lib/api/docRead", () => ({
  readSupplementsText: h.readSupplementsText,
  readSupplementsFile: h.readSupplementsFile,
  resolveDocRead: h.resolveDocRead,
  warmDocReader: () => undefined,
  friendlyDocReadError: (c: string) => `erro:${c}`,
}));

import { SupplementImportSection } from "./SupplementImportSection";

const patient = { id: "pat-1" } as never;
const S = (id: string, name: string, o: Partial<Supplement> = {}) => ({ id, patient_id: "pat-1", name, dose: "5 g", time_label: null, order_index: 0, created_at: "", kind: "supplement", brand: null, notes: null, reminder_time: null, starts_on: null, ends_on: null, ...o }) as Supplement;
const wrap = (ui: ReactNode) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);
const answer = (pages: string[]) => ({ mode: "demo", read_id: "read-1", result: readSupplementsDemo({ pages, isImage: false, patientName: "Mariana Teste" }, "", "") });

beforeEach(() => {
  vi.clearAllMocks();
  h.disciplines = ["nutricionista"];
  h.roles = [];
  h.isAdmin = false;
  h.createSupplement.mockReset().mockResolvedValue({});
  h.updateSupplement.mockReset().mockResolvedValue({});
  h.uploadPatientDocumentObject.mockResolvedValue("pat-1/111.pdf");
  h.registerPatientDocument.mockResolvedValue({ id: "doc-1" });
  h.resolveDocRead.mockResolvedValue({ ok: true });
  h.readSupplementsText.mockImplementation(async (_p: string, text: string) => answer([text]));
  h.readSupplementsFile.mockImplementation(async () => answer(fx("suplementos-plano-guiado-mariana")));
});

async function paste(text: string) {
  fireEvent.click(screen.getByRole("button", { name: "Colar texto" }));
  fireEvent.change(screen.getByLabelText(/Cole aqui a suplementação/), { target: { value: text } });
  fireEvent.click(screen.getByRole("button", { name: "Ler texto" }));
  await screen.findByTestId("supplement-conference");
}
const keepAsWritten = () => screen.queryAllByLabelText("Manter como no documento").forEach((r) => fireEvent.click(r));
const confirmBtn = () => screen.getByRole("button", { name: "Confirmar e criar itens" });

describe("SupplementImportSection — permissões", () => {
  it("Recepção, Financeiro e Estoquista não veem nenhum botão", () => {
    for (const role of ["recepcao", "financeiro", "estoquista"]) {
      h.roles = [role];
      const { container, unmount } = wrap(<SupplementImportSection patient={patient} existing={[]} />);
      expect(container).toBeEmptyDOMElement();
      unmount();
    }
  });
  it("quem não tem a disciplina de suplementos vê os botões travados com o motivo e não abre a caixa de texto", () => {
    h.disciplines = ["educador_fisico"];
    wrap(<SupplementImportSection patient={patient} existing={[]} />);
    const paste = screen.getByRole("button", { name: "Colar texto" });
    expect(paste).toHaveAttribute("aria-disabled", "true");
    expect(screen.getAllByText("Requer a disciplina Nutricionista.").length).toBeGreaterThan(0);
    fireEvent.click(paste);
    expect(screen.queryByLabelText(/Cole aqui a suplementação/)).toBeNull();
  });
  it("nutricionista vê 'Ler suplementos de um PDF ou foto' e 'Colar texto' liberados", () => {
    wrap(<SupplementImportSection patient={patient} existing={[]} />);
    expect(screen.getByRole("button", { name: "Ler suplementos de um PDF ou foto" })).not.toHaveAttribute("aria-disabled");
    expect(screen.getByRole("button", { name: "Colar texto" })).not.toHaveAttribute("aria-disabled");
  });
});

describe("SupplementImportSection — texto colado até a lista", () => {
  const TEXT = "1. Creatina 5 g por dia, de manhã\n2. Whey protein: 30 g após o treino\nManipulado: Magnésio 300 mg + Taurina 500 mg. Tomar 1 cápsula 2x ao dia por 30 dias. Aviar 60 cápsulas.";

  it("lê, mostra a lista para conferir e NÃO grava nada antes de confirmar", async () => {
    wrap(<SupplementImportSection patient={patient} existing={[]} />);
    await paste(TEXT);
    expect(screen.getByText("Nada foi salvo ainda")).toBeInTheDocument();
    expect(h.readSupplementsText).toHaveBeenCalledWith("pat-1", TEXT);
    expect(screen.getByDisplayValue("Creatina")).toBeInTheDocument();
    expect(screen.getByDisplayValue("Whey protein")).toBeInTheDocument();
    expect(screen.getByText("Manipulado")).toBeInTheDocument();
    expect(h.createSupplement).not.toHaveBeenCalled();
    expect(confirmBtn()).toBeEnabled(); // tudo entendido: nada a conferir
  });

  it("corrige uma dose e cria os itens (com a vigência do manipulado) pelo cadastro manual", async () => {
    wrap(<SupplementImportSection patient={patient} existing={[]} />);
    await paste(TEXT);
    const creatina = screen.getByTestId("supimp-item-s0");
    fireEvent.change(within(creatina).getByLabelText("Dose"), { target: { value: "6 g" } });
    fireEvent.click(confirmBtn());
    await waitFor(() => expect(h.createSupplement).toHaveBeenCalledTimes(3));
    expect(h.createSupplement.mock.calls[0][0]).toMatchObject({ patientId: "pat-1", kind: "supplement", name: "Creatina", dose: "6 g", timeLabel: "De manhã · Diariamente", startsOn: null, endsOn: null });
    expect(h.createSupplement.mock.calls[1][0]).toMatchObject({ name: "Whey protein", dose: "30 g", timeLabel: "Após o treino" });
    expect(h.createSupplement.mock.calls[2][0]).toMatchObject({ name: "Manipulado: Magnésio + Taurina", dose: "1 cápsula", timeLabel: "2x ao dia", startsOn: "2026-12-09", endsOn: "2027-01-07" });
    expect(h.createSupplement.mock.calls[2][0].notes).toMatch(/^Fórmula: Magnésio 300 mg \+ Taurina 500 mg\. Aviar 60 cápsulas\./);
    expect(h.registerPatientDocument).not.toHaveBeenCalled(); // texto colado não tem arquivo
    expect(await screen.findByText(/3 criados\. Itens criados a partir do texto colado\./)).toBeInTheDocument();
    expect(h.resolveDocRead).toHaveBeenCalledWith("read-1", "confirmado", { fieldsCorrected: 1, documentId: null });
    expect(screen.queryByTestId("supplement-conference")).toBeNull();
  });

  it("linha não entendida aparece 'a conferir' com o texto original e trava o Confirmar até conferir ou tirar", async () => {
    wrap(<SupplementImportSection patient={patient} existing={[]} />);
    await paste("Creatina 5 g de manhã\nTomar com bastante água");
    const loose = screen.getByTestId("supimp-item-s1");
    expect(within(loose).getByText(/Tomar com bastante água/)).toBeInTheDocument();
    expect(within(loose).getByText("A conferir")).toBeInTheDocument();
    expect(confirmBtn()).toBeDisabled();
    expect(screen.getByText(/Confira 1 item em laranja/)).toBeInTheDocument();
    fireEvent.click(within(loose).getByLabelText(/Incluir|Linha sem nome/));
    expect(confirmBtn()).toBeEnabled();
    fireEvent.click(confirmBtn());
    await waitFor(() => expect(h.createSupplement).toHaveBeenCalledTimes(1));
    expect(h.createSupplement.mock.calls[0][0]).toMatchObject({ name: "Creatina" });
  });

  it("item a conferir que vira item de verdade: preenche o nome, marca 'Conferi' e cria", async () => {
    wrap(<SupplementImportSection patient={patient} existing={[]} />);
    await paste("Tomar 1 cápsula 2x ao dia por 60 dias");
    const it0 = screen.getByTestId("supimp-item-s0");
    expect(confirmBtn()).toBeDisabled();
    fireEvent.change(within(it0).getByLabelText("Nome"), { target: { value: "Ômega 3" } });
    fireEvent.click(within(it0).getByLabelText("Conferi este item"));
    fireEvent.click(confirmBtn());
    await waitFor(() => expect(h.createSupplement).toHaveBeenCalledTimes(1));
    expect(h.createSupplement.mock.calls[0][0]).toMatchObject({ name: "Ômega 3", dose: "1 cápsula", timeLabel: "2x ao dia", endsOn: "2027-02-06" });
  });

  it("nome já ativo na lista: avisa e, por padrão, mantém o atual; 'substituir' atualiza o item existente", async () => {
    wrap(<SupplementImportSection patient={patient} existing={[S("ex-1", "Creatina monohidratada", { dose: "5 g" })]} />);
    await paste("Creatina 6 g diariamente\nWhey 30 g");
    keepAsWritten();
    const it0 = screen.getByTestId("supimp-item-s0");
    expect(within(it0).getByText(/Já existe «Creatina monohidratada» \(5 g\) ativo na lista/)).toBeInTheDocument();
    expect(screen.getByTestId("supimp-item-s1").textContent).not.toMatch(/Já existe/);
    expect(screen.getByText(/1 item novo\./)).toBeInTheDocument();
    fireEvent.click(within(it0).getByLabelText("Substituir pelo novo (o histórico de “tomado” continua)"));
    expect(screen.getByText(/1 item novo e 1 substituição/)).toBeInTheDocument();
    keepAsWritten();
    fireEvent.click(confirmBtn());
    await waitFor(() => expect(h.updateSupplement).toHaveBeenCalledTimes(1));
    expect(h.updateSupplement.mock.calls[0][0]).toMatchObject({ id: "ex-1", name: "Creatina", dose: "6 g", timeLabel: "Diariamente" });
    expect(h.createSupplement).toHaveBeenCalledTimes(1);
    expect(h.createSupplement.mock.calls[0][0]).toMatchObject({ name: "Whey" });
    expect(await screen.findByText(/1 criado, 1 substituído/)).toBeInTheDocument();
  });

  it("descartar não cria nada e deixa só o rastro", async () => {
    wrap(<SupplementImportSection patient={patient} existing={[]} />);
    await paste(TEXT);
    fireEvent.click(screen.getByRole("button", { name: "Descartar" }));
    expect(await screen.findByText("Importação descartada. Nada foi salvo.")).toBeInTheDocument();
    expect(h.createSupplement).not.toHaveBeenCalled();
    await waitFor(() => expect(h.resolveDocRead).toHaveBeenCalledWith("read-1", "descartado"));
    expect(h.removeDocumentObject).not.toHaveBeenCalled();
  });

  it("falha no meio: avisa e, ao tentar de novo, cria só o que faltou", async () => {
    h.createSupplement.mockResolvedValueOnce({}).mockRejectedValueOnce(new Error("rede")).mockResolvedValue({});
    wrap(<SupplementImportSection patient={patient} existing={[]} />);
    await paste("Creatina 5 g\nWhey 30 g");
    keepAsWritten();
    fireEvent.click(confirmBtn());
    expect(await screen.findByText(/Alguns itens já foram criados/)).toBeInTheDocument();
    fireEvent.click(confirmBtn());
    await waitFor(() => expect(h.createSupplement).toHaveBeenCalledTimes(3));
    expect(h.createSupplement.mock.calls[2][0]).toMatchObject({ name: "Whey" });
  });

  it("texto vazio e erro da leitura mostram mensagem em português", async () => {
    h.readSupplementsText.mockRejectedValueOnce(new Error("sem_disciplina"));
    wrap(<SupplementImportSection patient={patient} existing={[]} />);
    fireEvent.click(screen.getByRole("button", { name: "Colar texto" }));
    expect(screen.getByRole("button", { name: "Ler texto" })).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/Cole aqui a suplementação/), { target: { value: "Creatina 5 g" } });
    fireEvent.click(screen.getByRole("button", { name: "Ler texto" }));
    expect(await screen.findByText("erro:sem_disciplina")).toBeInTheDocument();
  });
});

describe("SupplementImportSection — PDF do plano (seção 'Suplementação organizada')", () => {
  it("lê as cinco linhas da tabela, confere, cria e guarda o PDF em Documentos", async () => {
    wrap(<SupplementImportSection patient={patient} existing={[]} />);
    const input = screen.getByTestId("import-file-suplementos") as HTMLInputElement;
    fireEvent.change(input, { target: { files: [new File(["%PDF-1.4 x"], "plano.pdf", { type: "application/pdf" })] } });
    await screen.findByTestId("supplement-conference");
    expect(h.readSupplementsFile).toHaveBeenCalledWith("pat-1", "pat-1/111.pdf");
    expect(screen.getByText(/Leitura do arquivo plano\.pdf/)).toBeInTheDocument();
    for (const n of ["Whey protein", "Creatina monohidratada", "Vitalift", "Omegafor Plus", "Dila Pump sem cafeína"]) expect(screen.getByDisplayValue(n)).toBeInTheDocument();
    expect(screen.getByText(/título ou aviso do documento/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Abrir o documento em outra aba" })).toHaveAttribute("href", "https://signed.example/doc.pdf");
    // o documento fica ao lado da lista; a sugestão do catálogo espera resposta
    expect(screen.getByTestId("conf-documento")).toBeInTheDocument();
    expect(confirmBtn()).toBeDisabled();
    keepAsWritten();
    fireEvent.click(confirmBtn());
    await waitFor(() => expect(h.createSupplement).toHaveBeenCalledTimes(5));
    expect(h.createSupplement.mock.calls[2][0]).toMatchObject({ name: "Vitalift", brand: "Essential Nutrition", dose: "1 cápsula", timeLabel: "Junto ao almoço · Diariamente" });
    expect(h.registerPatientDocument).toHaveBeenCalledWith(expect.objectContaining({ path: "pat-1/111.pdf", kind: "report" }));
    expect(await screen.findByText(/5 criados\. Itens criados a partir do documento\. O PDF original ficou guardado em Documentos\./)).toBeInTheDocument();
  });

  it("foto/PDF sem texto no modo demonstração: aviso e nada para confirmar", async () => {
    h.readSupplementsFile.mockResolvedValueOnce({ mode: "demo", read_id: "read-1", result: readSupplementsDemo({ pages: null, isImage: true }, "A leitura de foto precisa da Vertexa IA ativa.", "") });
    wrap(<SupplementImportSection patient={patient} existing={[]} />);
    fireEvent.change(screen.getByTestId("import-file-suplementos"), { target: { files: [new File(["x"], "foto.jpg", { type: "image/jpeg" })] } });
    await screen.findByTestId("supplement-conference");
    expect(screen.getByText("A leitura de foto precisa da Vertexa IA ativa.")).toBeInTheDocument();
    expect(screen.getByText("Nenhum item foi lido.")).toBeInTheDocument();
    expect(confirmBtn()).toBeDisabled();
  });
});
