import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";

const h = vi.hoisted(() => ({ add: vi.fn(), remove: vi.fn() }));
vi.mock("@/hooks/useAgendaOnline", () => ({ useAgendaPros: () => ({ data: [{ id: "a", name: "Ana" }] }) }));
vi.mock("@/hooks/useAgendaQuick", () => ({ useAgendaQuickMutations: () => ({ addBlock: { mutate: h.add, isPending: false }, removeBlock: { mutate: h.remove, isPending: false } }) }));
import { BlockDialog } from "./BlockDialog";

const open = (wholeClinic: boolean) => render(<BlockDialog onClose={() => {}} clinicId="c1" existing={null} initialStart={new Date(2027, 0, 11, 12)} defaultProfessionalId="a" wholeClinic={wholeClinic} />);
const set = (label: RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

describe("Aba Bloqueio", () => {
  it("só quem opera a agenda bloqueia a clínica toda", () => {
    open(false);
    expect(screen.queryByRole("option", { name: "Toda a clínica" })).toBeNull();
  });
  it("repete o período e manda o motivo", () => {
    h.add.mockReset();
    open(true);
    set(/^Repetir/, "semanal");
    set(/Quantas vezes/, "3");
    set(/Motivo/, "curso");
    fireEvent.click(screen.getByRole("button", { name: "Bloquear período" }));
    expect(h.add.mock.calls[0][0]).toMatchObject({ clinicId: "c1", professionalId: "a", note: "curso", kind: "outro" });
    expect(h.add.mock.calls[0][0].periods).toHaveLength(3);
  });
  it("excluir pede confirmação", () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    render(<BlockDialog onClose={() => {}} clinicId="c1" wholeClinic defaultProfessionalId={null} existing={{ id: "k", professional_id: "a", kind: "folga", starts_at: "2027-01-11T12:00:00Z", ends_at: "2027-01-11T13:00:00Z", note: null, series_id: "s", can_edit: true }} />);
    fireEvent.click(screen.getByRole("button", { name: "Excluir este e os próximos" }));
    expect(h.remove).not.toHaveBeenCalled();
    confirm.mockReturnValue(true);
    fireEvent.click(screen.getByRole("button", { name: "Excluir este e os próximos" }));
    expect(h.remove.mock.calls[0][0]).toEqual({ id: "k", following: true });
    confirm.mockRestore();
  });
});
