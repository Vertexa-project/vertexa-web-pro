import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { RouteObject } from "react-router-dom";

import { router } from "@/app/router";
import { DataDeletionPage } from "./DataDeletionPage";
import { PrivacyPage } from "./PrivacyPage";

const at = (el: JSX.Element) => render(<MemoryRouter>{el}</MemoryRouter>);
const flat = (routes: RouteObject[]): RouteObject[] => routes.flatMap((r) => [r, ...flat(r.children ?? [])]);

describe("páginas públicas legais (exigidas pela Meta)", () => {
  it("Política de privacidade: quem trata, dados, finalidade, compartilhamento, LGPD, contato e data", () => {
    at(<PrivacyPage />);
    expect(screen.getByRole("heading", { level: 1, name: "Política de privacidade" })).toBeInTheDocument();
    const t = document.body.textContent ?? "";
    for (const s of ["Quem trata os dados", "Mensagens do WhatsApp", "acompanhamento clínico", "Meta (WhatsApp)", "provedores de pagamento", "inteligência artificial", "13.709/2018", "admin@vertexa.app.br", "15/12/2026"]) expect(t).toContain(s);
    expect(screen.getAllByRole("link", { name: "Exclusão de dados" }).length).toBeGreaterThan(0);
  });
  it("Exclusão de dados: e-mail com assunto, prazo de 15 dias e o que a lei obriga a guardar", () => {
    at(<DataDeletionPage />);
    expect(screen.getByRole("heading", { level: 1, name: "Exclusão de dados" })).toBeInTheDocument();
    const t = document.body.textContent ?? "";
    for (const s of ["admin@vertexa.app.br", "“Exclusão de dados”", "até 15 dias", "prontuário", "15/12/2026"]) expect(t).toContain(s);
    expect(screen.getAllByRole("link", { name: /admin@vertexa.app.br/ })[0]).toHaveAttribute("href", expect.stringContaining("subject=Exclus"));
  });
  it("rotas públicas /privacidade e /exclusao-de-dados ficam fora do app logado e antes do catch-all", () => {
    const tops = router.routes.flatMap((r) => r.children ?? [r]);
    for (const p of ["/privacidade", "/exclusao-de-dados"]) {
      const route = tops.find((r) => r.path === p);
      expect(route, p).toBeTruthy();
    }
    const all = flat(router.routes).map((r) => r.path);
    expect(all.indexOf("/privacidade")).toBeLessThan(all.indexOf("*"));
  });
});
