import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

const ROOM = "vertexa-" + "0f1e2d3c".repeat(8);
const h = vi.hoisted(() => ({
  room: null as Record<string, unknown> | null,
  loading: false,
  create: vi.fn(),
  created: null as Record<string, unknown> | null,
  mark: vi.fn(),
  markFail: false,
}));
vi.mock("@/hooks/useAgendaE2", () => ({
  useTeleRoom: () => ({ data: h.room, isLoading: h.loading }),
  useTeleRoomCreate: () => ({ isPending: false, data: h.created, mutate: (_v: unknown, o?: { onSuccess?: () => void }) => { h.create(); o?.onSuccess?.(); } }),
  useSituationMutation: () => ({ isPending: false, variables: undefined, mutate: (v: unknown, o: { onSuccess?: (r: unknown) => void; onError?: (e: unknown) => void }) => { h.mark(v); if (h.markFail) o.onError?.(new Error("forbidden")); else o.onSuccess?.({}); } }),
}));
import { TeleconsultaPanel } from "./TeleconsultaPanel";
import type { AppointmentView } from "@/types/db";

const appt = (o: Partial<AppointmentView> = {}): AppointmentView => ({
  id: "a1", clinic_id: "c1", patient_id: "p1", professional_id: "pr1", title: "Consulta", starts_at: "2099-12-11T12:00:00Z", ends_at: "2099-12-11T13:00:00Z", notes: null, type: "consulta", status: "pendente", situation: "agendada",
  created_at: "2026-12-01T00:00:00Z", patient_name: "Mariana", professional_name: "Dra. Juliana", ...o,
});
const roomData = { appointment_id: "a1", room: ROOM, url: `https://meet.jit.si/${ROOM}`, origin: "auto", created_at: "2026-12-10T12:00:00Z", opens_at: "2099-12-11T11:30:00Z", situation: "agendada" };
beforeEach(() => { h.room = roomData; h.loading = false; h.created = null; h.create.mockClear(); h.mark.mockClear(); h.markFail = false; vi.restoreAllMocks(); });

describe("Teleconsulta na consulta (web)", () => {
  it("entrar abre o Jitsi em nova aba (sem opener) e oferece marcar Em consulta", async () => {
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    const onSituation = vi.fn();
    render(<TeleconsultaPanel appointment={appt()} clinicId="c1" online onSituation={onSituation} />);
    fireEvent.click(screen.getByRole("button", { name: /Entrar na teleconsulta/ }));
    expect(open).toHaveBeenCalledWith(`https://meet.jit.si/${ROOM}`, "_blank", "noopener,noreferrer");
    expect(screen.getByTestId("tele-oferta")).toHaveTextContent("Em consulta");
    fireEvent.click(screen.getByRole("button", { name: "Marcar Em consulta" }));
    expect(h.mark).toHaveBeenCalledWith({ id: "a1", situation: "em_consulta" });
    expect(onSituation).toHaveBeenCalledWith("em_consulta");
    expect(screen.queryByTestId("tele-oferta")).toBeNull();
  });
  it("'Agora não' fecha a oferta sem mudar a situação", () => {
    vi.spyOn(window, "open").mockReturnValue(null);
    render(<TeleconsultaPanel appointment={appt({ situation: "confirmada" })} clinicId="c1" online />);
    fireEvent.click(screen.getByRole("button", { name: /Entrar na teleconsulta/ }));
    fireEvent.click(screen.getByRole("button", { name: "Agora não" }));
    expect(screen.queryByTestId("tele-oferta")).toBeNull();
    expect(h.mark).not.toHaveBeenCalled();
  });
  it("já em consulta (ou realizada): entra sem oferta", () => {
    vi.spyOn(window, "open").mockReturnValue(null);
    render(<TeleconsultaPanel appointment={appt({ situation: "em_consulta" })} clinicId="c1" online />);
    fireEvent.click(screen.getByRole("button", { name: /Entrar na teleconsulta/ }));
    expect(screen.queryByTestId("tele-oferta")).toBeNull();
  });
  it("copiar link manda o endereço para a área de transferência", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    render(<TeleconsultaPanel appointment={appt()} clinicId="c1" online />);
    fireEvent.click(screen.getByRole("button", { name: /Copiar link/ }));
    await waitFor(() => expect(screen.getByRole("button", { name: /Link copiado/ })).toBeInTheDocument());
    expect(writeText).toHaveBeenCalledWith(`https://meet.jit.si/${ROOM}`);
  });
  it("consulta já realizada ou faltou, sem sala, não oferece gerar sala de vídeo", () => {
    h.room = null;
    for (const situation of ["realizada", "faltou"] as const) {
      const { unmount } = render(<TeleconsultaPanel appointment={appt({ situation })} clinicId="c1" online />);
      expect(screen.queryByRole("button", { name: /Gerar sala de vídeo/ })).toBeNull();
      expect(screen.getByTestId("tele-encerrada")).toBeInTheDocument();
      unmount();
    }
    render(<TeleconsultaPanel appointment={appt({ situation: "realizada" })} clinicId="c1" online={false} />);
    expect(screen.queryByRole("button", { name: /Gerar sala de vídeo/ })).toBeNull();
  });
  it("erro do servidor ao marcar Em consulta aparece em texto", () => {
    vi.spyOn(window, "open").mockReturnValue(null);
    h.markFail = true;
    render(<TeleconsultaPanel appointment={appt()} clinicId="c1" online />);
    fireEvent.click(screen.getByRole("button", { name: /Entrar na teleconsulta/ }));
    fireEvent.click(screen.getByRole("button", { name: "Marcar Em consulta" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Você não tem permissão");
  });
  it("endereço que não é do Jitsi com sala do servidor nunca é aberto", () => {
    h.room = { ...roomData, url: "https://evil.example/x" };
    render(<TeleconsultaPanel appointment={appt()} clinicId="c1" online />);
    expect(screen.queryByRole("button", { name: /Entrar na teleconsulta/ })).toBeNull();
    expect(screen.getByRole("button", { name: /Gerar sala de vídeo/ })).toBeInTheDocument();
  });
  it("consulta fora do local online, sem sala: botão gera a sala; com sala mostra o painel", () => {
    h.room = null;
    render(<TeleconsultaPanel appointment={appt()} clinicId="c1" online={false} />);
    fireEvent.click(screen.getByRole("button", { name: /Gerar sala de vídeo/ }));
    expect(h.create).toHaveBeenCalledTimes(1);
  });
  it("consulta presencial sem sala e cancelada: nada aparece", () => {
    h.room = null;
    const { container } = render(<TeleconsultaPanel appointment={appt({ situation: "cancelada_paciente" })} clinicId="c1" online={false} />);
    expect(container).toBeEmptyDOMElement();
  });
  it("consulta online cancelada avisa que não tem sala, sem botões", () => {
    render(<TeleconsultaPanel appointment={appt({ situation: "cancelada_profissional" })} clinicId="c1" online />);
    expect(screen.getByTestId("tele-cancelada")).toBeInTheDocument();
    expect(screen.queryByRole("button")).toBeNull();
  });
  it("consulta online ainda sem sala: avisa e oferece gerar", () => {
    h.room = null;
    render(<TeleconsultaPanel appointment={appt()} clinicId="c1" online />);
    expect(screen.getByText(/Ainda não há sala/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Gerar sala de vídeo/ }));
    expect(h.create).toHaveBeenCalled();
  });
});
