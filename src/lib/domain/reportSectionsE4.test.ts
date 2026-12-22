import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import { BATCH_REPORT_SECTIONS, DEFAULT_REPORT_SECTIONS } from "@/lib/api/report";
import { validateSupplement, emptySupplementForm } from "./supplementForm";

describe("relatório de evolução sem a ficha de treino", () => {
  it("o conjunto padrão e o do lote não pedem workout_plan", () => {
    expect(DEFAULT_REPORT_SECTIONS).not.toContain("workout_plan");
    expect(BATCH_REPORT_SECTIONS).not.toContain("workout_plan");
    expect(DEFAULT_REPORT_SECTIONS).toContain("workout_execution");
    expect(DEFAULT_REPORT_SECTIONS).toContain("documents"); // exame no PDF (Quadro #3428, D268)
  });
});

describe("migração de vigência de suplementos", () => {
  const sql = readFileSync(resolve(__dirname, "../../../supabase/migrations/20261201160000_c2114_e4_vigencia_suplementos.sql"), "utf8");
  it("cria starts_on/ends_on (date, opcionais) em public.supplements", () => {
    expect(sql).toMatch(/add column if not exists starts_on date\b(?! not null)/);
    expect(sql).toMatch(/add column if not exists ends_on date\b(?! not null)/);
  });
  it("o denominador de suplementos usa starts_on/ends_on ∩ período, sem vigência = created_at", () => {
    const i = sql.indexOf("if 'supplement_intakes' = any(v_sections)");
    expect(i).toBeGreaterThan(0);
    const block = sql.slice(i, sql.indexOf("if 'sleep' = any(v_sections)"));
    expect(block).toMatch(/'possible'/);
    expect(block).toMatch(/coalesce\(sp\.starts_on,\s*\(sp\.created_at/);
    expect(block).toMatch(/coalesce\(sp\.ends_on,\s*p_to\)/);
    expect(block).toMatch(/greatest\(p_from/);
    expect(block).toMatch(/least\(p_to/);
  });
  it("devolve starts_on/ends_on na seção supplements e libera o UPDATE das colunas", () => {
    expect(sql).toMatch(/'starts_on', starts_on, 'ends_on', ends_on/);
    expect(sql).toMatch(/grant update \(starts_on, ends_on\) on public\.supplements/);
  });
});

describe("formulário de suplemento: vigência", () => {
  const base = { ...emptySupplementForm(), name: "Creatina" };
  it("aceita vazia, completa e só um lado", () => {
    expect(validateSupplement(base, "supplement")).toMatchObject({ ok: true, value: { startsOn: null, endsOn: null } });
    expect(validateSupplement({ ...base, startsOn: "2026-10-01", endsOn: "2026-11-01" }, "supplement")).toMatchObject({ ok: true, value: { startsOn: "2026-10-01", endsOn: "2026-11-01" } });
    expect(validateSupplement({ ...base, startsOn: "2026-10-01" }, "supplement")).toMatchObject({ ok: true });
  });
  it("recusa fim antes do início", () => {
    const r = validateSupplement({ ...base, startsOn: "2026-11-01", endsOn: "2026-10-01" }, "supplement");
    expect(r.ok).toBe(false);
  });
});
