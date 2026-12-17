// Todo emoji que o editor deixa escolher ou coloca por padrão tem o PNG em public/twemoji; fora do conjunto, o PDF omite (Quadro #3181, D227).
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { inTwemojiSet, stripUnsupportedEmoji, supportedEmoji, TWEMOJI_SET, twemojiName } from "./emojiSet";
import { SAMPLE_FOODS } from "./fixtures";
import { buildInitialPlan, greetingFor } from "./initialPlan";
import { addGuidance, addMeal } from "./editPlan";
import { DEFAULT_GUIDANCE_EMOJI, DEFAULT_MEAL_EMOJI, MEAL_EMOJIS, mealEmojiFor } from "./library";
import { buildView } from "./view";
import type { SharePlan } from "./types";

const root = path.resolve(__dirname, "../../../..");
const CLUSTER = /\p{Extended_Pictographic}(?:\p{Emoji_Modifier}|\uFE0F|\u200D\p{Extended_Pictographic})*/gu;
const emojisIn = (s: string) => s.match(CLUSTER) ?? [];
const hasPng = (e: string) => fs.existsSync(path.join(root, "public/twemoji", `${twemojiName(e)}.png`));

describe("emojis do plano compartilhável", () => {
  it("o seletor só oferece emojis com PNG local", () => {
    for (const e of TWEMOJI_SET) expect(hasPng(e), e).toBe(true);
  });

  it("emojis padrão do código (card novo, refeições, saudação) estão no conjunto", () => {
    const used = [DEFAULT_GUIDANCE_EMOJI, DEFAULT_MEAL_EMOJI, ...MEAL_EMOJIS.map((m) => m.emoji), ...emojisIn(greetingFor("Ana Souza")), ...emojisIn(greetingFor(""))];
    for (const e of used) expect(inTwemojiSet(e) && hasPng(e), e).toBe(true);
    const base: SharePlan = { versao: 1, paciente_nome: "", saudacao: "", faixa_kcal_min: null, faixa_kcal_max: null, refeicoes: [], orientacoes: [], rodape: { profissional_nome: "", registro: "" } };
    const novo = addGuidance(addMeal(base), {});
    expect(inTwemojiSet(novo.orientacoes[0].emoji)).toBe(true);
    expect(inTwemojiSet(novo.refeicoes[0].emoji)).toBe(true);
    for (const nome of ["Café da manhã", "Almoço", "Jantar", "Ceia", "Lanche da tarde", "Pré-treino", "Pós-treino", "Desjejum", "Qualquer coisa"]) expect(inTwemojiSet(mealEmojiFor(nome)), nome).toBe(true);
    const r = buildInitialPlan([{ time: null, name: "Café", calories: null, items: ["Banana 65 g"] }], SAMPLE_FOODS, { patientName: "Ana", professionalName: "", registro: "" });
    expect(inTwemojiSet(r.plan.refeicoes[0].emoji)).toBe(true);
  });

  it("modelos de orientação (scripts/c3181/orientacoes-modelos.json) usam só emojis do conjunto", () => {
    const j = JSON.parse(fs.readFileSync(path.join(root, "scripts/c3181/orientacoes-modelos.json"), "utf8")) as { modelos: Record<string, Array<{ emoji: string }>> };
    const all = Object.values(j.modelos).flat();
    expect(all.length).toBeGreaterThan(0);
    for (const o of all) expect(inTwemojiSet(o.emoji) && hasPng(o.emoji), o.emoji).toBe(true);
  });

  it("modelos e alimentos semeados pela migração usam só emojis do conjunto", () => {
    const sql = fs.readFileSync(path.join(root, "supabase/migrations/20261216120000_c3181_plano_compartilhavel.sql"), "utf8");
    const models = /\$m\$(\[.*?\])\$m\$::jsonb/s.exec(sql);
    expect(models).not.toBeNull();
    const seeded = emojisIn(models?.[1] ?? "");
    expect(seeded.length).toBeGreaterThan(10);
    for (const e of seeded) expect(inTwemojiSet(e) && hasPng(e), e).toBe(true);
    const foods = emojisIn(sql.slice(sql.indexOf("insert into public.food_catalog")));
    for (const e of new Set(foods)) expect(inTwemojiSet(e) && hasPng(e), `alimento ${e}`).toBe(true);
  });

  it("emoji fora do conjunto é omitido do PDF (nunca texto quebrado)", () => {
    expect(supportedEmoji("🦄")).toBe("");
    expect(supportedEmoji("💡")).toBe("💡");
    expect(stripUnsupportedEmoji("Beba água 🦄 sempre 💧")).toBe("Beba água sempre 💧");
    const plan: SharePlan = {
      versao: 1, paciente_nome: "Ana", saudacao: "Oi 🦄", faixa_kcal_min: null, faixa_kcal_max: null,
      refeicoes: [{ id: "m", nome: "Café 🦄", horario: "", emoji: "🦄", ordem: 0, itens_comuns: [], opcoes: [{ letra: "A", nome: "", incluida: true, ordem: 0, itens: [] }] }],
      orientacoes: [{ id: "g", emoji: "🦄", titulo: "Dica", texto: "Texto 🦄 aqui", ordem: 0, refeicao_id: null }],
      rodape: { profissional_nome: "", registro: "" },
    };
    const v = buildView(plan, new Map());
    const out = JSON.stringify(v);
    expect(out).not.toContain("🦄");
    expect(v.refeicoes[0].emoji).toBe("");
    expect(v.rotina[0].emoji).toBe("");
  });
});
