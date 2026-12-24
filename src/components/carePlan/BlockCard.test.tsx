import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { expect, it } from "vitest";
import { editModule, emptyContent, type Block } from "@/lib/domain/carePlan/model";
import { BlockCard } from "./BlockCard";

const auto = ["Creatina: 5 g", "Ômega 3: 1 g"];
const base = { def: { key: "suplementos", title: "Suplementação", source: "x", tab: null }, on: true, auto, lines: auto, edited: null, stateOn: null, stale: false, hiddenHits: [], doseHits: [], marks: {} } as unknown as Block;
function Harness() {
  const [content, setContent] = useState(emptyContent(null));
  const st = content.modules.suplementos;
  const block = { ...base, edited: st?.text != null ? st : null } as Block;
  return <BlockCard block={block} onText={(t) => setContent((c) => editModule(c, block, t, null, "2026-12-24"))} onKeep={() => undefined} onOpenSource={null} />;
}
it("Enter no fim do texto da fonte abre a linha nova; voltar ao texto da fonte limpa", () => {
  render(<Harness />);
  fireEvent.click(screen.getByRole("button", { name: /Editar o texto de/ }));
  const box = () => screen.getByRole("textbox") as HTMLTextAreaElement;
  fireEvent.change(box(), { target: { value: `${auto.join("\n")}\n` } });
  expect(box().value.endsWith("\n")).toBe(true);
  fireEvent.change(box(), { target: { value: `${auto.join("\n")}\nVitamina D: 1 gota` } });
  expect(box().value.split("\n")).toHaveLength(3);
  fireEvent.click(screen.getByRole("button", { name: /Voltar ao texto da fonte/ }));
  fireEvent.click(screen.getByRole("button", { name: /Editar o texto de/ }));
  expect(box().value).toBe(auto.join("\n"));
});
