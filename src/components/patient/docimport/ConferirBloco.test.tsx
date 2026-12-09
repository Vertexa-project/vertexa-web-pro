// Quadro #2680 — "Conferir bloco" na Conferência do plano alimentar.
import { readFileSync } from "node:fs";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";

import { readDemo } from "../../../../supabase/functions/_shared/docread/demo";
import { blocksLog, blockStats, checkBlock, mealBlocks, pendingBlocks, undoBlock } from "@/lib/domain/docBlocks";
import { conferenceStatus, initConference, setFieldValue, type ConferenceState, type DocReadResult } from "@/lib/domain/docImport";
import { ConferencePanel } from "./ConferencePanel";

const FX = `${__dirname}/../../../../supabase/functions/_shared/docread/fixtures`;
const TODAY = "2026-12-09";
const read = (n: string): DocReadResult => readDemo({ kind: "dieta", pages: JSON.parse(readFileSync(`${FX}/${n}.json`, "utf8")), isImage: false, today: TODAY });
// formato 2: Café (opção 1 com "Fruta - 1 porção" = alerta), Lanche (opção 2 com "Água" sem quantidade = alerta)
const result = read("dieta-c2663-formato2-opcoes-linhas");
const NOW = "2026-12-09T20:42:00.000Z"; // 17:42 em São Paulo

function Harness({ onState }: { onState?: (s: ConferenceState) => void }) {
  const [state, setState] = useState(initConference(result));
  onState?.(state);
  return (
    <ConferencePanel kind="dieta" result={result} state={state} onChange={setState} today={TODAY} fileName="plano.pdf" previewUrl={null} isImage={false}
      reviewerName="Teste Hefesto" busy={false} error={null} confirmLabel="Salvar plano" onConfirm={vi.fn()} onDiscard={vi.fn()} />
  );
}
const counter = (id: string) => screen.getByTestId(`bloco-contador-${id}`).textContent;
const confirmBtn = () => screen.getByRole("button", { name: "Salvar plano" });

describe("Conferir bloco (regras)", () => {
  it("confere só os itens sem alerta; o item em alerta continua aberto e o bloco não fecha", () => {
    const st0 = initConference(result);
    const before = blockStats(result, st0, "m2", TODAY);
    expect(before).toMatchObject({ total: 11, done: 0, alerts: 1, checked: false }); // lanche: 3 + 4 + 4 itens; "Água" sem quantidade
    const st1 = checkBlock(result, st0, "m2", "Teste Hefesto", NOW, TODAY);
    const after = blockStats(result, st1, "m2", TODAY);
    expect(after).toMatchObject({ total: 11, done: 10, alerts: 1, checked: false });
    expect(st1.reviewed!["m2o2.i3"]).toBeUndefined(); // o alerta ficou fora do lote
    expect(st1.reviewed!["m2.i0"]).toBe(true);
    expect(conferenceStatus("dieta", result, st1, TODAY).canConfirm).toBe(false);
  });
  it("resolvido o alerta, o bloco fecha; Desfazer reabre; editar um valor reabre", () => {
    let st = checkBlock(result, initConference(result), "m2", "Teste Hefesto", NOW, TODAY);
    st = setFieldValue(result, st, "m2o2.i3", "200 ml");
    st = { ...st, checked: { ...st.checked, "m2o2.i3": true } };
    expect(blockStats(result, st, "m2", TODAY)).toMatchObject({ done: 11, alerts: 0, checked: true });
    expect(undoBlock(result, st, "m2").blocks).toEqual({});
    expect(blockStats(result, undoBlock(result, st, "m2"), "m2", TODAY).checked).toBe(false);
    const edited = setFieldValue(result, st, "m2.i0", "3 fatias");
    expect(blockStats(result, edited, "m2", TODAY).checked).toBe(false);
  });
  it("Salvar plano só libera com todos os blocos conferidos; o log sai sem valores", () => {
    let st = initConference(result);
    for (const f of result.fields.filter((x) => x.uncertain)) st = { ...st, values: { ...st.values, [f.key]: st.values[f.key] || "100 g" }, checked: { ...st.checked, [f.key]: true } };
    expect(conferenceStatus("dieta", result, st, TODAY)).toMatchObject({ pending: [], canConfirm: false, pendingBlocks: ["m0", "m1", "m2", "m3"] });
    for (const m of mealBlocks(result)) st = checkBlock(result, st, m.id, "Teste Hefesto", NOW, TODAY);
    expect(pendingBlocks(result, st, TODAY)).toEqual([]);
    expect(conferenceStatus("dieta", result, st, TODAY).canConfirm).toBe(true);
    const log = blocksLog(result, st, TODAY);
    expect(log.map((l) => l.block)).toEqual(["Café da manhã", "Almoço", "Lanche da tarde", "Jantar"]);
    expect(log.every((l) => l.at === NOW && l.checked === l.total)).toBe(true);
    expect(JSON.stringify(log)).not.toMatch(/Ovos|Arroz|100 g/); // nenhum valor lido no log
  });
});

describe("Conferir bloco (tela)", () => {
  it("botão ao lado do título, contador, item em alerta fica aberto e Salvar plano segue bloqueado", () => {
    render(<Harness />);
    expect(counter("m2")).toBe("0 de 11 conferidos");
    fireEvent.click(screen.getByRole("button", { name: "Conferir bloco: Lanche da tarde" }));
    expect(counter("m2")).toBe("10 de 11 conferidos");
    const alert = screen.getByTestId("bloco-alertas-m2");
    expect(alert.textContent).toMatch(/1 item em alerta ficou aberto/);
    expect(screen.getByTestId("field-m2o2.i3")).toHaveAttribute("data-uncertain", "true"); // "Água" segue aberta
    expect(screen.queryByTestId("bloco-log-m2")).toBeNull();
    expect(confirmBtn()).toBeDisabled();
  });
  it("bloco fechado: verde, recolhido, com 'Conferido por … às 17:42' e Desfazer", () => {
    render(<Harness />);
    const jantar = screen.getByRole("region", { name: /^Jantar/ });
    fireEvent.click(screen.getByRole("button", { name: "Conferir bloco: Jantar" }));
    expect(jantar).toHaveAttribute("data-bloco", "conferido");
    expect(jantar.className).toMatch(/border-success/);
    expect(within(jantar).getByTestId("bloco-log-m3").textContent).toMatch(/^Conferido por Teste Hefesto às \d{2}:\d{2}$/);
    expect(within(jantar).queryByTestId("field-m3.i0")).toBeNull(); // recolhido
    expect(counter("m3")).toBe("12 de 12 conferidos");
    fireEvent.click(screen.getByRole("button", { name: "Desfazer a conferência: Jantar" }));
    expect(jantar).toHaveAttribute("data-bloco", "aberto");
    expect(within(jantar).getByTestId("field-m3.i0")).toBeTruthy();
    expect(counter("m3")).toBe("0 de 12 conferidos");
  });
  it("conferir o bloco da Água e digitar a quantidade fecha o bloco; os outros blocos continuam travando o Salvar", () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole("button", { name: "Conferir bloco: Lanche da tarde" }));
    const agua = screen.getByTestId("field-m2o2.i3");
    fireEvent.change(within(agua).getByRole("textbox"), { target: { value: "200 ml" } });
    fireEvent.click(within(agua).getByRole("button", { name: /Conferido/ }));
    expect(screen.getByRole("region", { name: /^Lanche da tarde/ })).toHaveAttribute("data-bloco", "conferido");
    expect(confirmBtn()).toBeDisabled();
  });
  it("documento fixo em tela larga e empilhado no celular (classes da coluna do documento)", () => {
    render(<Harness />);
    const doc = screen.getByTestId("conf-documento");
    expect(doc.className).toMatch(/lg:sticky/);
    expect(doc.className).toMatch(/lg:top-/);
    expect(doc.className).not.toMatch(/(^|\s)sticky/); // sem prefixo = só em lg: (390 fica empilhado)
  });
  it("abrir a conferência leva bem menos de 1 s (plano de 4 refeições, 37 itens)", () => {
    const t0 = performance.now();
    render(<Harness />);
    const ms = performance.now() - t0;
    expect(screen.getAllByTestId("conf-refeicao")).toHaveLength(4);
    console.info(`[perf #2680] montar a conferência da dieta (jsdom): ${ms.toFixed(0)} ms`);
    expect(ms).toBeLessThan(1000);
  });
});
