import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { expect, it, vi } from "vitest";

import { SAMPLE_FOODS } from "@/lib/domain/mealShare/fixtures";
import type { ShareItem } from "@/lib/domain/mealShare/types";
import { ItemRow } from "./ItemRow";

function Host() {
  const [item, setItem] = useState({ id: "i", nome: "", alimento_id: null, quantidade: 100, unidade: "g", medida_caseira: "" } as ShareItem);
  return <ItemRow item={item} foods={SAMPLE_FOODS} index={new Map(SAMPLE_FOODS.map((f) => [f.id, f]))} onChange={(p) => setItem((i) => ({ ...i, ...p }))} onLink={vi.fn()} onRemove={vi.fn()} onRegisterLabel={vi.fn()} />;
}

it("depois do Esc, digitar ou tocar no campo abre a lista de alimentos de novo (Quadro #3428, D312)", () => {
  render(<Host />);
  const input = screen.getByLabelText("Nome do alimento");
  fireEvent.focus(input);
  fireEvent.change(input, { target: { value: "ban" } });
  expect(screen.getByRole("listbox")).toBeInTheDocument();
  fireEvent.keyDown(input, { key: "Escape" });
  expect(screen.queryByRole("listbox")).toBeNull();
  fireEvent.change(input, { target: { value: "bana" } });
  expect(screen.getByRole("listbox")).toBeInTheDocument();
  fireEvent.keyDown(input, { key: "Escape" });
  fireEvent.click(input);
  expect(screen.getByRole("listbox")).toBeInTheDocument();
});
