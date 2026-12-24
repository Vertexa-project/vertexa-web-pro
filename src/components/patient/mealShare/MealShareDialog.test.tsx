import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { SAMPLE_FOODS } from "@/lib/domain/mealShare/fixtures";
import { sourceKey } from "@/lib/domain/mealShare/draftBase";
import type { GuidanceModel } from "@/lib/domain/mealShare/types";
import type { NutritionPlanFull, PatientDetail } from "@/types/db";

const h = vi.hoisted(() => ({
  foods: [] as unknown[],
  models: [] as unknown[],
  saveDraft: vi.fn().mockResolvedValue(undefined),
  markExported: vi.fn().mockResolvedValue(undefined),
  saveModel: vi.fn().mockResolvedValue(undefined),
  build: vi.fn(),
  download: vi.fn(),
  share: vi.fn(),
  draft: null as unknown,
  optionItems: {} as Record<string, unknown>,
  fresh: vi.fn(),
}));
h.foods = SAMPLE_FOODS;
h.models = [{ id: "mod1", name: "Gestação", is_seed: true, orientations: [{ emoji: "💧", titulo: "Água", texto: "Beba [X] L por dia." }, { emoji: "📞", titulo: "Quando falar com a equipe", texto: "Fome persistente." }] } satisfies GuidanceModel];

vi.mock("@/hooks/useMealShare", () => ({
  useFoodCatalog: () => ({ data: h.foods, isSuccess: true, isError: false }),
  useMealShareDraft: () => ({ data: h.draft, isSuccess: true, isError: false }),
  useMealOptionItems: () => ({ data: h.optionItems, isSuccess: true, isError: false }),
  useGuidanceModels: () => ({ data: h.models }),
  useSaveMealShareDraft: () => ({ mutateAsync: h.saveDraft, isPending: false }),
  useMarkMealShareExported: () => ({ mutateAsync: h.markExported }),
  useSaveGuidanceModel: () => ({ mutateAsync: h.saveModel, isPending: false }),
  useDeleteGuidanceModel: () => ({ mutate: vi.fn() }),
  useCreateLabelFood: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));
vi.mock("@/lib/api/plans", () => ({ getNutritionPlan: () => h.fresh() }));
vi.mock("@/hooks/useCurrentProfessional", () => ({ useCurrentProfessional: () => ({ data: { id: "pr1", clinicId: "c1" } }), useCurrentProfessionalName: () => ({ data: "Dra. Teste" }) }));
vi.mock("@/hooks/usePatientDocs", () => ({ usePdocProfile: () => ({ data: { registry_number: "CRN 123" } }) }));
vi.mock("@/lib/pdf/generatePlanPdf", () => ({ loadContext: async () => ({ clinicName: "Clínica Teste", brand: { logoUri: null, color: null } }) }));
vi.mock("@/lib/pdf/mealShare/generateMealSharePdf", () => ({ buildMealSharePdf: (i: unknown) => h.build(i) }));
vi.mock("@/lib/mealShare/shareFile", async (orig) => ({ ...(await orig<typeof import("@/lib/mealShare/shareFile")>()), downloadPdf: (...a: unknown[]) => h.download(...a), shareOnWhatsapp: (...a: unknown[]) => h.share(...a) }));

import { MealShareDialog } from "./MealShareDialog";

const patient = { id: "p1", profile: { full_name: "Ana Souza" }, professionals: [] } as unknown as PatientDetail;
const plan = {
  id: "np1", patient_id: "p1", title: "Plano", status: "active",
  meals: [
    { id: "m1", nutrition_plan_id: "np1", time: "07:00", name: "Café da manhã", calories: 400, order_index: 0, items: ["Opção 1", "2 ovos", "150 g de mamão", "Opção 2", "40 g de aveia em flocos", "150 g de mamão"] },
    { id: "m2", nutrition_plan_id: "np1", time: "12:00", name: "Almoço", calories: 500, order_index: 1, items: ["100 g de arroz cozido", "100 g de frango grelhado"] },
  ],
} as unknown as NutritionPlanFull;

// sem calorias salvas: o total vem dos alimentos
const semKcal = { ...plan, meals: plan.meals.map((m) => ({ ...m, calories: null })) } as NutritionPlanFull;

const renderIt = (p: NutritionPlanFull = plan, saved: NutritionPlanFull = p) => {
  h.fresh.mockReset().mockResolvedValue(saved);
  return renderItRaw(p);
};
const renderItRaw = (p: NutritionPlanFull = plan) => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MealShareDialog open onOpenChange={() => {}} patient={patient} plan={p} />
    </QueryClientProvider>,
  );
};
// rascunho salvo a partir da versão atual do plano
const atual = { chave: sourceKey(plan.meals as never, null), refeicoes: [] };
const kcal = () => screen.getByTestId("preview-kcal").textContent;

beforeEach(() => {
  h.draft = null;
  h.saveDraft.mockClear();
  h.markExported.mockClear();
  h.saveModel.mockClear();
  h.build.mockReset().mockResolvedValue(new Blob(["%PDF"], { type: "application/pdf" }));
  h.download.mockReset().mockReturnValue({ channel: "download", via: "download" });
  h.share.mockReset().mockResolvedValue({ channel: "share", via: "share" });
});

describe("editor do plano compartilhável", () => {
  it("separa o plano ativo em refeições e opções A/B, com 'Em todas' e totais calculados", async () => {
    renderIt(semKcal);
    const meals = await screen.findAllByTestId("share-meal");
    expect(meals).toHaveLength(2);
    expect(within(meals[0]).getAllByTestId("share-option")).toHaveLength(2);
    expect(within(meals[0]).getByText("OPÇÃO A")).toBeInTheDocument();
    expect(within(meals[0]).getByText("OPÇÃO B")).toBeInTheDocument();
    expect(screen.getByTestId("share-import-summary")).toHaveTextContent("ligados à base");
    // mamão (repetido nas duas opções) foi para "Em todas": 146 (ovos) + 60 (mamão) + 128 (arroz) + 159 (frango)
    expect(kcal()).toBe(Math.round(146 + 60 + 128 + 159).toLocaleString("pt-BR"));
  });

  it("recalcula ao vivo ao mudar a quantidade", async () => {
    renderIt(semKcal);
    const meals = await screen.findAllByTestId("share-meal");
    const before = kcal();
    const qty = within(meals[1]).getAllByLabelText("Quantidade")[0];
    fireEvent.change(qty, { target: { value: "200" } });
    expect(kcal()).not.toBe(before);
    expect(within(meals[1]).getAllByTestId("share-item-calc")[0]).toHaveTextContent("256 kcal");
  });

  it("checagens: faixa de kcal e alimento sem medida caseira; exportar continua possível", async () => {
    renderIt();
    await screen.findAllByTestId("share-meal");
    fireEvent.change(screen.getByLabelText("Faixa de kcal: de"), { target: { value: "1500" } });
    fireEvent.change(screen.getByLabelText("Faixa de kcal: até"), { target: { value: "1600" } });
    const panel = screen.getByTestId("share-checks");
    expect(panel).toHaveTextContent("abaixo da faixa");
    // alimentos em g/ml com quantidade clara: só uma dica agrupada, não aviso grave
    expect(panel).not.toHaveTextContent("sem medida caseira");
    expect(screen.getByTestId("share-tips")).toHaveTextContent(/\d+ alimentos sem medida caseira/);
    expect(screen.getByRole("button", { name: /Exportar PDF/ })).toBeEnabled();
  });

  it("placeholder da medida caseira é neutro e de dica (cinza claro), nunca um valor", async () => {
    renderIt();
    const meals = await screen.findAllByTestId("share-meal");
    const field = within(meals[1]).getAllByLabelText("Medida caseira")[0] as HTMLInputElement;
    expect(field.placeholder).toBe("ex.: 1 unidade média");
    expect(field.placeholder).not.toMatch(/colher/);
    expect(field.className).toMatch(/placeholder:text-muted-foreground\/50/);
  });

  it("card de orientação vazio não impede salvar nem exportar: é descartado", async () => {
    renderIt();
    await screen.findAllByTestId("share-meal");
    fireEvent.click(screen.getByText("Adicionar orientação"));
    expect(screen.getAllByTestId("share-guidance")).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: /Salvar rascunho/ }));
    await waitFor(() => expect(h.saveDraft).toHaveBeenCalled());
    expect(h.saveDraft.mock.calls[0][0].orientacoes).toEqual([]);
    expect(await screen.findByText("Rascunho salvo.")).toBeInTheDocument();
    fireEvent.click(screen.getByText("Adicionar orientação"));
    fireEvent.click(screen.getByRole("button", { name: /Exportar PDF/ }));
    await waitFor(() => expect(h.download).toHaveBeenCalled());
    expect(h.build.mock.calls[0][0].plan.orientacoes).toEqual([]);
  });

  it("orientação com texto e sem título: não salva e diz o motivo legível", async () => {
    renderIt();
    await screen.findAllByTestId("share-meal");
    fireEvent.click(screen.getByText("Adicionar orientação"));
    fireEvent.change(screen.getByLabelText("Texto da orientação"), { target: { value: "Beba água" } });
    h.saveDraft.mockClear();
    fireEvent.click(screen.getByRole("button", { name: /Salvar rascunho/ }));
    expect(await screen.findByText("Preencha o título da orientação 1.")).toBeInTheDocument();
    expect(h.saveDraft).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /Exportar PDF/ }));
    await screen.findAllByText("Preencha o título da orientação 1.");
    expect(h.build).not.toHaveBeenCalled();
  });

  it("orientações: adicionar, reordenar, ligar a uma refeição, aplicar modelo e salvar como modelo", async () => {
    renderIt();
    await screen.findAllByTestId("share-meal");
    fireEvent.click(screen.getByText("Adicionar orientação"));
    fireEvent.change(screen.getByLabelText("Título da orientação"), { target: { value: "Vai treinar cedo?" } });
    fireEvent.change(screen.getByLabelText("Onde a orientação aparece"), { target: { value: screen.getAllByTestId("share-meal").length ? (within(screen.getByLabelText("Onde a orientação aparece")).getAllByRole("option")[1] as HTMLOptionElement).value : "" } });
    expect((screen.getByLabelText("Onde a orientação aparece") as HTMLSelectElement).selectedOptions[0].textContent).toBe("Café da manhã");

    fireEvent.change(screen.getByLabelText("Modelo de orientações"), { target: { value: "mod1" } });
    fireEvent.click(screen.getByText("Aplicar"));
    const cards = screen.getAllByTestId("share-guidance");
    expect(cards).toHaveLength(3);
    expect(screen.getByTestId("share-placeholders")).toHaveTextContent("Água");

    // sobe a última orientação
    fireEvent.click(within(cards[2]).getByRole("button", { name: /Subir/ }));
    const titles = screen.getAllByLabelText("Título da orientação").map((i) => (i as HTMLInputElement).value);
    expect(titles).toEqual(["Vai treinar cedo?", "Quando falar com a equipe", "Água"]);

    // apagar
    fireEvent.click(within(screen.getAllByTestId("share-guidance")[0]).getByRole("button", { name: /Apagar/ }));
    expect(screen.getAllByTestId("share-guidance")).toHaveLength(2);

    fireEvent.change(screen.getByLabelText("Nome do modelo"), { target: { value: "Hipertrofia" } });
    fireEvent.click(screen.getByText("Salvar como modelo"));
    await waitFor(() => expect(h.saveModel).toHaveBeenCalled());
    expect(h.saveModel.mock.calls[0][0].name).toBe("Hipertrofia");
    expect(h.saveModel.mock.calls[0][0].orientations).toHaveLength(2);
  });

  it("no celular há abas Editar e Prévia", async () => {
    renderIt();
    await screen.findAllByTestId("share-meal");
    const editor = screen.getByTestId("share-editor");
    const preview = screen.getByTestId("share-preview-col");
    expect(editor.className).toMatch(/\bblock\b/);
    expect(preview.className).toMatch(/\bhidden\b/);
    fireEvent.click(screen.getByRole("tab", { name: "Prévia" }));
    expect(preview.className).toMatch(/\bblock\b/);
    expect(editor.className).toMatch(/\bhidden\b/);
  });

  it("salva o rascunho", async () => {
    renderIt();
    await screen.findAllByTestId("share-meal");
    fireEvent.click(screen.getByRole("button", { name: /Salvar rascunho/ }));
    await waitFor(() => expect(h.saveDraft).toHaveBeenCalled());
    expect(h.saveDraft.mock.calls[0][0].paciente_nome).toBe("Ana Souza");
    expect(h.saveDraft.mock.calls[0][0].rodape).toEqual({ profissional_nome: "Dra. Teste", registro: "CRN 123" });
    expect(await screen.findByText("Rascunho salvo.")).toBeInTheDocument();
  });

  it("exportar PDF gera, baixa e registra a exportação", async () => {
    renderIt();
    await screen.findAllByTestId("share-meal");
    fireEvent.click(screen.getByRole("button", { name: /Exportar PDF/ }));
    await waitFor(() => expect(h.download).toHaveBeenCalled());
    expect(h.build.mock.calls[0][0].plan.paciente_nome).toBe("Ana Souza");
    expect(h.download.mock.calls[0][1]).toBe("plano-alimentar-ana-souza.pdf");
    await waitFor(() => expect(h.markExported).toHaveBeenCalledWith("download"));
    expect(h.saveDraft).toHaveBeenCalled();
  });

  it("compartilhar no WhatsApp usa o telefone digitado e registra o canal", async () => {
    h.share.mockResolvedValue({ channel: "whatsapp", via: "whatsapp" });
    renderIt();
    await screen.findAllByTestId("share-meal");
    fireEvent.change(screen.getByLabelText("WhatsApp do paciente"), { target: { value: "(98) 99999-0000" } });
    fireEvent.click(screen.getByRole("button", { name: /Compartilhar no WhatsApp/ }));
    await waitFor(() => expect(h.share).toHaveBeenCalled());
    expect(h.share.mock.calls[0][2]).toEqual({ patientName: "Ana Souza", phone: "(98) 99999-0000" });
    await waitFor(() => expect(h.markExported).toHaveBeenCalledWith("whatsapp"));
  });

  it("cancelar a folha de compartilhar não registra exportação", async () => {
    h.share.mockResolvedValue({ cancelled: true });
    renderIt();
    await screen.findAllByTestId("share-meal");
    fireEvent.click(screen.getByRole("button", { name: /Compartilhar no WhatsApp/ }));
    await waitFor(() => expect(h.share).toHaveBeenCalled());
    await screen.findByText("Compartilhamento cancelado.");
    expect(h.markExported).not.toHaveBeenCalled();
  });

  it("usa o rascunho salvo em vez de separar de novo", async () => {
    h.draft = { id: "d1", updated_at: "", exported_at: null, data: { versao: 1, base: atual, paciente_nome: "Outro Nome", saudacao: "Oi", faixa_kcal_min: null, faixa_kcal_max: null, refeicoes: [], orientacoes: [], rodape: { profissional_nome: "X", registro: "Y" } } };
    renderIt();
    expect(await screen.findByDisplayValue("Outro Nome")).toBeInTheDocument();
    expect(screen.queryByTestId("share-import-summary")).toBeNull();
    expect(screen.queryAllByTestId("share-meal")).toHaveLength(0);
  });

  it("ao abrir sem editar não mostra 'Alterações não salvas'; ao editar mostra, e salvar limpa", async () => {
    renderIt();
    await screen.findAllByTestId("share-meal");
    expect(screen.queryByText("Alterações não salvas.")).toBeNull();
    fireEvent.change(screen.getByLabelText("Saudação"), { target: { value: "Olá!" } });
    expect(screen.getByText("Alterações não salvas.")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Saudação"), { target: { value: "Seu plano, Ana 👋" } });
    expect(screen.queryByText("Alterações não salvas.")).toBeNull();
    fireEvent.change(screen.getByLabelText("Saudação"), { target: { value: "Olá!" } });
    fireEvent.click(screen.getByRole("button", { name: /Salvar rascunho/ }));
    await screen.findByText("Rascunho salvo.");
  });

  it("rascunho salvo com rodapé vazio: completar o rodapé não conta como alteração", async () => {
    h.draft = { id: "d1", updated_at: "", exported_at: null, data: { versao: 1, base: atual, paciente_nome: "Ana", saudacao: "Oi", faixa_kcal_min: null, faixa_kcal_max: null, refeicoes: [], orientacoes: [], rodape: { profissional_nome: "", registro: "" } } };
    renderIt();
    expect(await screen.findByDisplayValue("Ana")).toBeInTheDocument();
    expect(await screen.findByDisplayValue("Dra. Teste")).toBeInTheDocument();
    expect(screen.queryByText("Alterações não salvas.")).toBeNull();
  });

  it("exportar PDF com o rascunho falhando: avisa e o download acontece", async () => {
    h.saveDraft.mockRejectedValueOnce(new Error("403"));
    renderIt();
    await screen.findAllByTestId("share-meal");
    fireEvent.click(screen.getByRole("button", { name: /Exportar PDF/ }));
    await waitFor(() => expect(h.download).toHaveBeenCalled());
    expect(await screen.findByText(/PDF gerado, mas o rascunho não foi salvo/)).toBeInTheDocument();
    expect(h.markExported).not.toHaveBeenCalled();
  });

  it("card de orientação novo usa o 💡 do conjunto e o PDF recebe o emoji", async () => {
    renderIt();
    await screen.findAllByTestId("share-meal");
    fireEvent.click(screen.getByText("Adicionar orientação"));
    fireEvent.change(screen.getByLabelText("Título da orientação"), { target: { value: "Dica" } });
    fireEvent.click(screen.getByRole("button", { name: /Exportar PDF/ }));
    await waitFor(() => expect(h.build).toHaveBeenCalled());
    expect(h.build.mock.calls[0][0].plan.orientacoes[0].emoji).toBe("💡");
  });

  it("itens do plano com a quantidade no nome chegam com quantidade e unidade preenchidas", async () => {
    const p2 = { ...plan, meals: [{ id: "m9", nutrition_plan_id: "np1", time: "07:00", name: "Café da manhã", calories: null, order_index: 0, items: ["Leite integral 200 mL", "Banana 65 g"] }] } as unknown as NutritionPlanFull;
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    h.fresh.mockReset().mockResolvedValue(p2);
    render(
      <QueryClientProvider client={qc}>
        <MealShareDialog open onOpenChange={() => {}} patient={patient} plan={p2} />
      </QueryClientProvider>,
    );
    const m = (await screen.findAllByTestId("share-meal"))[0];
    expect(within(m).getAllByLabelText("Quantidade").map((i) => (i as HTMLInputElement).value)).toEqual(["200", "65"]);
    expect(within(m).getAllByLabelText("Nome do alimento").map((i) => (i as HTMLInputElement).value)).toEqual(["Leite integral", "Banana"]);
  });
});

describe("calorias salvas no plano (Quadro #3428, D268)", () => {
  it("prévia e PDF usam o total salvo das refeições", async () => {
    renderIt();
    await screen.findAllByTestId("share-meal");
    expect(kcal()).toBe("900");
    fireEvent.click(screen.getByRole("button", { name: "Exportar PDF" }));
    await waitFor(() => expect(h.build).toHaveBeenCalled());
    expect(h.build.mock.calls[0][0].savedMeals).toMatchObject([{ name: "Café da manhã", calories: 400 }, { name: "Almoço", calories: 500 }]);
  });

  it("logo depois de salvar, monta com o plano gravado e não com o que a tela ainda tinha (D303)", async () => {
    const saved = { ...semKcal, id: "np2", meals: semKcal.meals.map((m) => (m.id === "m2" ? { ...m, items: ["200 g de arroz cozido", "100 g de frango grelhado"] } : m)) } as NutritionPlanFull;
    renderIt(semKcal, saved);
    await screen.findAllByTestId("share-meal");
    expect(kcal()).toBe(Math.round(146 + 60 + 256 + 159).toLocaleString("pt-BR"));
  });

  it("sem conseguir ler o plano atual, avisa e deixa tentar de novo, sem montar PDF velho", async () => {
    renderIt();
    h.fresh.mockReset().mockRejectedValueOnce(new Error("x")).mockResolvedValue(plan);
    cleanup();
    renderItRaw();
    expect(await screen.findByText("Não foi possível carregar o plano atual.")).toBeInTheDocument();
    fireEvent.click(screen.getByText("Tentar de novo"));
    expect(await screen.findAllByTestId("share-meal")).toHaveLength(2);
  });

  it("rascunho anterior exportado continua avisado ao reabrir, e dia e refeições usam as calorias dele (D304)", async () => {
    // plano com alimento sem dado: calorias parciais
    const almoco = (g: number, kcal: number) => ({ ...plan, meals: [{ ...plan.meals[1], calories: null, partial_calories: kcal, items: [`${g} g de arroz cozido`, "80 g de QA alimento inventado"] }] }) as unknown as NutritionPlanFull;
    renderIt(almoco(100, 128));
    await screen.findAllByTestId("share-meal");
    fireEvent.click(screen.getByRole("button", { name: /Salvar rascunho/ }));
    await waitFor(() => expect(h.saveDraft).toHaveBeenCalled());
    h.draft = { id: "d", data: h.saveDraft.mock.calls[0][0], updated_at: "2099-01-01T00:00:00Z", exported_at: null };
    cleanup();

    // mesmo plano: o rascunho abre sem aviso
    renderIt(almoco(100, 128));
    await screen.findAllByTestId("share-meal");
    expect(screen.queryByTestId("share-old-draft")).toBeNull();
    expect(screen.queryByTestId("share-outdated")).toBeNull();
    cleanup();

    // plano mudou: monta o atual, avisa, e a data nova do rascunho não engana
    for (let volta = 0; volta < 2; volta++) {
      renderIt(almoco(200, 256));
      await screen.findByTestId("share-old-draft");
      expect(kcal()).toContain("256");
      fireEvent.click(screen.getByText("Usar o rascunho anterior"));
      await waitFor(() => expect(kcal()).toContain("128"));
      expect(screen.getByTestId("share-outdated")).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Exportar PDF" }));
      await waitFor(() => expect(h.build).toHaveBeenCalled());
      h.draft = { ...(h.draft as object), data: h.saveDraft.mock.calls.at(-1)![0] };
      cleanup();
    }
  });

  it("quantidade mudada no próprio rascunho entra na refeição e no dia (D304)", async () => {
    renderIt({ ...plan, meals: [{ ...plan.meals[1], calories: null, partial_calories: 128, items: ["100 g de arroz cozido", "80 g de QA alimento inventado"] }] } as unknown as NutritionPlanFull);
    const meals = await screen.findAllByTestId("share-meal");
    fireEvent.change(within(meals[0]).getAllByLabelText("Quantidade")[0], { target: { value: "200" } });
    await waitFor(() => expect(kcal()).toContain("256"));
  });

  it("sem a opção A no PDF, vale a primeira opção mostrada, com a letra e as calorias dela; mudar a ordem leva as calorias junto (D305)", async () => {
    const m1 = { ...plan.meals[0], calories: 325, items: ["2 ovos"], options: [{ items: ["40 g de aveia em flocos"], calories: 330 }, { items: ["150 g de mamão"], calories: 310 }] };
    renderIt({ ...plan, meals: [m1, plan.meals[1]] } as unknown as NutritionPlanFull);
    const meals = await screen.findAllByTestId("share-meal");
    expect(kcal()).toBe("825");
    expect(within(meals[0]).getAllByTestId("share-option")[0]).toHaveTextContent("325 kcal pelo plano (os alimentos somam 146)");
    fireEvent.click(within(meals[0]).getAllByLabelText("Incluir no PDF")[0]);
    await waitFor(() => expect(kcal()).toBe("830"));
    expect(document.body).toHaveTextContent("kcal na opção B");
    expect(document.body).toHaveTextContent("com a primeira opção de cada refeição: 830");
    fireEvent.click(within(meals[0]).getAllByLabelText("Incluir no PDF")[0]);
    await waitFor(() => expect(kcal()).toBe("825"));
    // C sobe duas vezes e vira A
    fireEvent.click(within(meals[0]).getByRole("button", { name: "Subir opção C" }));
    fireEvent.click(within(meals[0]).getByRole("button", { name: "Subir opção B" }));
    await waitFor(() => expect(kcal()).toBe("810"));
    // renomear a refeição e mudar o horário não perde as calorias dela
    fireEvent.change(within(meals[0]).getByLabelText("Nome da refeição"), { target: { value: "Desjejum" } });
    fireEvent.change(within(meals[0]).getByLabelText("Horário"), { target: { value: "06:30" } });
    await waitFor(() => expect(kcal()).toBe("810"));
  });

  it("rascunho salvo sem a origem das opções, já com a ordem trocada: calorias seguem a opção e resistem a nome e horário (D306)", async () => {
    const m1 = { ...plan.meals[0], calories: 325, items: ["2 ovos"], options: [{ items: ["40 g de aveia em flocos"], calories: 330 }, { items: ["150 g de mamão"], calories: 310 }] };
    const p = { ...plan, meals: [m1, plan.meals[1]] } as unknown as NutritionPlanFull;
    renderIt(p);
    fireEvent.click(within((await screen.findAllByTestId("share-meal"))[0]).getByRole("button", { name: "Subir opção B" }));
    fireEvent.click(screen.getByRole("button", { name: /Salvar rascunho/ }));
    await waitFor(() => expect(h.saveDraft).toHaveBeenCalled());
    const data = JSON.parse(JSON.stringify(h.saveDraft.mock.calls[0][0], (k, v) => (k === "origem" ? undefined : v)));
    expect(JSON.stringify(data)).not.toContain("origem");
    h.draft = { id: "d", data, updated_at: "2099-01-01T00:00:00Z", exported_at: null };
    cleanup();
    renderIt(p);
    const meals = await screen.findAllByTestId("share-meal");
    expect(screen.queryByTestId("share-old-draft")).toBeNull();
    expect(kcal()).toBe("830"); // a opção de 330 está em primeiro
    fireEvent.click(within(meals[0]).getByRole("button", { name: "Subir opção B" }));
    await waitFor(() => expect(kcal()).toBe("825"));
    fireEvent.change(within(meals[0]).getByLabelText("Nome da refeição"), { target: { value: "Desjejum" } });
    fireEvent.change(within(meals[0]).getByLabelText("Horário"), { target: { value: "06:30" } });
    await waitFor(() => expect(kcal()).toBe("825"));
  });
});
