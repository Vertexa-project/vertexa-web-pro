// Quadro #3428 C10: quem fala, trecho não identificado, vocabulário e o pedido à OpenAI. Sem rede.
import { describe, expect, it, vi } from "vitest";

import { interpretedForm, openaiTranscribeInterpreted } from "../../../supabase/functions/_shared/clinical/interpreted";
import { interpretedContext } from "../../../supabase/functions/_shared/clinical/context";
import { buildSystemPrompt, buildUserPrompt } from "../../../supabase/functions/_shared/clinical/prompt";
import { buildTimeline, diarizedSegments, unidentifiedCount, vocabularyFromNames } from "../../../supabase/functions/_shared/clinical/transcript";
import { DEFAULT_SECTIONS } from "../../../supabase/functions/_shared/clinical/template";

const chunk = (seq: number, status: string) => ({ id: `c${seq}`, seq, status });
const audio = new Blob(["x"]);
const reply = (status: number, body: unknown = {}) => ({ ok: status < 300, status, json: async () => body }) as Response;

describe("vozes da transcrição", () => {
  it("nunca chuta quem fala: a voz fica guardada e o falante vazio", () => {
    const out = diarizedSegments(2, [{ speaker: "A", start: 1, text: "Bom dia." }, { speaker: "A", start: 2, text: "Como vai?" }, { speaker: "B", start: 3, text: "Bem." }]);
    expect(out.map((s) => [s.ord, s.voice, s.speaker, s.text])).toEqual([[2000, "A", null, "Bom dia. Como vai?"], [2001, "B", null, "Bem."]]);
  });
  it("fala sem texto vira não identificado, sem sumir; sem rótulo de voz não junta", () => {
    const out = diarizedSegments(0, [{ speaker: "", text: "" }, { speaker: "", text: "oi" }]);
    expect(out.map((s) => [s.voice, s.text])).toEqual([[null, "[não identificado]"], [null, "oi"]]);
  });
});

describe("pedaços sem texto", () => {
  const segments = [{ ord: 0, chunk_id: "c0", text: "a" }, { ord: 3000, chunk_id: "c3", text: "[não identificado]" }];
  const chunks = [chunk(0, "done"), chunk(1, "failed"), chunk(2, "done"), chunk(3, "done"), chunk(4, "uploaded")];
  it("falhou, veio vazio e ainda na fila aparecem na ordem do áudio", () => {
    expect(buildTimeline(segments, chunks).map((e) => (e.kind === "gap" ? `${e.part}:${e.reason}` : `seg${e.segment.ord}`)))
      .toEqual(["seg0", "2:failed", "3:empty", "seg3000", "5:pending"]);
    expect(unidentifiedCount(segments, chunks)).toBe(3);
  });
  it("entram no pedido do rascunho sem número de origem", () => {
    const rows = segments.map((s) => ({ ...s, speaker: null }));
    const user = buildUserPrompt(DEFAULT_SECTIONS, rows, {}, { vocabulary: ["Losartana"], chunks });
    expect(user).toContain("(Trecho não identificado: a transcrição deste pedaço do áudio falhou.)");
    expect(user).toContain("(Trecho não identificado: nenhuma fala reconhecida neste pedaço do áudio.)");
    expect(user).toContain("Losartana");
    expect(buildSystemPrompt(true)).toContain("Nunca crie diagnóstico");
  });
  it("opção desligada: pedido igual ao de antes", () => {
    const user = buildUserPrompt(DEFAULT_SECTIONS, [{ ord: 0, speaker: null, text: "a" }], {});
    expect(user).not.toContain("não identificado");
    expect(user).not.toContain("Nomes de remédios");
    expect(buildSystemPrompt()).not.toContain("Falante só vem escrito");
  });
});

describe("vocabulário", () => {
  it("só nomes: tira CPF, telefone, e-mail, repetidos e o nome do paciente", () => {
    expect(vocabularyFromNames(["Losartana", "losartana", "Vitamina D3", "fórmula da Carla Souza", "529.982.247-25", "a@b.com", "(17) 99812-3344", null], "Carla Souza"))
      .toEqual(["Losartana", "Vitamina D3"]);
  });
  it("o modelo que separa vozes não recebe vocabulário; o outro recebe", () => {
    const diar = interpretedForm("gpt-4o-transcribe-diarize", audio, "a.webm", ["Losartana"]);
    expect([diar.get("response_format"), diar.get("chunking_strategy"), diar.get("language")]).toEqual(["diarized_json", "auto", "pt"]);
    expect(diar.has("prompt")).toBe(false);
    expect(diar.getAll("keywords[]")).toEqual([]);
    const plain = interpretedForm("gpt-transcribe", audio, "a.webm", ["Losartana"]);
    expect(plain.getAll("keywords[]")).toContain("Losartana");
    expect(plain.get("response_format")).toBe("json");
    expect(plain.has("language")).toBe(false);
  });
  it("modelo retirado (404) segue sem separar vozes; outro erro falha o pedaço", async () => {
    const fetchImpl = vi.fn().mockResolvedValueOnce(reply(404)).mockResolvedValueOnce(reply(200, { text: "Olá." }));
    const out = await openaiTranscribeInterpreted("k", audio, "a.webm", 1, null, [], { fetchImpl });
    expect(out).toEqual([{ ord: 1000, start_ms: 0, speaker: null, voice: null, text: "Olá." }]);
    await expect(openaiTranscribeInterpreted("k", audio, "a.webm", 1, null, [], { fetchImpl: vi.fn().mockResolvedValue(reply(500)) })).rejects.toThrow("transcribe_provider_500");
  });
});

describe("opção da clínica", () => {
  const db = (enabled: boolean) => {
    const asked: string[] = [];
    const rows: Record<string, unknown> = {
      clinic_features: { enabled },
      clinical_encounters: { patient_id: "p" },
      med_items: [{ name: "Losartana" }],
      supplements: [{ name: "Creatina", starts_on: null, ends_on: null }, { name: "Antigo", starts_on: null, ends_on: "2026-01-01" }, { name: "Futuro", starts_on: "2027-06-01", ends_on: null }],
      patients: { profiles: { full_name: "Carla Souza" } },
    };
    return {
      asked,
      from: (t: string) => {
        asked.push(t);
        const q: Record<string, unknown> = {};
        q.select = () => q;
        q.eq = () => q;
        q.maybeSingle = async () => ({ data: rows[t] });
        q.then = (ok: (v: unknown) => unknown) => ok({ data: rows[t] });
        return q;
      },
    };
  };
  it("desligada não lê nada do paciente", async () => {
    const d = db(false);
    expect(await interpretedContext(d, "e", "c")).toBeNull();
    expect(d.asked).toEqual(["clinic_features"]);
  });
  it("ligada leva só remédios e suplementos vigentes", async () => {
    expect(await interpretedContext(db(true), "e", "c", new Date("2026-12-23T12:00:00Z"))).toEqual({ vocabulary: ["Losartana", "Creatina"] });
  });
});
