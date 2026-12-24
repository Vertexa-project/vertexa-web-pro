import { useState } from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { PatientPicker } from "@/components/agenda/PatientPicker";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "./dialog";

const P = [{ id: "1", profile: { full_name: "Mariana Teste" } }];
function Host() {
  const [open, setOpen] = useState(true);
  const [v, setV] = useState<string | null>(null);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent>
        <DialogTitle>Novo compromisso</DialogTitle>
        <DialogDescription>Teste</DialogDescription>
        <label htmlFor="t">Título</label><input id="t" />
        <label htmlFor="p">Paciente</label><PatientPicker id="p" patients={P} value={v} onChange={setV} />
      </DialogContent>
    </Dialog>
  );
}
async function comLista() {
  render(<Host />);
  fireEvent.change(screen.getByLabelText("Título"), { target: { value: "Retorno" } });
  const p = screen.getByLabelText("Paciente");
  p.focus();
  fireEvent.change(p, { target: { value: "mari" } });
  expect(screen.getByRole("listbox")).toBeInTheDocument();
  await new Promise((r) => setTimeout(r, 10)); // o Radix liga o clique fora no próximo ciclo
  return p;
}

describe("Formulário com lista de sugestões aberta", () => {
  it("Esc fecha só a lista; outro Esc fecha o formulário", async () => {
    const p = await comLista();
    fireEvent.keyDown(p, { key: "Escape" });
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(screen.getByLabelText("Título")).toHaveValue("Retorno");
    fireEvent.keyDown(p, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });
  it("clique fora fecha só a lista; outro clique fora fecha o formulário", async () => {
    const p = await comLista();
    fireEvent.pointerDown(document.body, { button: 0, pointerType: "mouse" });
    fireEvent.blur(p);
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(screen.getByLabelText("Título")).toHaveValue("Retorno");
    fireEvent.pointerDown(document.body, { button: 0, pointerType: "mouse" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });
});
