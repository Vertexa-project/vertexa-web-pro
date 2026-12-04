import { renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ prof: { clinicId: "c1" } as unknown, admin: false, roles: [] as string[] }));
vi.mock("@/hooks/useCurrentProfessional", () => ({ useCurrentProfessional: () => ({ data: h.prof, isLoading: false }) }));
vi.mock("@/hooks/useIsClinicAdmin", () => ({ useIsClinicAdmin: () => ({ isClinicAdmin: h.admin, isLoading: false }) }));
vi.mock("@/hooks/useFin", () => ({ useFinContext: () => ({ access: { isAdmin: false, can: {}, roles: h.roles.map((role) => ({ role, allUnits: true, unitIds: [] })) }, isLoading: false }) }));

import { useTemplatesAccess } from "./useTemplatesAccess";

const run = () => renderHook(() => useTemplatesAccess()).result.current;

beforeEach(() => { h.prof = { clinicId: "c1" }; h.admin = false; h.roles = []; });

describe("quem abre Modelos de prontuário", () => {
  it("profissional clínico: abre e cria o próprio, não cria da clínica", () => {
    expect(run()).toMatchObject({ canOpen: true, canPersonal: true, canInstitutional: false });
  });
  it("admin: abre e cria os dois", () => {
    h.admin = true;
    expect(run()).toMatchObject({ canOpen: true, canPersonal: true, canInstitutional: true });
  });
  it("Gestor: abre e cria da clínica, mas não tem modelo pessoal (não é profissional clínico)", () => {
    h.roles = ["gestor"];
    expect(run()).toMatchObject({ canOpen: true, canPersonal: false, canInstitutional: true });
  });
  it.each(["recepcao", "financeiro", "estoquista"])("%s não abre", (role) => {
    h.roles = [role];
    expect(run()).toMatchObject({ canOpen: false, canPersonal: false, canInstitutional: false });
  });
  it("sem cadastro de profissional e sem papel: não abre", () => {
    h.prof = undefined;
    expect(run().canOpen).toBe(false);
  });
});
