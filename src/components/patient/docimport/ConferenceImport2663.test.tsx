// Quadros #2663 e #2689 na tela de Conferência: campos novos do treino em tabela e item de dieta vazio nunca "conferido".
import { readFileSync } from "node:fs";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { readDemo } from "../../../../supabase/functions/_shared/docread/demo";
import { layoutPagesForRules, layoutPlainPages } from "../../../../supabase/functions/_shared/docread/pdfLayout";
import { initConference, type ConferenceState, type DocKind, type DocReadResult } from "@/lib/domain/docImport";
import { ConferencePanel } from "./ConferencePanel";

const FX = `${__dirname}/../../../../supabase/functions/_shared/docread/fixtures`;
const json = (n: string) => JSON.parse(readFileSync(`${FX}/${n}.json`, "utf8"));

function setup(kind: DocKind, result: DocReadResult, state?: ConferenceState) {
  const onChange = vi.fn();
  render(
    <ConferencePanel kind={kind} result={result} state={state ?? initConference(result)} onChange={onChange} today="2026-12-09" fileName="x.pdf" previewUrl={null}
      isImage={false} busy={false} error={null} confirmLabel="Confirmar" onConfirm={vi.fn()} onDiscard={vi.fn()} />,
  );
  return { onChange };
}

describe("treino em tabela (#2689)", () => {
  const lay = json("treino-c2689-hipertrofia-5-dias");
  const result = readDemo({ kind: "treino", pages: layoutPagesForRules(lay), plainPages: layoutPlainPages(lay), isImage: false, patientName: "Maria Souza", today: "2026-12-09" });
  it("mostra as 5 divisões e, no exercício, faixa de repetições, RIR, descanso em faixa e a nota técnica", () => {
    setup("treino", result);
    expect(screen.getByTestId("conf-divisoes").textContent).toContain("5 divisões no documento");
    const ex = screen.getByTestId("item-d0.e0");
    expect(within(ex).getByLabelText("Séries")).toHaveProperty("value", "4");
    expect(within(ex).getByLabelText("Repetições")).toHaveProperty("value", "6");
    expect(within(ex).getByLabelText("Repetições até")).toHaveProperty("value", "8");
    expect(within(ex).getByLabelText("RIR")).toHaveProperty("value", "1");
    expect(within(ex).getByLabelText("RIR até")).toHaveProperty("value", "2");
    expect(within(ex).getByLabelText("Descanso (s)")).toHaveProperty("value", "120");
    expect(within(ex).getByLabelText("Descanso até (s)")).toHaveProperty("value", "180");
    expect(within(ex).getByLabelText("Observação")).toHaveProperty("value", expect.stringContaining("Escápulas fixas"));
    expect(screen.queryByText(/divisão no documento.*Na semana/)).toBeNull();
  });
});

describe("dieta (#2663): quantidade vazia não pode ser conferida", () => {
  const result = readDemo({ kind: "dieta", pages: json("dieta-c2663-formato2-opcoes-linhas"), isImage: false, today: "2026-12-09" });
  it("'Água' sem quantidade: o botão 'Conferido, está certo' fica desligado até digitar", () => {
    setup("dieta", result);
    const btn = screen.getByRole("button", { name: /Conferido, está certo: Água/ });
    expect(btn).toHaveProperty("disabled", true);
    fireEvent.click(btn);
    expect(screen.getAllByText(/Água/).length).toBeGreaterThan(0);
  });
  it("kcal fica em campo próprio ('Calorias'), não no nome do item", () => {
    const tab = readDemo({ kind: "dieta", pages: json("dieta-c2663-tabela-7-dias"), isImage: false, today: "2026-12-09" });
    setup("dieta", tab);
    expect(screen.getByTestId("field-m1.kcal")).toBeTruthy();
    expect(within(screen.getByTestId("field-m1.i4")).getByLabelText("Azeite")).toHaveProperty("value", "5 g");
  });
});
