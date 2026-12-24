import { describe, expect, it } from "vitest";

import type { VersionRow } from "@/lib/api/clinical";
import { historyEntries } from "@/lib/clinical/history";
import { DEFAULT_SECTIONS } from "../../../supabase/functions/_shared/clinical/template";

const row = (id: number, action: VersionRow["action"], field_key: string | null = null): VersionRow => ({ id, action, field_key, before_value: null, after_value: { value: "5 h" }, actor_name: null, created_at: `2026-12-24T08:0${id}:00Z` });

describe("histórico do atendimento", () => {
  it("mostra o nome do campo como está na tela, nunca a chave técnica", () => {
    const labels = historyEntries([row(1, "ai", "habitos.sono"), row(2, "carry", "habitos.sono"), row(3, "manual", "antigo.campo")], [], null, [], DEFAULT_SECTIONS).map((h) => h.label);
    const sono = DEFAULT_SECTIONS.find((s) => s.id === "habitos")!;
    const nome = `${sono.title}, ${sono.fields.find((f) => f.id === "sono")!.label}`;
    expect(labels).toEqual([`IA preencheu · ${nome}`, `trazido da consulta anterior · ${nome}`, "edição manual · campo que saiu do modelo"]);
  });
});
