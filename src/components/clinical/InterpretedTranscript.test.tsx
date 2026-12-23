// Quadro #3428 C10: tela da transcrição e sugestões do fechamento.
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

import { ClosingSuggestions } from "@/components/clinical/ClosingSuggestions";
import { InterpretedTranscript } from "@/components/clinical/InterpretedTranscript";
import { EMPTY_CLOSING } from "@/lib/domain/closing";
import { closingSuggestions, returnDaysFrom } from "@/lib/domain/closingSuggestions";

const seg = { id: "s1", ord: 0, speaker: null, text: "Bom dia.", start_ms: 0, is_demo: false, chunk_id: "c0", voice: "A" };
const chunks = [{ id: "c0", seq: 0, status: "done" }, { id: "c1", seq: 1, status: "failed" }];
const field = (value: string) => ({ value, sources: [0], locked: false, by: "ai" as const });
const fields = {
  "avaliacao.hipoteses_diagnosticas": field("Resistência à insulina\nnão identificado"),
  "conduta.orientacoes": field("- Beber 2 litros de água"),
  "conduta.suplementacao": field("Creatina 3 g por dia"),
  "conduta.exames_solicitados": field("TSH"),
  "retorno.prazo_retorno": field("Reavaliar em trinta dias"),
};

describe("transcrição na tela", () => {
  it("falante sem escolha aparece como não identificado, o pedaço que falhou fica à vista e a escolha é da pessoa", async () => {
    const set = vi.fn().mockResolvedValue(undefined);
    render(<InterpretedTranscript segments={[seg]} chunks={chunks} onSetSpeaker={set} highlightOrd={null} itemRef={() => {}} />);
    expect(screen.getByText(/Falante não identificado \(voz A\)/)).toBeInTheDocument();
    expect(screen.getByTestId("transcript-gap").textContent).toContain("Trecho não identificado");
    const select = screen.getByLabelText("Quem fala no trecho 1") as HTMLSelectElement;
    expect(select.value).toBe("");
    expect(set).not.toHaveBeenCalled();
    fireEvent.change(select, { target: { value: "Paciente" } });
    await waitFor(() => expect(set).toHaveBeenCalledWith("s1", "Paciente", false));
  });
  it("atendimento finalizado: sem escolha de falante", () => {
    render(<InterpretedTranscript segments={[seg]} chunks={chunks} highlightOrd={null} itemRef={() => {}} />);
    expect(screen.queryByRole("combobox")).toBeNull();
  });
});

describe("sugestões para o fechamento", () => {
  it("nada entra sozinho; a hipótese usada nasce oculta do paciente", () => {
    const change = vi.fn();
    render(<ClosingSuggestions fields={fields} closing={EMPTY_CLOSING} onChange={change} />);
    expect(change).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Usar hipótese: Resistência à insulina" }));
    expect(change).toHaveBeenCalledWith({ hypotheses: [{ text: "Resistência à insulina", visible: false }] });
    fireEvent.click(screen.getByRole("button", { name: "Usar retorno: 30 dias" }));
    expect(change).toHaveBeenLastCalledWith({ returnDays: 30, returnOn: null });
  });
  it("sem diagnóstico, sem dose da suplementação, sem 'não identificado' e sem repetir o que já está", () => {
    const s = closingSuggestions(fields, { ...EMPTY_CLOSING, conducts: [{ text: "beber 2 litros de água" }], returnDays: 60 });
    expect(Object.keys(s)).not.toContain("diagnoses");
    expect(s).toMatchObject({ hypotheses: ["Resistência à insulina"], conducts: [], exams: ["TSH"], returnDays: null });
    expect(JSON.stringify(s)).not.toContain("Creatina");
  });
  it("prazo só quando é um dos três e um só", () => {
    expect([returnDaysFrom("em 90 dias"), returnDaysFrom("em 30 dias ou 60 dias"), returnDaysFrom("em 45 dias"), returnDaysFrom("um mês")]).toEqual([90, null, null, null]);
  });
});
