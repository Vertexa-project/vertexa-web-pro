import { useState } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { PatientPicker, searchPatients } from "./PatientPicker";

const P = [["1", "Mariana Teste"], ["2", "José Álvaro"], ["3", "Maria José"]].map(([id, full_name]) => ({ id, profile: { full_name, email: `${id}@x.com` } }));
function Host() {
  const [v, setV] = useState<string | null>(null);
  return <><label htmlFor="p">Paciente</label><PatientPicker id="p" patients={P} value={v} onChange={setV} /><output data-testid="v">{v ?? "nenhum"}</output></>;
}

describe("PatientPicker", () => {
  it("busca sem acento, em qualquer ordem das palavras, e limita a lista", () => {
    expect(searchPatients(P, "alvaro jose").found.map((p) => p.id)).toEqual(["2"]);
    expect(searchPatients(P, "jose").found.map((p) => p.id)).toEqual(["2", "3"]);
    const many = Array.from({ length: 11 }, (_, i) => ({ id: String(i), profile: { full_name: `Ana ${i}` } }));
    expect(searchPatients(many, "ana")).toMatchObject({ found: { length: 8 }, more: 3 });
  });
  it("escolhe pelo clique, mostra o nome e permite tirar", () => {
    render(<Host />);
    const input = screen.getByLabelText("Paciente");
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "mari" } });
    expect(screen.getAllByRole("option")).toHaveLength(2);
    fireEvent.click(screen.getByText("Mariana Teste"));
    expect(screen.getByTestId("v")).toHaveTextContent("1");
    expect(input).toHaveValue("Mariana Teste");
    fireEvent.click(screen.getByText("Tirar paciente"));
    expect(screen.getByTestId("v")).toHaveTextContent("nenhum");
  });
  it("escolhe pelo teclado; sair sem escolher mantém quem estava", () => {
    render(<Host />);
    const input = screen.getByLabelText("Paciente");
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "jose" } });
    fireEvent.keyDown(input, { key: "ArrowDown" });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(screen.getByTestId("v")).toHaveTextContent("3");
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "zzz" } });
    expect(screen.getByText("Nenhum paciente encontrado.")).toBeInTheDocument();
    fireEvent.blur(input);
    expect(input).toHaveValue("Maria José");
    expect(screen.getByTestId("v")).toHaveTextContent("3");
  });
  it("depois do Esc, tocar no campo ou digitar abre a lista de novo", () => {
    render(<Host />);
    const input = screen.getByLabelText("Paciente");
    fireEvent.focus(input);
    fireEvent.keyDown(input, { key: "Escape" });
    expect(screen.queryByRole("listbox")).toBeNull();
    fireEvent.click(input);
    expect(screen.getByRole("listbox")).toBeInTheDocument();
    fireEvent.keyDown(input, { key: "Escape" });
    fireEvent.change(input, { target: { value: "mari" } });
    expect(screen.getAllByRole("option")).toHaveLength(2);
  });
});
