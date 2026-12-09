import { describe, expect, it } from "vitest";
import { render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

import { mainNav } from "@/app/routes";
import { NavRow } from "./NavRow";

describe("NavRow — alvo do passo a passo", () => {
  it("cada item do menu tem data-tour estável (Gestão não muda com a sub-aba)", () => {
    const { container } = render(
      <MemoryRouter>
        {mainNav.map((item) => (
          <NavRow key={item.path} item={item.gestao ? { ...item, path: "/financeiro" } : item} />
        ))}
      </MemoryRouter>,
    );
    const keys = Array.from(container.querySelectorAll("[data-tour]")).map((n) => n.getAttribute("data-tour"));
    expect(keys).toEqual(expect.arrayContaining(["nav-hoje", "nav-pacientes", "nav-agenda", "nav-gestao", "nav-biblioteca"]));
  });
});
