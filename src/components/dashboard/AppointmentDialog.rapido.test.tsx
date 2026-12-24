// Cadastro rápido no compromisso (Quadro #3428, C17): paciente novo só com nome e telefone.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";

const h = vi.hoisted(() => ({ create: vi.fn(), add: vi.fn(), locations: [] as unknown[] }));
vi.mock("@/hooks/useClinicRooms", () => ({ useRooms: () => ({ data: [] }), useRoomBusy: () => ({ data: [] }) }));
vi.mock("@/hooks/useAppointments", () => ({
  useCreateAppointment: () => ({ mutate: h.create, reset: vi.fn(), isPending: false, isError: false }), useUpdateAppointment: () => ({ mutate: vi.fn(), reset: vi.fn(), isPending: false, isError: false }),
  useDeleteAppointment: () => ({ mutate: vi.fn(), reset: vi.fn(), isPending: false, isError: false }),
}));
vi.mock("@/hooks/useCurrentProfessional", () => ({ useClinicProfessionals: () => ({ data: [] }) }));
vi.mock("@/hooks/useAgendaE2", () => ({ useLocations: () => ({ data: h.locations }) }));
vi.mock("@/hooks/useAgendaOnline", () => ({ useAgendaServices: () => ({ data: [] }), useAgendaPros: () => ({ data: [{ id: "pr1", name: "Ana" }, { id: "pr2", name: "Bia" }] }) }));
vi.mock("@/hooks/useAgendaQuick", () => ({ useAgendaPatients: (_c: string, extra: unknown) => ({ patients: extra ? [extra] : [], onSearch: vi.fn() }), useAgendaQuickMutations: () => ({ addPatient: { mutate: h.add, isPending: false } }) }));
import { AppointmentDialog } from "./AppointmentDialog";

const open = () => render(<AppointmentDialog open onOpenChange={() => {}} clinicId="c1" existing={null} defaultProfessionalId="pr1" />);
const type = (label: RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const save = () => fireEvent.click(screen.getByRole("button", { name: "Criar compromisso" }));
const newPatient = (name = "João Novo", phone = "(92) 99999-1111") => {
  fireEvent.click(screen.getByRole("button", { name: "Novo paciente" }));
  type(/^Nome/, name);
  type(/Telefone com WhatsApp/, phone);
};
type Opts = { onSuccess: (r: unknown) => void; onError: (e: unknown) => void };

beforeEach(() => {
  h.create.mockReset();
  h.add.mockReset();
  h.locations = [{ id: "u1", name: "Consultório", is_telemedicine: false, is_active: true }, { id: "u2", name: "Online", is_telemedicine: true, is_active: true }];
});

describe("Paciente novo no compromisso", () => {
  it("com nome e telefone: cadastra e marca, com título automático e o consultório único já escolhido", () => {
    h.add.mockImplementation((_v: unknown, o: Opts) => o.onSuccess({ created: true, id: "novo", duplicates: [] }));
    open();
    newPatient();
    save();
    expect(h.add.mock.calls[0][0]).toMatchObject({ clinicId: "c1", professionalId: "pr1", allowDuplicate: false, patient: { name: "João Novo", phone: "(92) 99999-1111", email: "" } });
    expect(h.create.mock.calls[0][0]).toMatchObject({ patientId: "novo", title: "Consulta · João Novo", unitId: "u1" });
  });
  it("Recepção: não marca no próprio nome; sem saber quem atende, deixa para escolher", () => {
    render(<AppointmentDialog open onOpenChange={() => {}} clinicId="c1" existing={null} defaultProfessionalId="recepcao" />);
    expect(screen.getByLabelText("Profissional")).toHaveTextContent("Sem profissional");
  });
  it("sem telefone não cadastra nem marca", () => {
    open();
    newPatient("João Novo", "123");
    save();
    expect(screen.getByRole("alert")).toHaveTextContent("Informe o telefone com WhatsApp, com DDD.");
    expect(h.add).not.toHaveBeenCalled();
    expect(h.create).not.toHaveBeenCalled();
  });
  it("telefone repetido: avisa e deixa seguir", () => {
    h.add.mockImplementation((v: { allowDuplicate: boolean }, o: Opts) => o.onSuccess(v.allowDuplicate ? { created: true, id: "novo", duplicates: [] } : { created: false, id: null, duplicates: [{ id: "old", name: "Maria" }] }));
    open();
    newPatient();
    save();
    expect(screen.getByRole("alert")).toHaveTextContent("Este telefone já é de Maria.");
    expect(h.create).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Cadastrar mesmo assim" }));
    expect(h.create.mock.calls[0][0]).toMatchObject({ patientId: "novo" });
  });
  it("telefone repetido: usar o paciente que já existe não cadastra outro", () => {
    h.add.mockImplementation((_v: unknown, o: Opts) => o.onSuccess({ created: false, id: null, duplicates: [{ id: "old", name: "Maria" }] }));
    open();
    newPatient();
    save();
    fireEvent.click(screen.getByRole("button", { name: "Usar Maria" }));
    save();
    expect(h.add).toHaveBeenCalledTimes(1);
    expect(h.create.mock.calls[0][0]).toMatchObject({ patientId: "old" });
  });
  it("erro do banco aparece em português e nada é marcado", () => {
    h.add.mockImplementation((_v: unknown, o: Opts) => o.onError({ message: "forbidden" }));
    open();
    newPatient();
    save();
    expect(screen.getByRole("alert")).toHaveTextContent("Seu perfil não pode cadastrar paciente por aqui.");
    expect(h.create).not.toHaveBeenCalled();
  });
  it("telemedicina escolhe o local de teleconsulta e avisa do link", () => {
    open();
    fireEvent.click(screen.getByRole("button", { name: "Telemedicina" }));
    expect(screen.getByRole("button", { name: "Telemedicina" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText(/O link da sala de vídeo é criado ao salvar/)).toBeInTheDocument();
  });
});
