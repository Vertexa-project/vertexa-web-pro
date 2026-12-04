import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";

const state = vi.hoisted(() => ({ map: null as unknown, periods: [] as string[], error: false }));
vi.mock("@/hooks/useMuscleMap", () => ({
  useMuscleMap: (_id: string, p: string) => { state.periods.push(p); return { data: state.error ? undefined : state.map, isLoading: false, isError: state.error, refetch: vi.fn() }; },
}));

import { MuscleMapCard } from "./MuscleMapCard";
import { MUSCLE_KEYS } from "@/lib/domain/muscles";
import type { MuscleMap, MusclePeriodData } from "@/lib/domain/muscleMap";

const row = (key: string, primary = 0, secondary = 0) => ({ key, primary, secondary, weighted: primary + secondary / 2, primary_logged: primary, primary_planned: 0, secondary_logged: secondary, secondary_planned: 0 });
const period = (over: Partial<MusclePeriodData> = {}): MusclePeriodData => ({
  days: 7, from: "2026-11-30", to: "2026-12-06", has_strength: true, sessions: 1, sessions_without_sets: 0, sets_logged: 8, sets_planned: 0, sets_total: 8, unclassified_sets: 0, other_sets: 0, source: "registrada",
  muscles: MUSCLE_KEYS.map((k) => row(k, k === "chest" ? 8 : 0, k === "triceps" ? 4 : 0)), mobility: { sessions: 0, minutes: 0, has_data: false, regions: [] }, ...over,
});
const empty = period({ has_strength: false, sessions: 0, sets_logged: 0, sets_total: 0, source: "nenhuma", muscles: MUSCLE_KEYS.map((k) => row(k)) });
const base = (over: Partial<MuscleMap> = {}): MuscleMap => ({ period: "week", today: "2026-12-04", partial: true, secondary_weight: 0.5, notice: "Volume de séries registradas, não ativação do músculo, ganho de massa ou lesão.", current: period(), previous: empty, ...over });

describe("MuscleMapCard (ficha)", () => {
  it("sem treino no período: 'Sem treino registrado no período', sem mapa e sem linha zerada", () => {
    state.error = false; state.map = base({ current: empty });
    render(<MuscleMapCard patientId="p" />);
    expect(screen.getByTestId("mm-empty")).toHaveTextContent("Sem treino registrado no período");
    expect(screen.queryByTestId("mm-row-chest")).toBeNull();
    expect(screen.getByTestId("mm-notice")).toHaveTextContent("não ativação do músculo");
  });
  it("mostra os 13 músculos em frente e costas, faixa, legenda, fonte e o aviso", () => {
    state.error = false; state.map = base();
    render(<MuscleMapCard patientId="p" />);
    expect(screen.getAllByTestId(/^mm-row-/)).toHaveLength(13);
    expect(screen.getByTestId("mm-row-chest")).toHaveAttribute("data-band", "2");
    expect(screen.getByTestId("mm-row-chest")).toHaveTextContent("8 séries · Moderado");
    expect(screen.getByTestId("mm-row-triceps")).toHaveTextContent("Só como apoio");
    expect(screen.getByTestId("mm-total")).toHaveTextContent("8 séries no período");
    expect(screen.getByTestId("mm-legend")).toHaveTextContent("12 séries ou mais por semana");
    expect(screen.getByTestId("mm-source")).toHaveTextContent("registradas durante o treino");
    expect(screen.getByRole("region", { name: "Frente do corpo" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Costas" })).toBeInTheDocument();
  });
  it("comparativo só quando o período anterior tem treino; senão avisa", () => {
    state.error = false; state.map = base();
    const { unmount } = render(<MuscleMapCard patientId="p" />);
    expect(screen.queryByTestId("mm-delta-chest")).toBeNull();
    expect(screen.getByTestId("mm-compare")).toHaveTextContent("não tem treino registrado");
    unmount();
    state.map = base({ previous: period({ muscles: MUSCLE_KEYS.map((k) => row(k, k === "chest" ? 5 : 0)) }) });
    render(<MuscleMapCard patientId="p" />);
    expect(screen.getByTestId("mm-delta-chest")).toHaveTextContent("3 a mais que o anterior");
  });
  it("não classificado: N séries, à parte do mapa", () => {
    state.error = false; state.map = base({ current: period({ unclassified_sets: 5 }) });
    render(<MuscleMapCard patientId="p" />);
    expect(screen.getByTestId("mm-unclassified")).toHaveTextContent("não classificado: 5 séries");
  });
  it("mobilidade por região fica separada, em sessões e minutos; só mobilidade não pinta mapa", () => {
    state.error = false;
    state.map = base({ current: period({ has_strength: false, sets_total: 0, source: "nenhuma", muscles: MUSCLE_KEYS.map((k) => row(k)), mobility: { sessions: 2, minutes: 30, has_data: true, regions: [{ region: "quadril", sessions: 2, minutes: 25 }, { region: "tornozelo", sessions: 1, minutes: 5 }] } }) });
    render(<MuscleMapCard patientId="p" />);
    expect(screen.getByTestId("mm-no-strength")).toHaveTextContent("Sem treino de força registrado");
    expect(screen.queryByTestId("mm-row-chest")).toBeNull();
    expect(screen.getByTestId("mm-mobility")).toHaveTextContent("2 sessões · 30 min no período");
    expect(screen.getByTestId("mm-mobility")).toHaveTextContent("Quadril");
    expect(screen.getByTestId("mm-mobility")).toHaveTextContent("2 sessões · 25 min");
  });
  it("troca de período pede o período certo e marca o botão", () => {
    state.error = false; state.map = base(); state.periods = [];
    render(<MuscleMapCard patientId="p" />);
    fireEvent.click(screen.getByRole("button", { name: "4 semanas" }));
    expect(state.periods.at(-1)).toBe("4weeks");
    expect(screen.getByRole("button", { name: "4 semanas" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "Esta semana" })).toHaveAttribute("aria-pressed", "false");
  });
  it("sem emoji e sem quebra de palavra forçada nos rótulos", () => {
    state.error = false; state.map = base();
    const { container } = render(<MuscleMapCard patientId="p" />);
    expect(container.textContent).not.toMatch(/\p{Extended_Pictographic}/u);
    expect(container.innerHTML).not.toMatch(/break-all/);
  });
  it("erro de leitura mostra aviso e tentar de novo", () => {
    state.error = true;
    render(<MuscleMapCard patientId="p" />);
    expect(screen.getByText("Não foi possível carregar o mapa muscular.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Tentar de novo" })).toBeInTheDocument();
  });
});
