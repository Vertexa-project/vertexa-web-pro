import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { RecordFields } from "../../../supabase/functions/_shared/clinical/record";
import type { TemplateSection } from "../../../supabase/functions/_shared/clinical/template";
import { RecordEditor } from "./RecordEditor";

const sections: TemplateSection[] = [
  {
    id: "historia",
    title: "Histórico",
    fields: [
      { id: "doencas", label: "Doenças", type: "text", nature: "relato", reuse: true },
      { id: "peso", label: "Peso", type: "number", unit: "kg", nature: "achado" },
      { id: "fuma", label: "Fuma?", type: "yesno", nature: "relato" },
      { id: "tipo", label: "Tipo de atendimento", type: "choice", options: ["Presencial", "Online"], nature: "relato" },
    ],
  },
];

function setup(fields: RecordFields, readOnly = false) {
  const onSave = vi.fn(async () => undefined);
  render(<RecordEditor sections={sections} fields={fields} readOnly={readOnly} ordIndex={new Map()} onSave={onSave} onUnlock={vi.fn(async () => undefined)} onSourceClick={vi.fn()} people={null} startedAt="2026-12-04T12:00:00Z" />);
  return onSave;
}

describe("RecordEditor — campos do modelo", () => {
  it("o que veio da consulta anterior fica marcado com a data", () => {
    setup({ "historia.doencas": { value: "Hipertensão", sources: [], locked: false, by: "carried", carried_from: { encounter_id: "e0", date: "2026-11-20T15:00:00Z" } } });
    expect(screen.getByTestId("carried-badge")).toHaveTextContent("Trazido da consulta de 20/11/2026");
    expect(screen.queryByText("Preenchido pela IA")).toBeNull();
  });

  it("campo editado deixa de aparecer como trazido", () => {
    setup({ "historia.doencas": { value: "Hipertensão e diabetes", sources: [], locked: true, by: "manual" } });
    expect(screen.queryByTestId("carried-badge")).toBeNull();
    expect(screen.getByText("Editado por você")).toBeInTheDocument();
  });

  it("número mostra a unidade e grava ao sair do campo", async () => {
    const onSave = setup({});
    expect(screen.getByText("kg")).toBeInTheDocument();
    const input = screen.getByLabelText("Peso");
    fireEvent.change(input, { target: { value: "72,5" } });
    fireEvent.blur(input);
    await waitFor(() => expect(onSave).toHaveBeenCalledWith("historia.peso", "72,5"));
  });

  it("número grava sozinho depois de parar de digitar, sem sair do campo", async () => {
    const onSave = setup({});
    const input = screen.getByLabelText("Peso");
    fireEvent.change(input, { target: { value: "81,5" } });
    await waitFor(() => expect(onSave).toHaveBeenCalledWith("historia.peso", "81,5"), { timeout: 2500 });
  });

  it("número incompleto não é gravado enquanto digita", async () => {
    const onSave = setup({});
    fireEvent.change(screen.getByLabelText("Peso"), { target: { value: "81," } });
    await new Promise((r) => setTimeout(r, 1500));
    expect(onSave).not.toHaveBeenCalled();
  });

  it("sim/não e escolha gravam na hora, com as opções do modelo", async () => {
    const onSave = setup({});
    fireEvent.change(screen.getByLabelText("Fuma?"), { target: { value: "Sim" } });
    await waitFor(() => expect(onSave).toHaveBeenCalledWith("historia.fuma", "Sim"));
    const tipo = screen.getByLabelText("Tipo de atendimento") as HTMLSelectElement;
    expect([...tipo.options].map((o) => o.value)).toEqual(["", "Presencial", "Online"]);
    fireEvent.change(tipo, { target: { value: "Online" } });
    await waitFor(() => expect(onSave).toHaveBeenCalledWith("historia.tipo", "Online"));
  });

  it("modelo antigo (sem tipo) continua em texto livre", () => {
    render(<RecordEditor sections={[{ id: "a", title: "A", fields: [{ id: "b", label: "Campo antigo" }] }]} fields={{}} readOnly={false} ordIndex={new Map()} onSave={vi.fn(async () => undefined)} onUnlock={vi.fn(async () => undefined)} onSourceClick={vi.fn()} people={null} startedAt="2026-12-04T12:00:00Z" />);
    expect(screen.getByLabelText("Campo antigo").tagName).toBe("TEXTAREA");
  });

  it("finalizado mostra o valor com a unidade e sem caixa de edição", () => {
    setup({ "historia.peso": { value: "72", sources: [], locked: true, by: "manual" } }, true);
    expect(screen.getByText("72 kg")).toBeInTheDocument();
    expect(screen.queryByLabelText("Peso")).toBeNull();
  });
});
