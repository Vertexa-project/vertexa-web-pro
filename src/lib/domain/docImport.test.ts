import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { derivePermissions } from "@/lib/domain/disciplines";
import { readDemo } from "../../../supabase/functions/_shared/docread/demo";
import type { DocKind, DocReadResult } from "../../../supabase/functions/_shared/docread/types";
import {
  buildAssessment, buildMeals, buildWorkouts, conferenceStatus, correctedCount, documentTitle, importAccess, inferMuscles, initConference,
  attachMatches, LINK_NONE, markChecked, matchWorkout, pickOption, setExerciseLink, setFieldValue,
} from "./docImport";
import { UNCLASSIFIED, type ExerciseLibraryItem } from "./exerciseLibrary";

const TODAY = "2026-11-16";
const fx = (n: string): string[] => JSON.parse(readFileSync(`${__dirname}/../../../supabase/functions/_shared/docread/fixtures/${n}.json`, "utf8"));
const read = (kind: DocKind, n: string): DocReadResult => readDemo({ kind, pages: fx(n), isImage: false, patientName: "Mariana Teste", today: TODAY });

describe("quem vê o botão de importar", () => {
  const educador = derivePermissions(["educador_fisico"]);
  const nutri = derivePermissions(["nutricionista"]);
  it("Recepção, Financeiro e Estoquista não veem o botão (mesmo com disciplina)", () => {
    for (const roles of [["recepcao"], ["financeiro"], ["estoquista"], ["financeiro", "recepcao"]]) {
      for (const k of ["bioimpedancia", "dieta", "treino"] as const) {
        expect(importAccess(k, derivePermissions(["nutricionista", "educador_fisico"]), false, roles).visible).toBe(false);
      }
    }
  });
  it("enquanto carrega, não aparece (fail-closed)", () => {
    expect(importAccess("treino", educador, true, [], true).visible).toBe(false);
  });
  it("educador físico: treino e bioimpedância liberados; dieta aparece travada com o motivo", () => {
    expect(importAccess("treino", educador, false, []).canWrite).toBe(true);
    expect(importAccess("bioimpedancia", educador, false, []).canWrite).toBe(true);
    const d = importAccess("dieta", educador, false, []);
    expect(d.visible).toBe(true);
    expect(d.canWrite).toBe(false);
    expect(d.reason).toMatch(/Nutricionista/);
  });
  it("nutricionista: dieta sim, treino não; sem disciplina nada escreve", () => {
    expect(importAccess("dieta", nutri, false, []).canWrite).toBe(true);
    expect(importAccess("treino", nutri, false, []).canWrite).toBe(false);
    expect(importAccess("bioimpedancia", derivePermissions([]), true, []).canWrite).toBe(false);
  });
});

describe("Conferência — o que libera o Confirmar", () => {
  it("bioimpedância limpa: libera de cara", () => {
    const r = read("bioimpedancia", "bioimpedancia-mariana-teste");
    expect(conferenceStatus("bioimpedancia", r, initConference(r), TODAY).canConfirm).toBe(true);
  });
  it("incertos bloqueiam até cada um ser conferido; o rodapé conta quantos faltam", () => {
    const r = read("bioimpedancia", "bioimpedancia-mariana-incerta");
    let st = initConference(r);
    let s = conferenceStatus("bioimpedancia", r, st, TODAY);
    expect(s.canConfirm).toBe(false);
    expect(s.pending.sort()).toEqual(["data", "gordura_pct", "massa_magra", "peso"]);
    expect(s.hint).toBe("Revise 4 campos em laranja para liberar.");
    st = pickOption("bioimpedancia", r, st, "peso", "70,3", TODAY);
    st = markChecked("bioimpedancia", r, st, "data", TODAY);
    st = markChecked("bioimpedancia", r, st, "gordura_pct", TODAY);
    s = conferenceStatus("bioimpedancia", r, st, TODAY);
    expect(s.pending).toEqual(["massa_magra"]);
    expect(s.hint).toBe("Revise 1 campo em laranja para liberar.");
    expect(s.canConfirm).toBe(false);
    st = markChecked("bioimpedancia", r, st, "massa_magra", TODAY);
    expect(conferenceStatus("bioimpedancia", r, st, TODAY).canConfirm).toBe(true);
  });
  it("editar um incerto já conferido exige conferir de novo", () => {
    const r = read("bioimpedancia", "bioimpedancia-mariana-incerta");
    let st = markChecked("bioimpedancia", r, initConference(r), "massa_magra", TODAY);
    expect(st.checked.massa_magra).toBe(true);
    st = setFieldValue(r, st, "massa_magra", "51,5");
    expect(st.checked.massa_magra).toBeUndefined();
  });
  it("não dá para 'conferir' valor inválido ou vazio de campo obrigatório", () => {
    const r = read("bioimpedancia", "bioimpedancia-mariana-incerta");
    let st = setFieldValue(r, initConference(r), "peso", "700");
    st = markChecked("bioimpedancia", r, st, "peso", TODAY);
    expect(st.checked.peso).toBeUndefined();
    expect(conferenceStatus("bioimpedancia", r, st, TODAY).invalid).toContain("peso");
  });
  it("valor de campo CERTO editado para algo fora da faixa também bloqueia", () => {
    const r = read("bioimpedancia", "bioimpedancia-mariana-teste");
    const st = setFieldValue(r, initConference(r), "agua", "500");
    const s = conferenceStatus("bioimpedancia", r, st, TODAY);
    expect(s.canConfirm).toBe(false);
    expect(s.hint).toBe("Corrija 1 campo com valor inválido.");
  });
  it("sem nenhum campo lido (foto sem IA em dieta/treino) nunca libera", () => {
    const r = readDemo({ kind: "dieta", pages: null, isImage: true });
    expect(conferenceStatus("dieta", r, initConference(r), TODAY).canConfirm).toBe(false);
  });
  it("foto de bioimpedância sem IA: campos vazios; só libera depois de preencher e conferir os obrigatórios", () => {
    const r = readDemo({ kind: "bioimpedancia", pages: null, isImage: true, today: TODAY });
    let st = initConference(r);
    expect(conferenceStatus("bioimpedancia", r, st, TODAY).canConfirm).toBe(false);
    for (const [k, v] of [["data", "10/11/2026"], ["peso", "70,3"], ["gordura_pct", "26,8"]]) {
      st = markChecked("bioimpedancia", r, setFieldValue(r, st, k, v), k, TODAY);
    }
    expect(conferenceStatus("bioimpedancia", r, st, TODAY).canConfirm).toBe(true);
  });
  it("conta campos corrigidos (só o número)", () => {
    const r = read("bioimpedancia", "bioimpedancia-mariana-incerta");
    let st = initConference(r);
    expect(correctedCount(r, st)).toBe(0);
    st = setFieldValue(r, st, "peso", "71,2");
    st = setFieldValue(r, st, "massa_magra", "51,5");
    st = setFieldValue(r, st, "agua", " 37,9 ");
    expect(correctedCount(r, st)).toBe(2);
  });
});

describe("Conferência → caminhos existentes", () => {
  it("bioimpedância → payload de avaliação (mesma validação do lançamento manual)", () => {
    const r = read("bioimpedancia", "bioimpedancia-mariana-teste");
    const v = buildAssessment(initConference(r), TODAY);
    expect(v.ok).toBe(true);
    if (!v.ok) return;
    expect(v.value).toMatchObject({ assessed_at: "2026-11-10", method: "bioimpedancia", weight: 70.3, body_fat_pct: 26.8 });
    expect(v.value.measurements).toMatchObject({ cintura: 78, quadril: 99, massa_magra_kg: 51.5, massa_muscular_kg: 28.6, agua_corporal_l: 37.9, gordura_visceral_nivel: 7, tmb_kcal: 1420 });
    expect(JSON.stringify(v.value.measurements)).not.toMatch(/abdomen/);
  });
  it("data futura ou peso inválido não gera payload", () => {
    const r = read("bioimpedancia", "bioimpedancia-mariana-teste");
    expect(buildAssessment(setFieldValue(r, initConference(r), "data", "20/12/2026"), TODAY).ok).toBe(false);
    expect(buildAssessment(setFieldValue(r, initConference(r), "peso", "700"), TODAY).ok).toBe(false);
  });
  it("dieta → refeições com horário, itens 'nome — quantidade' e calorias", () => {
    const r = read("dieta", "dieta-mariana-teste");
    let st = initConference(r);
    st = setFieldValue(r, st, "m0.i2", "100 g");
    const meals = buildMeals(r, st);
    expect(meals).toHaveLength(3);
    expect(meals[0]).toEqual({ time: "07:30", name: "Café da manhã", calories: 420, items: ["Ovos mexidos — 2 un", "Pão integral — 50 g", "Mamão — 100 g", "Leite desnatado — 200 ml"] });
    expect(meals[1].items[0]).toBe("Arroz — 4 colheres de sopa (100 g)");
    expect(meals[1].items[2]).toBe("Salada de folhas — à vontade");
    expect(buildMeals(r, initConference(r))[0].items[2]).toBe("Mamão"); // sem quantidade: só o nome
  });
  it("treino → dias com letra, exercícios, séries, reps e carga; grupos musculares só quando o nome deixa claro", () => {
    const r = read("treino", "treino-mariana-teste");
    let st = initConference(r);
    st = pickOption("treino", r, st, "d0.e1.reps", "10", TODAY);
    const w = buildWorkouts(r, st);
    expect(w.map((d) => [d.letter, d.name, d.primary_muscle_group])).toEqual([["A", "Peito e tríceps", "chest"], ["B", "Costas e bíceps", "lats"]]);
    expect(w[0].exercises[0]).toEqual({ name: "Supino reto", muscle_groups: ["chest"], sets: 4, reps: 10, load_kg: 20 });
    expect(w[0].exercises[1]).toMatchObject({ name: "Supino inclinado com halteres", reps: 10, load_kg: 12 });
    expect(w[0].exercises[2]).toMatchObject({ name: "Crucifixo", load_kg: null });
    expect(w[1].exercises.map((e) => e.name)).toEqual(["Puxada frontal", "Remada baixa", "Rosca direta", "Rosca martelo"]);
    expect(inferMuscles("Exercício misterioso")).toEqual([]);
  });
  it("título do documento diz a origem (modo e data)", () => {
    expect(documentTitle("bioimpedancia", "demo", "2026-11-16")).toBe("Bioimpedância · lido pela Vertexa IA (demonstração), conferido em 16/11/2026");
    expect(documentTitle("dieta", "openai", "2026-11-16")).toBe("Plano alimentar · lido pela Vertexa IA, conferido em 16/11/2026");
  });
});

const lib = (id: string, name: string, groupLabel: string, aliases: string[] = [], muscleGroups: string[] = []): ExerciseLibraryItem => ({
  id, name, groupKey: groupLabel.toLowerCase(), groupLabel, groupOrder: 0, sortOrder: 0, aliases, muscleGroups, mediaUrl: "", gifUrl: "", ...UNCLASSIFIED,
});
const LIBRARY = [
  lib("peito_supino-reto-halteres", "Supino reto com halteres", "Peito", [], ["chest"]),
  lib("peito_supino-inclinado-halteres", "Supino inclinado com halteres", "Peito", [], ["chest"]),
  lib("costas_remada-baixa-polia", "Remada baixa na polia", "Costas", ["Remada baixa sentada na polia"], ["lats"]),
  lib("biceps_rosca-scott", "Rosca Scott", "Bíceps"),
];

describe("Quadro #2114 E5 — treino ligado à biblioteca na Conferência", () => {
  const r = read("treino", "treino-superiores-inferiores");
  const matches = matchWorkout(r, LIBRARY);
  it("liga sozinho o nome certo (apelido) e deixa 'conferir' o parecido e o que não existe", () => {
    expect(matches["d0.e0"].status).toBe("linked"); // Supino inclinado com halteres = nome oficial
    expect(matches["d0.e1"]).toMatchObject({ status: "linked", via: "apelido" }); // Remada baixa sentada na polia
    expect(matches["d0.e2"].status).toBe("none"); // Exercício Inventado Da Silva
    expect(matches["d1.e0"].status).toBe("none");
  });
  it("sem parecidos pendentes, o Confirmar fica livre: 'não achei' não bloqueia (texto livre)", () => {
    const st = attachMatches(initConference(r), matches);
    expect(conferenceStatus("treino", r, st, TODAY).pendingLinks).toEqual([]);
    expect(conferenceStatus("treino", r, st, TODAY).canConfirm).toBe(true);
  });
  it("ligado: o treino salvo usa o nome oficial da biblioteca e os grupos musculares dela; não ligado mantém o nome do documento", () => {
    const st = attachMatches(initConference(r), matches);
    const w = buildWorkouts(r, st);
    expect(w.map((d) => [d.letter, d.name])).toEqual([["A", "Superiores"], ["B", "Inferiores · quadríceps e glúteos"]]);
    expect(w[0].exercises[1]).toMatchObject({ name: "Remada baixa na polia", muscle_groups: ["lats"] });
    expect(w[0].exercises[2].name).toBe("Exercício Inventado Da Silva");
  });
  it("parecido sem escolha bloqueia; escolher um item ou 'manter como está' libera", () => {
    const r3 = { ...r, fields: r.fields.map((f) => (f.key.startsWith("d0.e2.") ? { ...f, label: f.label.replace("Exercício Inventado Da Silva", "Supino reto") } : f)) };
    const st = attachMatches(initConference(r3), matchWorkout(r3, LIBRARY));
    expect(st.matches!["d0.e2"].status).toBe("similar");
    const blocked = conferenceStatus("treino", r3, st, TODAY);
    expect(blocked.pendingLinks).toEqual(["d0.e2"]);
    expect(blocked.canConfirm).toBe(false);
    expect(blocked.hint).toMatch(/Escolha na biblioteca 1 exercício/);
    const picked = setExerciseLink(st, "d0.e2", "peito_supino-reto-halteres");
    expect(conferenceStatus("treino", r3, picked, TODAY).canConfirm).toBe(true);
    expect(buildWorkouts(r3, picked)[0].exercises[2].name).toBe("Supino reto com halteres");
    const kept = setExerciseLink(st, "d0.e2", LINK_NONE);
    expect(conferenceStatus("treino", r3, kept, TODAY).canConfirm).toBe(true);
    expect(buildWorkouts(r3, kept)[0].exercises[2].name).toBe("Supino reto");
    expect(buildWorkouts(r3, kept)[0].exercises[2].library_id ?? null).toBeNull(); // "Manter como digitado" = exercício livre (vira card Digitado no editor)
  });
  it("descanso e observação conferidos seguem para o plano (rest_seconds, notes); sem eles, nenhum campo extra", () => {
    const r4 = read("treino", "treino-abcd-dia-superiores");
    const w = buildWorkouts(r4, pickOption("treino", r4, initConference(r4), "d1.e0.reps", "10", TODAY));
    expect(w[0].exercises[0]).toMatchObject({ rest_seconds: 60 });
    expect(w[0].exercises[1]).toMatchObject({ notes: "pegada neutra" });
    expect(w[1].exercises[0]).toMatchObject({ rest_seconds: 90, reps: 10 });
    const plain = buildWorkouts(read("treino", "treino-mariana-teste"), initConference(read("treino", "treino-mariana-teste")));
    expect("rest_seconds" in plain[0].exercises[0]).toBe(false);
    expect("notes" in plain[0].exercises[0]).toBe(false);
  });
  it("Dia 1 / Dia 2 recebem as letras A e B; Treino C e D mantêm a própria", () => {
    expect(buildWorkouts(read("treino", "treino-dia-1-2"), initConference(read("treino", "treino-dia-1-2"))).map((d) => [d.letter, d.name])).toEqual([["A", "Dia 1 · Peito e costas"], ["B", "Dia 2 · Pernas"]]);
    const abcd = read("treino", "treino-abcd-dia-superiores");
    expect(buildWorkouts(abcd, initConference(abcd)).map((d) => d.letter)).toEqual(["A", "B", "C", "D"]);
  });
  it("editar um campo não perde o vínculo escolhido", () => {
    const st = setExerciseLink(attachMatches(initConference(r), matches), "d0.e1", LINK_NONE);
    expect(setFieldValue(r, st, "d0.e1.sets", "5").links).toEqual({ "d0.e1": LINK_NONE });
  });
});
