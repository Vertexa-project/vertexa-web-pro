// Quadro #2660 · Entrega 1 — o que a tela de Conferência mostra para cada tipo (musculação, aquecimento, cardio, mobilidade, linha a conferir, semana).
import { readFileSync } from "node:fs";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { readDemo } from "../../../../supabase/functions/_shared/docread/demo";
import { attachMatches, initConference, matchWorkout, type ConferenceState } from "@/lib/domain/docImport";
import { UNCLASSIFIED, type ExerciseLibraryItem } from "@/lib/domain/exerciseLibrary";
import { ConferencePanel } from "./ConferencePanel";

const fx = (n: string): string[] => JSON.parse(readFileSync(`${__dirname}/../../../../supabase/functions/_shared/docread/fixtures/${n}.json`, "utf8"));
const lib = (id: string, name: string, groupLabel: string, over: Partial<ExerciseLibraryItem> = {}): ExerciseLibraryItem => ({
  id, name, groupKey: groupLabel.toLowerCase(), groupLabel, groupOrder: 0, sortOrder: 0, aliases: [], muscleGroups: [], mediaUrl: "", gifUrl: "", ...UNCLASSIFIED, ...over,
});
const LIBRARY = [
  lib("cardio_caminhada-esteira", "Caminhada na esteira", "Cardio", { modality: "cardio", aliases: ["esteira"] }),
  lib("cardio_bicicleta", "Bicicleta", "Cardio", { modality: "cardio", aliases: ["bike"] }),
  lib("mobilidade_flexor-quadril", "Alongamento do flexor do quadril", "Mobilidade", { modality: "mobilidade", mobilityRegions: ["quadril"] }),
  lib("peito_supino-reto-halteres", "Supino reto com halteres", "Peito", { modality: "forca" }),
];
const read = (n: string | string[]) => readDemo({ kind: "treino", pages: typeof n === "string" ? fx(n) : n, isImage: false, patientName: null, today: "2026-12-09" });

function setup(n: string | string[], st?: (r: ReturnType<typeof read>) => ConferenceState) {
  const result = read(n);
  const onChange = vi.fn();
  const state = st ? st(result) : attachMatches(initConference(result), matchWorkout(result, LIBRARY));
  render(
    <ConferencePanel kind="treino" result={result} state={state} onChange={onChange} today="2026-12-09" fileName="treino.pdf" previewUrl={null} isImage={false}
      library={LIBRARY} busy={false} error={null} confirmLabel="Confirmar" onConfirm={vi.fn()} onDiscard={vi.fn()} />,
  );
  return { onChange, result };
}
const item = (ek: string) => screen.getByTestId(`item-${ek}`);

describe("Conferência: cada item mostra o tipo e os campos do tipo", () => {
  it("musculação: selo 'Musculação' não existe como escolha (sem campo de tipo); mostra séries, repetições, carga e descanso", () => {
    setup("treino-c2660-abcd-aquec-cardio-mobil");
    const el = item("d0.e1");
    expect(el.getAttribute("data-tipo")).toBe("forca");
    expect(el.textContent).toContain("Musculação");
    for (const t of ["Séries", "Repetições", "Carga (kg)", "Descanso (s)"]) expect(within(el).getByText(t)).toBeInTheDocument();
    expect(within(el).queryByLabelText("Tipo")).toBeNull();
  });
  it("aquecimento: selo, tipo escolhido, tempo e intensidade; vínculo com a biblioteca pelo nome", () => {
    setup("treino-c2660-abcd-aquec-cardio-mobil");
    const el = item("d0.e0");
    expect(el.textContent).toContain("Aquecimento");
    expect(within(el).getByLabelText("Tipo")).toHaveValue("aquecimento");
    expect(within(el).getByLabelText("Tempo (min)")).toHaveValue("5");
    expect(within(el).getByLabelText("Intensidade")).toHaveValue("Leve");
    expect(within(el).getByTestId("lib-d0.e0").textContent).toContain("Biblioteca: Caminhada na esteira");
  });
  it("cardio: tempo, zona e faixa de frequência cardíaca; distância quando o documento traz km", () => {
    setup("treino-c2660-abcd-aquec-cardio-mobil");
    expect(item("d0.e4").textContent).toContain("Cardio");
    expect(within(item("d0.e4")).getByLabelText("Intensidade")).toHaveValue("Zona 2");
    expect(within(item("d1.e3")).getByLabelText("Freq. cardíaca (bpm)")).toHaveValue("120-140");
    expect(within(item("d1.e3")).getByTestId("lib-d1.e3").textContent).toContain("Biblioteca: Bicicleta");
    expect(within(item("d2.e3")).getByLabelText("Distância (km)")).toHaveValue("5");
  });
  it("mobilidade: região do corpo escolhida e sugestão da biblioteca pela região", () => {
    setup("treino-c2660-abcd-aquec-cardio-mobil");
    const el = item("d0.e5");
    expect(el.textContent).toContain("Mobilidade");
    expect(within(el).getByLabelText("Região do corpo")).toHaveValue("quadril");
    expect(within(el).getByLabelText("Tempo (s)")).toHaveValue("30");
    const link = within(el).getByTestId("lib-d0.e5");
    expect(link.textContent).toContain("mesma região do corpo");
    expect(link.getAttribute("data-state")).toBe("free"); // sugestão fraca: não trava o Confirmar
  });
  it("bloco da semana toda: grupo 'Na semana', vezes por semana, e região a conferir (laranja) quando não deu para saber", () => {
    setup("treino-c2660-cardio-semanal-tabela");
    expect(screen.getByRole("region", { name: /Na semana/ }).textContent).toContain("Blocos da semana toda");
    expect(within(item("w0.e0")).getByLabelText("Vezes por semana")).toHaveValue("3");
    expect(within(item("w0.e1")).getByLabelText("Vezes por semana")).toHaveValue("7");
    const region = screen.getByTestId("field-w0.e2.region");
    expect(region.getAttribute("data-uncertain")).toBe("true");
    expect(region.textContent).toContain("Não deu para saber a região do corpo");
  });
  it("linha não entendida: 'A conferir' com o texto original, tipo para escolher e opção Não importar", () => {
    const { onChange } = setup(["Treino A\nSupino reto 4x10 20 kg\nFazer o treino 5 dias seguidos sem pausa longa"]);
    const el = item("d0.e1");
    expect(el.textContent).toContain("A conferir");
    expect(within(el).getByLabelText("Texto do documento")).toHaveValue("Fazer o treino 5 dias seguidos sem pausa longa");
    const sel = within(el).getByLabelText("Tipo");
    expect(within(sel).getAllByRole("option").map((o) => o.textContent)).toEqual(["Escolha o tipo…", "Musculação", "Aquecimento", "Cardio", "Mobilidade", "Não importar"]);
    fireEvent.change(sel, { target: { value: "cardio" } });
    expect(onChange.mock.calls[0][0].values["d0.e1.tipo"]).toBe("cardio");
    expect(onChange.mock.calls[0][0].checked["d0.e1.tipo"]).toBe(true); // escolher já conta como conferido
  });
  it("comentário solto já vem sugerido como 'Não importar', mas continua a conferir", () => {
    setup("treino-c2660-cardio-semanal-tabela");
    expect(item("d1.e3").textContent).toContain("Parece um comentário");
    expect(screen.getByTestId("field-d1.e3.tipo").getAttribute("data-uncertain")).toBe("true");
  });
  it("comentário sugerido como 'Não importar' se confirma com um toque em 'Conferido, está certo' (D164)", () => {
    const { onChange } = setup("treino-c2660-cardio-semanal-tabela");
    expect(within(item("d1.e3")).getByText("A conferir")).toBeTruthy();
    fireEvent.click(within(item("d1.e3")).getByRole("button", { name: /Conferido, está certo: /i }));
    const st = onChange.mock.calls.at(-1)![0];
    expect(st.values["d1.e3.tipo"]).toBe("ignorar");
    expect(st.checked["d1.e3.tipo"]).toBe(true);
  });
  it("'Não importar' avisa que a linha não vai para o plano e esconde os campos", () => {
    setup("treino-c2660-cardio-semanal-tabela", (r) => {
      const st = attachMatches(initConference(r), matchWorkout(r, LIBRARY));
      return { ...st, values: { ...st.values, "d1.e3.tipo": "ignorar" } };
    });
    expect(item("d1.e3").textContent).toContain("Esta linha não vai para o plano");
    expect(within(item("d1.e3")).queryByLabelText("Texto do documento")).toBeNull();
  });
  it("390 px: os campos do bloco ficam em 2 colunas e a lista não depende de largura fixa", () => {
    setup("treino-c2660-abcd-aquec-cardio-mobil");
    const grid = item("d0.e5").querySelector(".grid.grid-cols-2");
    expect(grid).not.toBeNull();
    expect(grid!.className).toContain("sm:grid-cols-3");
    expect(item("d0.e5").className).toContain("min-w-0");
  });
});
